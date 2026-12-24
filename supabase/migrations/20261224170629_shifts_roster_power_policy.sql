-- 班制與班表、電費變數（第二批；使用者指示，見 DECISIONS 2026-12-24）
-- 班制設在部門：一個部門同時只有一個使用中的班制；班別（早／中／晚）有時段與每班需求人數。
create table public.shift_patterns (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  code text not null,
  name text not null,
  name_en text,
  department_id uuid not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, code),
  unique (tenant_id, id),
  foreign key (tenant_id, department_id) references public.departments(tenant_id, id)
);
create unique index shift_patterns_one_active_per_dept on public.shift_patterns(tenant_id, department_id) where is_active;

create table public.shift_slots (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  pattern_id uuid not null,
  code text not null,                 -- 早／中／晚
  name text not null,
  name_en text,
  start_time time not null,
  end_time time not null,             -- 00:00 表示午夜；結束時間小於或等於開始時間代表跨日
  required_people int not null default 1 check (required_people >= 0),
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, id),
  unique (pattern_id, code),
  foreign key (tenant_id, pattern_id) references public.shift_patterns(tenant_id, id) on delete cascade
);

-- 班表：每位員工每天一筆；slot_id 為空代表「休」；沒有紀錄代表尚未排
create table public.roster_entries (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  employee_id uuid not null,
  work_date date not null,
  slot_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, employee_id, work_date),
  foreign key (tenant_id, employee_id) references public.employees(tenant_id, id),
  foreign key (tenant_id, slot_id) references public.shift_slots(tenant_id, id)
);
create index roster_entries_date_idx on public.roster_entries(tenant_id, work_date);
create index shift_slots_pattern_idx on public.shift_slots(pattern_id);

do $$
declare t text;
begin
  foreach t in array array['shift_patterns','shift_slots','roster_entries']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy "members read" on public.%I for select to authenticated using (public.is_tenant_member(tenant_id))', t);
    execute format('create policy "editors insert" on public.%I for insert to authenticated with check (public.has_tenant_role(tenant_id, array[''owner'',''admin'',''hr'']::public.member_role[]))', t);
    execute format('create policy "editors update" on public.%I for update to authenticated using (public.has_tenant_role(tenant_id, array[''owner'',''admin'',''hr'']::public.member_role[])) with check (public.has_tenant_role(tenant_id, array[''owner'',''admin'',''hr'']::public.member_role[]))', t);
    execute format('create policy "editors delete" on public.%I for delete to authenticated using (public.has_tenant_role(tenant_id, array[''owner'',''admin'',''hr'']::public.member_role[]))', t);
    execute format('create trigger set_updated_at before update on public.%I for each row execute function public.set_updated_at()', t);
    execute format('create trigger audit_%I after insert or update or delete on public.%I for each row execute function public.audit_trigger()', t, t);
    execute format('create index %I on public.%I(tenant_id)', t || '_tenant_idx', t);
  end loop;
end $$;

-- 一鍵建立二班制或三班制（預設時段可再修改）
create or replace function public.create_shift_pattern(p_tenant uuid, p_department uuid, p_shifts int)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_dept public.departments; v_id uuid;
begin
  if not public.has_tenant_role(p_tenant, array['owner','admin','hr']::public.member_role[]) then
    raise exception 'not allowed';
  end if;
  if p_shifts not in (2, 3) then raise exception 'shifts must be 2 or 3'; end if;
  select * into v_dept from public.departments where id = p_department and tenant_id = p_tenant;
  if v_dept.id is null then raise exception 'record not found'; end if;
  if exists (select 1 from public.shift_patterns where tenant_id = p_tenant and department_id = p_department and is_active) then
    raise exception 'department already has an active shift pattern';
  end if;
  insert into public.shift_patterns(tenant_id, code, name, name_en, department_id)
  values (p_tenant, v_dept.code || '-' || p_shifts || 'S' || to_char(now(), 'YYMMDDHH24MISS'),
          v_dept.name || case p_shifts when 2 then ' 二班制' else ' 三班制' end,
          coalesce(v_dept.name_en, v_dept.name) || case p_shifts when 2 then ' two-shift' else ' three-shift' end,
          p_department)
  returning id into v_id;
  if p_shifts = 2 then
    insert into public.shift_slots(tenant_id, pattern_id, code, name, name_en, start_time, end_time, sort_order) values
      (p_tenant, v_id, '早', '早班', 'Day shift', '08:00', '16:00', 1),
      (p_tenant, v_id, '晚', '晚班', 'Evening shift', '16:00', '00:00', 2);
  else
    insert into public.shift_slots(tenant_id, pattern_id, code, name, name_en, start_time, end_time, sort_order) values
      (p_tenant, v_id, '早', '早班', 'Day shift', '08:00', '16:00', 1),
      (p_tenant, v_id, '中', '中班', 'Evening shift', '16:00', '00:00', 2),
      (p_tenant, v_id, '晚', '晚班', 'Night shift', '00:00', '08:00', 3);
  end if;
  return v_id;
