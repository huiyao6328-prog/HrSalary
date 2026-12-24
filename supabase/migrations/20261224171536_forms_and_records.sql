-- 第三批：表格（版本管理）、表格項目、系統內填寫紀錄（不可改，只能更正）、職責與表格的對應
create table public.forms (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  code text not null,
  name text not null,
  name_en text,
  description text,
  description_en text,
  frequency text not null default 'per_use' check (frequency in ('per_use','per_job','per_shift','daily','weekly','monthly')),
  version int not null default 1,
  status public.config_status not null default 'draft',
  effective_from date,
  effective_to date,
  previous_version_id uuid references public.forms(id),
  change_reason text,
  created_by uuid default auth.uid() references auth.users(id),
  approved_by uuid references auth.users(id),
  approved_at timestamptz,
  activated_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, code, version),
  unique (tenant_id, id),
  check (effective_to is null or effective_from is null or effective_to >= effective_from)
);
create trigger guard_forms before update on public.forms
  for each row execute function public.guard_versioned_row();

create table public.form_items (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  form_id uuid not null,
  label text not null,
  label_en text,
  item_type text not null check (item_type in ('check','number','text','select')),
  options text[],                 -- 選單的選項
  unit text,
  required boolean not null default false,
  min_value numeric,
  max_value numeric,
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, form_id) references public.forms(tenant_id, id) on delete cascade,
  check (item_type <> 'select' or coalesce(array_length(options, 1), 0) >= 1),
  check (min_value is null or max_value is null or max_value >= min_value)
);
create index form_items_form_idx on public.form_items(form_id);

-- 只有草稿版本的表格可以改項目
create or replace function public.guard_form_items()
returns trigger language plpgsql set search_path = public as $$
declare v_status public.config_status; v_form uuid;
begin
  v_form := case when tg_op = 'DELETE' then old.form_id else new.form_id end;
  select status into v_status from public.forms where id = v_form;
  if v_status is not null and v_status <> 'draft' then
    raise exception 'approved configuration content is immutable; create a new version instead';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
create trigger guard_form_items before insert or update or delete on public.form_items
  for each row execute function public.guard_form_items();

-- 填寫紀錄：新增後不可修改、不可刪除（沒有 update／delete 政策）；填錯用「更正」再寫一筆
create table public.form_records (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  form_id uuid not null,
  filled_on date not null default current_date,
  filled_by uuid not null default auth.uid() references auth.users(id),
  equipment_id uuid,
  answers jsonb not null default '{}'::jsonb,     -- { form_item_id: 值 }
  note text,
  corrects_record_id uuid,
  created_at timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, form_id) references public.forms(tenant_id, id),
  foreign key (tenant_id, equipment_id) references public.equipment(tenant_id, id),
  foreign key (tenant_id, corrects_record_id) references public.form_records(tenant_id, id)
);
create index form_records_form_idx on public.form_records(tenant_id, form_id, filled_on desc);

-- 職責用到的表格（以表格代碼對應，永遠用該代碼目前生效的版本）
create table public.responsibility_forms (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  responsibility_id uuid not null,
  form_code text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (responsibility_id, form_code),
  foreign key (tenant_id, responsibility_id) references public.responsibilities(tenant_id, id) on delete cascade
);

do $$
declare t text;
begin
  foreach t in array array['forms','form_items','form_records','responsibility_forms']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy "members read" on public.%I for select to authenticated using (public.is_tenant_member(tenant_id))', t);
    execute format('create index %I on public.%I(tenant_id)', t || '_tenant_idx', t);
    execute format('create trigger audit_%I after insert or update or delete on public.%I for each row execute function public.audit_trigger()', t, t);
    if t <> 'form_records' then
      execute format('create trigger set_updated_at before update on public.%I for each row execute function public.set_updated_at()', t);
    end if;
  end loop;
  foreach t in array array['form_items','responsibility_forms']
  loop
    execute format('create policy "editors insert" on public.%I for insert to authenticated with check (public.has_tenant_role(tenant_id, array[''owner'',''admin'',''hr'']::public.member_role[]))', t);
    execute format('create policy "editors update" on public.%I for update to authenticated using (public.has_tenant_role(tenant_id, array[''owner'',''admin'',''hr'']::public.member_role[])) with check (public.has_tenant_role(tenant_id, array[''owner'',''admin'',''hr'']::public.member_role[]))', t);
    execute format('create policy "editors delete" on public.%I for delete to authenticated using (public.has_tenant_role(tenant_id, array[''owner'',''admin'',''hr'']::public.member_role[]))', t);
  end loop;
end $$;
create policy "editors insert" on public.forms for insert to authenticated
  with check (status = 'draft' and public.has_tenant_role(tenant_id, array['owner','admin','hr']::public.member_role[]));
