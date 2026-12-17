alter table public.policy_variables add column activated_at timestamptz;
alter table public.job_grades add column activated_at timestamptz;

-- status changes may only happen through transition_config (sets app.via_rpc)
create or replace function public.guard_versioned_config()
returns trigger language plpgsql set search_path = public as $$
begin
  new.updated_at := now();
  if old.status <> 'draft' and (
       new.key is distinct from old.key or
       new.value is distinct from old.value or
       new.value_type is distinct from old.value_type or
       new.version is distinct from old.version or
       new.effective_from is distinct from old.effective_from
     ) then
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

create or replace function public.guard_versioned_row()
returns trigger language plpgsql set search_path = public as $$
declare
  skip text[] := array['status','effective_to','approved_by','approved_at','updated_at','change_reason','activated_at'];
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

-- value in force on a given date (active or later archived versions that were really activated)
create or replace function public.get_policy_value(p_tenant uuid, p_key text, p_on date default current_date)
returns jsonb language sql stable set search_path = public as $$
  select value from public.policy_variables
   where tenant_id = p_tenant and key = p_key
     and activated_at is not null and status in ('active','archived')
     and effective_from <= p_on and (effective_to is null or p_on <= effective_to)
   order by effective_from desc, version desc
   limit 1;
$$;
grant execute on function public.get_policy_value(uuid, text, date) to authenticated;
revoke execute on function public.get_policy_value(uuid, text, date) from public, anon;

