-- 英文版仍出現中文的原因之一：這些欄位原本只有一種語言。補上英文欄位（選填）。
alter table public.job_titles add column if not exists job_family_en text;
alter table public.job_titles add column if not exists aliases_en text[];
alter table public.responsibilities add column if not exists category_en text;
alter table public.competency_levels add column if not exists assessment_method_en text;
alter table public.kpi_definitions add column if not exists formula_text_en text;
alter table public.kpi_definitions add column if not exists data_source_en text;

-- KPI 核准後仍可修改英文說明，不必建立新版本（和 name_en、description_en 一樣）
create or replace function public.guard_versioned_row()
returns trigger language plpgsql set search_path = public as $$
declare
  skip text[] := array['status','effective_to','approved_by','approved_at','updated_at','change_reason',
                       'activated_at','name_en','description_en','formula_text_en','data_source_en'];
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

-- 建立 KPI 新版本時一併帶入英文公式與資料來源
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
  insert into public.kpi_definitions(tenant_id, code, name, name_en, description, description_en, formula_text, formula_text_en, unit,
                                     data_source, data_source_en, frequency, higher_is_better, version, status, effective_from,
                                     previous_version_id, change_reason)
  select r.tenant_id, r.code, coalesce(p_name, r.name), r.name_en, r.description, r.description_en,
         coalesce(p_formula_text, r.formula_text),
         case when p_formula_text is null or p_formula_text = r.formula_text then r.formula_text_en end,
         r.unit, r.data_source, r.data_source_en, r.frequency, r.higher_is_better,
         (select max(version) + 1 from public.kpi_definitions where tenant_id = r.tenant_id and code = r.code),
         'draft', p_effective_from, r.id, p_reason
  returning id into v_new;
  return v_new;
end $$;
revoke all on function public.create_kpi_definition_version(uuid, text, text, date, text) from public, anon;
grant execute on function public.create_kpi_definition_version(uuid, text, text, date, text) to authenticated;
