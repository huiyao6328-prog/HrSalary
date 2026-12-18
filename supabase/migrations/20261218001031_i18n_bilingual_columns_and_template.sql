-- ===== bilingual columns: name = Chinese (primary), name_en = English (optional) =====
do $$
declare t text;
begin
  foreach t in array array['tenants','departments','processes','job_titles','job_grades','job_positions',
                           'industry_templates','competencies','responsibilities','kpi_definitions','competency_levels']
  loop
    execute format('alter table public.%I add column name_en text', t);
  end loop;
  foreach t in array array['job_grades','industry_templates','policy_variables','competency_levels',
                           'competencies','responsibilities','kpi_definitions']
  loop
    execute format('alter table public.%I add column description_en text', t);
  end loop;
end $$;

-- translations are display text: correcting them must not require a new approved version
create or replace function public.guard_versioned_row()
returns trigger language plpgsql set search_path = public as $$
declare
  skip text[] := array['status','effective_to','approved_by','approved_at','updated_at','change_reason',
                       'activated_at','name_en','description_en'];
begin
  if old.status <> 'draft'
     and (to_jsonb(new) - skip) is distinct from (to_jsonb(old) - skip) then
    raise exception 'approved configuration content is immutable; create a new version instead';
  end if;
  if new.status is distinct from old.status then
    if coalesce(current_setting('app.via_rpc', true), '') <> '1' then
      raise exception 'status changes must go through transition_config';
    end if;
    if not (
      (old.status = 'draft'    and new.status = 'pending') or
      (old.status = 'pending'  and new.status in ('draft','approved')) or
      (old.status = 'approved' and new.status in ('active','archived')) or
      (old.status = 'active'   and new.status = 'archived')
    ) then
      raise exception 'invalid status transition % -> %', old.status, new.status;
    end if;
    if new.status = 'approved' then
      new.approved_by := auth.uid();
      new.approved_at := now();
    end if;
  end if;
  return new;
end $$;

-- new versions carry the English text over
create or replace function public.create_job_grade_version(p_id uuid, p_name text, p_description text, p_effective_from date, p_reason text)
returns uuid language plpgsql security definer set search_path = public as $$
declare r public.job_grades; v_new uuid;
begin
  select * into r from public.job_grades where id = p_id;
  if r.id is null then raise exception 'record not found'; end if;
  if not public.has_tenant_role(r.tenant_id, array['owner','admin','hr']::public.member_role[]) then
    raise exception 'not allowed';
  end if;
  if exists (select 1 from public.job_grades
              where tenant_id = r.tenant_id and code = r.code and status in ('draft','pending')) then
    raise exception 'an open draft or pending version already exists';
  end if;
  insert into public.job_grades(tenant_id, code, name, name_en, level_order, description, description_en, version, status,
                                effective_from, previous_version_id, change_reason)
  select r.tenant_id, r.code, coalesce(p_name, r.name), r.name_en, r.level_order,
         coalesce(p_description, r.description), r.description_en,
         (select max(version) + 1 from public.job_grades where tenant_id = r.tenant_id and code = r.code),
         'draft', p_effective_from, r.id, p_reason
  returning id into v_new;
  return v_new;
end $$;

create or replace function public.create_kpi_definition_version(p_id uuid, p_name text, p_formula_text text, p_effective_from date, p_reason text)
returns uuid language plpgsql security definer set search_path = public as $$
declare r public.kpi_definitions; v_new uuid;
begin
  select * into r from public.kpi_definitions where id = p_id;
  if r.id is null then raise exception 'record not found'; end if;
  if not public.has_tenant_role(r.tenant_id, array['owner','admin','hr']::public.member_role[]) then
    raise exception 'not allowed';
  end if;
  if exists (select 1 from public.kpi_definitions
              where tenant_id = r.tenant_id and code = r.code and status in ('draft','pending')) then
    raise exception 'an open draft or pending version already exists';
  end if;
  insert into public.kpi_definitions(tenant_id, code, name, name_en, description, description_en, formula_text, unit,
                                     data_source, frequency, higher_is_better, version, status, effective_from,
                                     previous_version_id, change_reason)
  select r.tenant_id, r.code, coalesce(p_name, r.name), r.name_en, r.description, r.description_en,
         coalesce(p_formula_text, r.formula_text), r.unit, r.data_source, r.frequency, r.higher_is_better,
         (select max(version) + 1 from public.kpi_definitions where tenant_id = r.tenant_id and code = r.code),
         'draft', p_effective_from, r.id, p_reason
  returning id into v_new;
  return v_new;
end $$;