create policy "editors update" on public.forms for update to authenticated
  using (public.has_tenant_role(tenant_id, array['owner','admin','hr','approver']::public.member_role[]))
  with check (public.has_tenant_role(tenant_id, array['owner','admin','hr','approver']::public.member_role[]));
create policy "editors delete" on public.forms for delete to authenticated
  using (status = 'draft' and public.has_tenant_role(tenant_id, array['owner','admin','hr']::public.member_role[]));
-- form_records：除了 RPC 之外不開放直接寫入

-- 簽核流程加入表格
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
                           when 'kpi_definitions' then 'code'
                           when 'forms' then 'code' end;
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

-- 建立表格新版本：複製表單與全部項目，成為新草稿
create or replace function public.create_form_version(p_id uuid, p_effective_from date, p_reason text)
returns uuid language plpgsql security definer set search_path = public as $$
declare r public.forms; v_new uuid;
begin
  select * into r from public.forms where id = p_id;
  if r.id is null then raise exception 'record not found'; end if;
  if not public.has_tenant_role(r.tenant_id, array['owner','admin','hr']::public.member_role[]) then
    raise exception 'not allowed';
  end if;
  if exists (select 1 from public.forms where tenant_id = r.tenant_id and code = r.code and status in ('draft','pending')) then
    raise exception 'an open draft or pending version already exists';
  end if;
  insert into public.forms(tenant_id, code, name, name_en, description, description_en, frequency, version, status,
                           effective_from, previous_version_id, change_reason)
  select r.tenant_id, r.code, r.name, r.name_en, r.description, r.description_en, r.frequency,
         (select max(version) + 1 from public.forms where tenant_id = r.tenant_id and code = r.code),
         'draft', p_effective_from, r.id, p_reason
  returning id into v_new;
  insert into public.form_items(tenant_id, form_id, label, label_en, item_type, options, unit, required, min_value, max_value, sort_order)
  select tenant_id, v_new, label, label_en, item_type, options, unit, required, min_value, max_value, sort_order
    from public.form_items where form_id = p_id;
  return v_new;
end $$;
revoke all on function public.create_form_version(uuid, date, text) from public, anon;
grant execute on function public.create_form_version(uuid, date, text) to authenticated;

-- 填寫表格：只能填「目前生效」的版本；檢查必填、數字範圍、選單選項；viewer 不能填
create or replace function public.submit_form_record(p_form_id uuid, p_filled_on date, p_equipment uuid, p_values jsonb, p_note text, p_corrects uuid default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare f public.forms; it record; v jsonb; n numeric; v_id uuid; c public.form_records;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  select * into f from public.forms where id = p_form_id;
  if f.id is null then raise exception 'record not found'; end if;
  if not public.has_tenant_role(f.tenant_id, array['owner','admin','hr','approver']::public.member_role[]) then
    raise exception 'not allowed';
  end if;
  if f.status <> 'active' then raise exception 'form is not active'; end if;
  if p_corrects is not null then
    select * into c from public.form_records where id = p_corrects and tenant_id = f.tenant_id;
    if c.id is null then raise exception 'record not found'; end if;
    if c.form_id <> p_form_id then raise exception 'correction must use the same form version'; end if;
  end if;
  for it in select * from public.form_items where form_id = p_form_id loop
    v := p_values -> it.id::text;
    if v is null or v = 'null'::jsonb or (jsonb_typeof(v) = 'string' and btrim(v #>> '{}') = '') then
      if it.required then raise exception 'required item missing: %', it.label; end if;
      continue;
    end if;
    if it.item_type = 'check' and jsonb_typeof(v) <> 'boolean' then raise exception 'invalid value for %', it.label; end if;
    if it.item_type = 'number' then
      if jsonb_typeof(v) <> 'number' then raise exception 'invalid value for %', it.label; end if;
      n := (v #>> '{}')::numeric;
      if it.min_value is not null and n < it.min_value then raise exception 'value out of range for %', it.label; end if;
      if it.max_value is not null and n > it.max_value then raise exception 'value out of range for %', it.label; end if;
    end if;
    if it.item_type = 'text' and jsonb_typeof(v) <> 'string' then raise exception 'invalid value for %', it.label; end if;
    if it.item_type = 'select' and not ((v #>> '{}') = any(it.options)) then raise exception 'invalid option for %', it.label; end if;
  end loop;
  insert into public.form_records(tenant_id, form_id, filled_on, equipment_id, answers, note, corrects_record_id)
  values (f.tenant_id, p_form_id, coalesce(p_filled_on, current_date), p_equipment, coalesce(p_values, '{}'::jsonb), p_note, p_corrects)
  returning id into v_id;
  return v_id;
end $$;
revoke all on function public.submit_form_record(uuid, date, uuid, jsonb, text, uuid) from public, anon;
grant execute on function public.submit_form_record(uuid, date, uuid, jsonb, text, uuid) to authenticated;
