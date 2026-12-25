-- 員工基本資料：姓名三格、聯絡、任職欄位；敏感資料（身分證）另表，只有擁有者／管理者／人資看得到。
alter table public.employees
  add column last_name text,
  add column middle_name text,
  add column first_name text,
  add column english_name text,
  add column gender text check (gender is null or gender in ('male','female','other')),
  add column birth_date date,
  add column nationality text,
  add column email text,
  add column personal_email text,
  add column mobile text,
  add column phone text,
  add column address text,
  add column registered_address text,
  add column emergency_name text,
  add column emergency_relation text,
  add column emergency_phone text,
  add column employment_type text not null default 'regular' check (employment_type in ('regular','contract','temp','dispatch','intern')),
  add column probation_end date,
  add column manager_employee_id uuid,
  add column work_building_id uuid,
  add column shift_type text check (shift_type is null or shift_type in ('day','rotating')),
  add foreign key (tenant_id, manager_employee_id) references public.employees(tenant_id, id),
  add foreign key (tenant_id, work_building_id) references public.buildings(tenant_id, id),
  add check (manager_employee_id is null or manager_employee_id <> id);

-- 既有員工：整串姓名放進「名」，之後由人資手動拆姓與名
update public.employees set first_name = full_name where first_name is null;

-- 顯示姓名：英文（含英文字母）= 名 中間名 姓；中文 = 姓＋名（有中間名時加括號）
create or replace function public.compose_full_name(p_last text, p_middle text, p_first text) returns text
language sql immutable as $$
  select case
    when (coalesce(p_last,'') || coalesce(p_first,'')) ~ '[A-Za-z]'
      then trim(concat_ws(' ', nullif(trim(p_first),''), nullif(trim(p_middle),''), nullif(trim(p_last),'')))
    else coalesce(trim(p_last),'') || coalesce(trim(p_first),'') || case when nullif(trim(p_middle),'') is not null then '(' || trim(p_middle) || ')' else '' end
  end
$$;

create or replace function public.tg_employee_full_name() returns trigger
language plpgsql set search_path = public as $$
begin
  if nullif(trim(coalesce(new.first_name,'')), '') is null and nullif(trim(coalesce(new.last_name,'')), '') is null then
    -- 舊程式只給 full_name：整串放進名
    new.first_name := new.full_name;
  end if;
  new.full_name := public.compose_full_name(new.last_name, new.middle_name, new.first_name);
  if nullif(new.full_name, '') is null then
    raise exception 'employee name is required';
  end if;
  return new;
end $$;
create trigger employees_full_name before insert or update on public.employees
  for each row execute function public.tg_employee_full_name();

create index employees_manager_idx on public.employees(tenant_id, manager_employee_id);

-- 敏感資料另表：不放進 employees，一般成員讀不到
create table public.employee_private (
  employee_id uuid primary key,
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  national_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (tenant_id, employee_id) references public.employees(tenant_id, id) on delete cascade
);
alter table public.employee_private enable row level security;
create policy "hr read" on public.employee_private for select to authenticated
  using (public.has_tenant_role(tenant_id, array['owner','admin','hr']::public.member_role[]));
create policy "hr insert" on public.employee_private for insert to authenticated
  with check (public.has_tenant_role(tenant_id, array['owner','admin','hr']::public.member_role[]));
create policy "hr update" on public.employee_private for update to authenticated
  using (public.has_tenant_role(tenant_id, array['owner','admin','hr']::public.member_role[]))
  with check (public.has_tenant_role(tenant_id, array['owner','admin','hr']::public.member_role[]));
create policy "hr delete" on public.employee_private for delete to authenticated
  using (public.has_tenant_role(tenant_id, array['owner','admin','hr']::public.member_role[]));
create trigger set_updated_at before update on public.employee_private for each row execute function public.set_updated_at();
create index employee_private_tenant_idx on public.employee_private(tenant_id);
-- 不掛 audit_trigger：稽核紀錄會把整列內容寫成明文，身分證不該出現在那裡。