-- create_tenant gets an optional English name (replace the 3-arg version to avoid an ambiguous overload)
drop function public.create_tenant(text, text, text);
create or replace function public.create_tenant(p_name text, p_slug text, p_template_code text default null, p_name_en text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_tid uuid; v_tpl uuid;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  if p_template_code is not null then
    select id into v_tpl from public.industry_templates where code = p_template_code;
  end if;
  insert into public.tenants(name, name_en, slug, industry_template_id, created_by)
  values (p_name, nullif(trim(p_name_en), ''), p_slug, v_tpl, auth.uid()) returning id into v_tid;
  insert into public.tenant_members(tenant_id, user_id, role) values (v_tid, auth.uid(), 'owner');
  return v_tid;
end $$;
revoke all on function public.create_tenant(text, text, text, text) from public, anon;
grant execute on function public.create_tenant(text, text, text, text) to authenticated;

-- ===== industry template: bilingual content with explicit codes =====
update public.industry_templates set
  name = '印刷包裝製造業',
  name_en = 'Printing & Packaging Manufacturing',
  description = '印刷與食品包裝製造業的起始模板',
  description_en = 'Starter template for printing and food-packaging manufacturers',
  content = $json$
{
 "departments": [
  {"code":"PRODUCTION","name":"生產部","name_en":"Production"},
  {"code":"QA","name":"品保部","name_en":"QA"},
  {"code":"PPC","name":"生管部","name_en":"PPC"},
  {"code":"MAINTENANCE","name":"工務部","name_en":"Maintenance"},
  {"code":"HR","name":"人資部","name_en":"HR"},
  {"code":"ADMIN","name":"行政部","name_en":"Admin"}
 ],
 "processes": [
  {"code":"PREPRESS","name":"印前","name_en":"Prepress","department":"PRODUCTION"},
  {"code":"OFFSET_PRINTING","name":"平版印刷","name_en":"Offset Printing","department":"PRODUCTION"},
  {"code":"FLEXO_PRINTING","name":"柔版印刷","name_en":"Flexo Printing","department":"PRODUCTION"},
  {"code":"SLITTING","name":"分條","name_en":"Slitting","department":"PRODUCTION"},
  {"code":"SHEETING","name":"裁張","name_en":"Sheeting","department":"PRODUCTION"},
  {"code":"DIE_CUTTING","name":"模切","name_en":"Die Cutting","department":"PRODUCTION"},
  {"code":"PAPER_CUP","name":"紙杯成型","name_en":"Paper Cup","department":"PRODUCTION"},
  {"code":"PAPER_BAG","name":"紙袋成型","name_en":"Paper Bag","department":"PRODUCTION"},
  {"code":"PAPER_BOX","name":"紙盒成型","name_en":"Paper Box","department":"PRODUCTION"},
  {"code":"CORRUGATED","name":"瓦楞","name_en":"Corrugated","department":"PRODUCTION"},
  {"code":"PACKING","name":"包裝","name_en":"Packing","department":"PRODUCTION"}
 ],
 "job_grades": [
  {"code":"JG1","level":1,"name":"見習／助手","name_en":"Entry / Helper"},
  {"code":"JG2","level":2,"name":"初級作業員／助理","name_en":"Basic Operator / Assistant"},
  {"code":"JG3","level":3,"name":"熟練作業員","name_en":"Skilled Operator"},
  {"code":"JG4","level":4,"name":"資深作業員","name_en":"Senior Operator"},
  {"code":"JG5","level":5,"name":"專員／技術員","name_en":"Specialist"},
  {"code":"JG6","level":6,"name":"組長","name_en":"Team Leader"},
  {"code":"JG7","level":7,"name":"主任","name_en":"Supervisor"},
  {"code":"JG8","level":8,"name":"部門經理","name_en":"Department Manager"},
  {"code":"JG9","level":9,"name":"資深經理／廠長","name_en":"Senior / Plant Manager"},
  {"code":"JG10","level":10,"name":"高階主管","name_en":"Executive"}
 ]
}
$json$::jsonb
where code = 'printing_packaging';

-- ===== default policy variable texts (single source for seed and backfill) =====
create or replace function public.policy_variable_defaults()
returns table(key text, value_type text, value jsonb, description text, description_en text)
language sql immutable set search_path = public as $$
  select * from (values
    ('organization_model','string','"PROCESS_BASED"'::jsonb,'以製程為核心的生產管理架構','Process-based production management structure'),
    ('process_supervisor_required','boolean','true'::jsonb,'主要製程是否必須配置專屬主管','Whether each main process must have a dedicated supervisor'),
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
    ('approval_require_different_user','boolean','false'::jsonb,'核准者是否必須不同於建立者','Whether the approver must be a different person from the creator')
  ) d(key, value_type, value, description, description_en);
$$;

create or replace function public.seed_default_policy_variables(p_tenant_id uuid)
returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not public.has_tenant_role(p_tenant_id, array['owner','admin','hr']::public.member_role[]) then
    raise exception 'not allowed';
  end if;
  with ins as (
    insert into public.policy_variables(tenant_id, key, value_type, value, description, description_en, change_reason)
    select p_tenant_id, d.key, d.value_type, d.value, d.description, d.description_en,
           '範例值（來自規劃文件），需經管理層核准後才生效 / Example value from the planning document; requires management approval before taking effect'
      from public.policy_variable_defaults() d
     where not exists (select 1 from public.policy_variables pv where pv.tenant_id = p_tenant_id and pv.key = d.key)
    returning 1
  ) select count(*) into n from ins;
  return n;
end $$;

-- ===== apply template: reads bilingual objects (and still accepts plain strings) =====
create or replace function public.apply_industry_template(p_tenant_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_content jsonb; e jsonb; i int := 0;
  v_dept int := 0; v_proc int := 0; v_grade int := 0; v_vars int := 0;
  v_dept_id uuid;
begin
  if not public.has_tenant_role(p_tenant_id, array['owner','admin','hr']::public.member_role[]) then
    raise exception 'not allowed';
  end if;
  select it.content into v_content
    from public.tenants t join public.industry_templates it on it.id = t.industry_template_id
   where t.id = p_tenant_id;
  if v_content is null then raise exception 'tenant has no industry template'; end if;
  if exists (select 1 from public.departments where tenant_id = p_tenant_id) then
    raise exception 'template already applied';
  end if;

  i := 0;
  for e in select value from jsonb_array_elements(coalesce(v_content->'departments', '[]'::jsonb)) loop
    insert into public.departments(tenant_id, code, name, name_en, sort_order)
    values (p_tenant_id,
            coalesce(e->>'code', upper(regexp_replace(coalesce(e->>'name_en', e->>'name', e #>> '{}'), '[^A-Za-z0-9]+', '_', 'g'))),
            coalesce(e->>'name', e #>> '{}'), e->>'name_en', i);
    i := i + 1; v_dept := v_dept + 1;
  end loop;

  i := 0;
  for e in select value from jsonb_array_elements(coalesce(v_content->'processes', '[]'::jsonb)) loop
    v_dept_id := null;
    if e->>'department' is not null then
      select id into v_dept_id from public.departments where tenant_id = p_tenant_id and code = e->>'department';
    end if;
    insert into public.processes(tenant_id, code, name, name_en, department_id, sequence_no)
    values (p_tenant_id,
            coalesce(e->>'code', upper(regexp_replace(coalesce(e->>'name_en', e->>'name', e #>> '{}'), '[^A-Za-z0-9]+', '_', 'g'))),
            coalesce(e->>'name', e #>> '{}'), e->>'name_en', v_dept_id, i);
    i := i + 1; v_proc := v_proc + 1;
  end loop;

  for e in select value from jsonb_array_elements(coalesce(v_content->'job_grades', '[]'::jsonb)) loop
    insert into public.job_grades(tenant_id, code, name, name_en, level_order)
    values (p_tenant_id, e->>'code', e->>'name', e->>'name_en', (e->>'level')::int);
    v_grade := v_grade + 1;
  end loop;

  v_vars := public.seed_default_policy_variables(p_tenant_id);

  return jsonb_build_object('departments', v_dept, 'processes', v_proc, 'job_grades', v_grade, 'policy_variables', v_vars);
end $$;

-- ===== backfill for tenants that applied the older English-only template =====
create or replace function public.backfill_template_translations(p_tenant_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_content jsonb; n1 int; n2 int; n3 int; n4 int;
begin
  if not public.has_tenant_role(p_tenant_id, array['owner','admin','hr']::public.member_role[]) then
    raise exception 'not allowed';
  end if;
  select it.content into v_content
    from public.tenants t join public.industry_templates it on it.id = t.industry_template_id
   where t.id = p_tenant_id;
  if v_content is null then raise exception 'tenant has no industry template'; end if;

  -- Chinese name is replaced only where it still equals the untouched English template name
  update public.departments d
     set name_en = coalesce(d.name_en, t.name_en),
         name = case when d.name = t.name_en then t.name else d.name end
    from (select e->>'code' code, e->>'name' name, e->>'name_en' name_en
            from jsonb_array_elements(v_content->'departments') e) t
   where d.tenant_id = p_tenant_id and d.code = t.code;
  get diagnostics n1 = row_count;

  update public.processes d
     set name_en = coalesce(d.name_en, t.name_en),
         name = case when d.name = t.name_en then t.name else d.name end
    from (select e->>'code' code, e->>'name' name, e->>'name_en' name_en
            from jsonb_array_elements(v_content->'processes') e) t
   where d.tenant_id = p_tenant_id and d.code = t.code;
  get diagnostics n2 = row_count;

  -- grades: English text is always safe to fill; the Chinese name only on drafts (approved content is immutable)
  update public.job_grades g
     set name_en = coalesce(g.name_en, t.name_en),
         name = case when g.status = 'draft' and g.name = t.name_en then t.name else g.name end
    from (select e->>'code' code, e->>'name' name, e->>'name_en' name_en
            from jsonb_array_elements(v_content->'job_grades') e) t
   where g.tenant_id = p_tenant_id and g.code = t.code;
  get diagnostics n3 = row_count;

  update public.policy_variables pv
     set description_en = d.description_en
    from public.policy_variable_defaults() d
   where pv.tenant_id = p_tenant_id and pv.key = d.key and pv.description_en is null;
  get diagnostics n4 = row_count;

  return jsonb_build_object('departments', n1, 'processes', n2, 'job_grades', n3, 'policy_variables', n4);
end $$;
revoke all on function public.backfill_template_translations(uuid) from public, anon;
grant execute on function public.backfill_template_translations(uuid) to authenticated;
revoke all on function public.policy_variable_defaults() from public, anon;
grant execute on function public.policy_variable_defaults() to authenticated;