end $$;
revoke all on function public.create_shift_pattern(uuid, uuid, int) from public, anon;
grant execute on function public.create_shift_pattern(uuid, uuid, int) to authenticated;

-- 電費估算用的制度變數（版本管理、需核准）
create or replace function public.policy_variable_defaults()
returns table(key text, value_type text, value jsonb, description text, description_en text)
language sql immutable set search_path = public as $$
  select * from (values
    ('organization_model','string','"PROCESS_BASED"'::jsonb,'以製程為核心的生產管理架構','Process-based production management structure'),
    ('process_supervisor_required','boolean','true'::jsonb,'主要製程是否必須配置專屬主管','Whether each main process must have a dedicated supervisor'),
    ('in_charge_min_grade','string','"JG6"'::jsonb,'製程負責人（In-Charge）的最低職級','Minimum job grade for a process In-Charge'),
    ('job_grade_min','string','"JG1"'::jsonb,'最低職級','Lowest job grade'),
    ('job_grade_max','string','"JG10"'::jsonb,'最高職級','Highest job grade'),
    ('competency_level_count','number','4'::jsonb,'能力等級數（L1–L4）','Number of competency levels (L1–L4)'),
    ('weight_kpi','number','70'::jsonb,'績效評估：KPI 權重（%）','Performance review: KPI weight (%)'),
    ('weight_competency','number','20'::jsonb,'績效評估：能力權重（%）','Performance review: competency weight (%)'),
    ('weight_discipline','number','10'::jsonb,'績效評估：紀律權重（%）','Performance review: discipline weight (%)'),
    ('review_frequency','string','"MONTHLY"'::jsonb,'績效評估頻率','Performance review frequency'),
    ('performance_bonus_frequency','string','"QUARTERLY"'::jsonb,'績效獎金結算頻率','Performance bonus settlement frequency'),
    ('salary_min_factor','number','0.85'::jsonb,'薪資級距下限係數（初步假設）','Salary band minimum factor (preliminary assumption)'),
    ('salary_mid_factor','number','1.00'::jsonb,'薪資級距中位係數（初步假設）','Salary band midpoint factor (preliminary assumption)'),
    ('salary_max_factor','number','1.15'::jsonb,'薪資級距上限係數（初步假設）','Salary band maximum factor (preliminary assumption)'),
    ('electricity_rate','number','3.5'::jsonb,'電價（元／度，單一電價；範例值，請改成實際電價）','Electricity rate per kWh (single rate; example value, replace with your actual rate)'),
    ('power_load_factor','number','70'::jsonb,'機械平均負載率（%），電費估算用','Average machine load factor (%), used for electricity estimates'),
    ('power_working_days','number','26'::jsonb,'每月工作天數，電費估算用','Working days per month, used for electricity estimates'),
    ('approval_require_different_user','boolean','false'::jsonb,'核准者是否必須不同於建立者','Whether the approver must be a different person from the creator')
  ) d(key, value_type, value, description, description_en);
$$;
revoke all on function public.policy_variable_defaults() from public, anon;
grant execute on function public.policy_variable_defaults() to authenticated;