-- single entry point for submit / approve / reject / activate / archive
create or replace function public.transition_config(p_table text, p_id uuid, p_action text, p_comment text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_keycol text;
  v_tid uuid; v_status public.config_status; v_created uuid; v_ver int; v_eff date; v_key text;
  v_from public.config_status[]; v_to public.config_status; v_roles public.member_role[];
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  v_keycol := case p_table when 'policy_variables' then 'key'
                           when 'job_grades' then 'code'
                           when 'kpi_definitions' then 'code' end;
  if v_keycol is null then raise exception 'table % is not versioned', p_table; end if;

  execute format('select tenant_id, status, created_by, version, effective_from, %I from public.%I where id = $1', v_keycol, p_table)
    into v_tid, v_status, v_created, v_ver, v_eff, v_key using p_id;
  if v_tid is null then raise exception 'record not found'; end if;

  case p_action
    when 'submit'   then v_from := array['draft']::public.config_status[];   v_to := 'pending';  v_roles := array['owner','admin','hr']::public.member_role[];
    when 'approve'  then v_from := array['pending']::public.config_status[]; v_to := 'approved'; v_roles := array['owner','admin','approver']::public.member_role[];
    when 'reject'   then v_from := array['pending']::public.config_status[]; v_to := 'draft';    v_roles := array['owner','admin','approver']::public.member_role[];
    when 'activate' then v_from := array['approved']::public.config_status[]; v_to := 'active';  v_roles := array['owner','admin','approver']::public.member_role[];
    when 'archive'  then v_from := array['approved','active']::public.config_status[]; v_to := 'archived'; v_roles := array['owner','admin','approver']::public.member_role[];
    else raise exception 'unknown action %', p_action;
  end case;

  if not public.has_tenant_role(v_tid, v_roles) then raise exception 'not allowed'; end if;
  if not (v_status = any(v_from)) then
    raise exception 'cannot % a record in status %', p_action, v_status;
  end if;
  if p_action = 'submit' and v_eff is null then
    raise exception 'effective_from is required before submit';
  end if;
  if p_action = 'approve' and v_created = auth.uid()
     and coalesce(public.get_policy_value(v_tid, 'approval_require_different_user') = 'true'::jsonb, false) then
    raise exception 'policy requires a different person to approve';
  end if;

  perform set_config('app.via_rpc', '1', true);

  if p_action = 'activate' then
    execute format($q$update public.%I set status = 'archived',
                        effective_to = coalesce(effective_to, greatest(effective_from, $1 - 1))
                      where tenant_id = $2 and %I = $3 and status = 'active' and id <> $4$q$, p_table, v_keycol)
      using v_eff, v_tid, v_key, p_id;
    execute format('update public.%I set status = $1, activated_at = now() where id = $2', p_table)
      using v_to, p_id;
  else
    execute format('update public.%I set status = $1 where id = $2', p_table) using v_to, p_id;
  end if;

  insert into public.approval_records(tenant_id, entity_table, entity_id, version, action, comment, actor)
  values (v_tid, p_table, p_id, v_ver, p_action, p_comment, auth.uid());
end $$;
revoke all on function public.transition_config(text, uuid, text, text) from public, anon;
grant execute on function public.transition_config(text, uuid, text, text) to authenticated;

-- new draft version of an existing policy variable
create or replace function public.create_policy_variable_version(p_id uuid, p_value jsonb, p_effective_from date, p_reason text)
returns uuid language plpgsql security definer set search_path = public as $$
declare r public.policy_variables; v_new uuid;
begin
  select * into r from public.policy_variables where id = p_id;
  if r.id is null then raise exception 'record not found'; end if;
  if not public.has_tenant_role(r.tenant_id, array['owner','admin','hr']::public.member_role[]) then
    raise exception 'not allowed';
  end if;
  if exists (select 1 from public.policy_variables
              where tenant_id = r.tenant_id and key = r.key and status in ('draft','pending')) then
    raise exception 'an open draft or pending version already exists';
  end if;
  insert into public.policy_variables(tenant_id, key, value_type, value, description, version, status,
                                      effective_from, previous_version_id, change_reason)
  select r.tenant_id, r.key, r.value_type, p_value, r.description,
         (select max(version) + 1 from public.policy_variables where tenant_id = r.tenant_id and key = r.key),
         'draft', p_effective_from, r.id, p_reason
  returning id into v_new;
  return v_new;
end $$;
revoke all on function public.create_policy_variable_version(uuid, jsonb, date, text) from public, anon;
grant execute on function public.create_policy_variable_version(uuid, jsonb, date, text) to authenticated;

-- new draft version of an existing job grade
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
  insert into public.job_grades(tenant_id, code, name, level_order, description, version, status,
                                effective_from, previous_version_id, change_reason)
  select r.tenant_id, r.code, coalesce(p_name, r.name), r.level_order, coalesce(p_description, r.description),
         (select max(version) + 1 from public.job_grades where tenant_id = r.tenant_id and code = r.code),
         'draft', p_effective_from, r.id, p_reason
  returning id into v_new;
  return v_new;
end $$;
revoke all on function public.create_job_grade_version(uuid, text, text, date, text) from public, anon;
grant execute on function public.create_job_grade_version(uuid, text, text, date, text) to authenticated;

-- default example variables (drafts, marked as examples, need approval)
create or replace function public.seed_default_policy_variables(p_tenant_id uuid)
returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not public.has_tenant_role(p_tenant_id, array['owner','admin','hr']::public.member_role[]) then
    raise exception 'not allowed';
  end if;
  with d(key, value_type, value, description) as (values
    ('organization_model','string','"PROCESS_BASED"'::jsonb,'以製程為核心的生產管理架構'),
    ('process_supervisor_required','boolean','true'::jsonb,'主要製程是否必須配置專屬主管'),
    ('job_grade_min','string','"JG1"'::jsonb,'最低職級'),
    ('job_grade_max','string','"JG10"'::jsonb,'最高職級'),
    ('competency_level_count','number','4'::jsonb,'能力等級數（L1–L4）'),
    ('weight_kpi','number','70'::jsonb,'績效評估：KPI 權重（%）'),
    ('weight_competency','number','20'::jsonb,'績效評估：能力權重（%）'),
    ('weight_discipline','number','10'::jsonb,'績效評估：紀律權重（%）'),
    ('review_frequency','string','"MONTHLY"'::jsonb,'績效評估頻率'),
    ('performance_bonus_frequency','string','"QUARTERLY"'::jsonb,'績效獎金結算頻率'),
    ('salary_min_factor','number','0.85'::jsonb,'薪資級距下限係數（初步假設）'),
    ('salary_mid_factor','number','1.00'::jsonb,'薪資級距中位係數（初步假設）'),
    ('salary_max_factor','number','1.15'::jsonb,'薪資級距上限係數（初步假設）'),
    ('approval_require_different_user','boolean','false'::jsonb,'核准者是否必須不同於建立者')
  ), ins as (
    insert into public.policy_variables(tenant_id, key, value_type, value, description, change_reason)
    select p_tenant_id, d.key, d.value_type, d.value, d.description,
           '範例值（來自規劃文件），需經管理層核准後才生效'
      from d
     where not exists (select 1 from public.policy_variables pv where pv.tenant_id = p_tenant_id and pv.key = d.key)
    returning 1
  ) select count(*) into n from ins;
  return n;
end $$;
revoke all on function public.seed_default_policy_variables(uuid) from public, anon;
grant execute on function public.seed_default_policy_variables(uuid) to authenticated;

-- template apply now also seeds the example variables
create or replace function public.apply_industry_template(p_tenant_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_content jsonb;
  v_prod uuid;
  v_dept int := 0; v_proc int := 0; v_grade int := 0; v_vars int := 0;
  i int;
  grade_names text[] := array['Entry / Helper','Basic Operator / Assistant','Skilled Operator',
    'Senior Operator','Specialist','Team Leader','Supervisor','Department Manager',
    'Senior / Plant Manager','Executive'];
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

  for i in 0 .. coalesce(jsonb_array_length(v_content->'departments'),0) - 1 loop
    insert into public.departments(tenant_id, code, name, sort_order)
    values (p_tenant_id, upper(regexp_replace(v_content->'departments'->>i, '[^A-Za-z0-9]+', '_', 'g')),
            v_content->'departments'->>i, i);
    v_dept := v_dept + 1;
  end loop;

  select id into v_prod from public.departments
   where tenant_id = p_tenant_id and name = 'Production';

  for i in 0 .. coalesce(jsonb_array_length(v_content->'processes'),0) - 1 loop
    insert into public.processes(tenant_id, code, name, department_id, sequence_no)
    values (p_tenant_id, upper(regexp_replace(v_content->'processes'->>i, '[^A-Za-z0-9]+', '_', 'g')),
            v_content->'processes'->>i, v_prod, i);
    v_proc := v_proc + 1;
  end loop;

  for i in 1 .. 10 loop
    insert into public.job_grades(tenant_id, code, name, level_order)
    values (p_tenant_id, 'JG' || i, grade_names[i], i);
    v_grade := v_grade + 1;
  end loop;

  v_vars := public.seed_default_policy_variables(p_tenant_id);

  return jsonb_build_object('departments', v_dept, 'processes', v_proc, 'job_grades', v_grade, 'policy_variables', v_vars);
end $$;
