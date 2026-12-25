-- 員工個資分表：員工表只留名單類（編號、姓名、到職日…），個資搬到兩張表，各有自己的讀取規則。
--   employee_contact（聯絡）：擁有者／管理員／人資、員工本人、負責該員工目前任職部門的部門主管可讀。
--   employee_personal（出生日期、性別、國籍、戶籍地址）：只有擁有者／管理員／人資與員工本人可讀。
-- 寫入一律只有擁有者／管理員／人資（員工本人透過 update_my_contact）。刻意不掛 audit_trigger（稽核會寫明文）。

create table public.employee_contact (
  employee_id uuid primary key,
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  personal_email text,
  mobile text,
  phone text,
  address text,
  emergency_name text,
  emergency_relation text,
  emergency_phone text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (tenant_id, employee_id) references public.employees(tenant_id, id) on delete cascade
);
create table public.employee_personal (
  employee_id uuid primary key,
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  gender text check (gender is null or gender in ('male','female','other')),
  birth_date date,
  nationality text,
  registered_address text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (tenant_id, employee_id) references public.employees(tenant_id, id) on delete cascade
);
create index employee_contact_tenant_idx on public.employee_contact(tenant_id);
create index employee_personal_tenant_idx on public.employee_personal(tenant_id);

insert into public.employee_contact(employee_id, tenant_id, personal_email, mobile, phone, address, emergency_name, emergency_relation, emergency_phone)
select id, tenant_id, personal_email, mobile, phone, address, emergency_name, emergency_relation, emergency_phone from public.employees
 where coalesce(personal_email, mobile, phone, address, emergency_name, emergency_relation, emergency_phone) is not null;
insert into public.employee_personal(employee_id, tenant_id, gender, birth_date, nationality, registered_address)
select id, tenant_id, gender, birth_date, nationality, registered_address from public.employees
 where gender is not null or birth_date is not null or nationality is not null or registered_address is not null;

alter table public.employees
  drop column gender, drop column birth_date, drop column nationality, drop column registered_address,
  drop column personal_email, drop column mobile, drop column phone, drop column address,
  drop column emergency_name, drop column emergency_relation, drop column emergency_phone;

create or replace function public.can_view_employee_contact(p_tenant uuid, p_employee uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.has_tenant_role(p_tenant, array['owner','admin','hr']::public.member_role[])
      or exists (select 1 from public.employees e where e.id = p_employee and e.tenant_id = p_tenant and e.user_id = auth.uid())
      or exists (
        select 1
          from public.employee_assignments a
          join public.job_positions p on p.id = a.position_id and p.tenant_id = a.tenant_id
          join public.department_managers d on d.department_id = p.department_id and d.tenant_id = a.tenant_id
          join public.tenant_members m on m.tenant_id = d.tenant_id and m.user_id = d.user_id and m.role = 'dept_manager'
         where a.tenant_id = p_tenant and a.employee_id = p_employee
           and (a.effective_from is null or a.effective_from <= current_date) and (a.effective_to is null or a.effective_to >= current_date)
           and d.user_id = auth.uid());
$$;
create or replace function public.can_view_employee_personal(p_tenant uuid, p_employee uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.has_tenant_role(p_tenant, array['owner','admin','hr']::public.member_role[])
      or exists (select 1 from public.employees e where e.id = p_employee and e.tenant_id = p_tenant and e.user_id = auth.uid());
$$;
revoke all on function public.can_view_employee_contact(uuid, uuid) from public, anon;
revoke all on function public.can_view_employee_personal(uuid, uuid) from public, anon;
grant execute on function public.can_view_employee_contact(uuid, uuid) to authenticated;
grant execute on function public.can_view_employee_personal(uuid, uuid) to authenticated;

alter table public.employee_contact enable row level security;
alter table public.employee_personal enable row level security;
create policy "scoped read" on public.employee_contact for select to authenticated using (public.can_view_employee_contact(tenant_id, employee_id));
create policy "scoped read" on public.employee_personal for select to authenticated using (public.can_view_employee_personal(tenant_id, employee_id));
do $$
declare t text;
begin
  foreach t in array array['employee_contact','employee_personal'] loop
    execute format('create policy "hr insert" on public.%I for insert to authenticated with check (public.has_tenant_role(tenant_id, array[''owner'',''admin'',''hr'']::public.member_role[]))', t);
    execute format('create policy "hr update" on public.%I for update to authenticated using (public.has_tenant_role(tenant_id, array[''owner'',''admin'',''hr'']::public.member_role[])) with check (public.has_tenant_role(tenant_id, array[''owner'',''admin'',''hr'']::public.member_role[]))', t);
    execute format('create policy "hr delete" on public.%I for delete to authenticated using (public.has_tenant_role(tenant_id, array[''owner'',''admin'',''hr'']::public.member_role[]))', t);
    execute format('create trigger set_updated_at before update on public.%I for each row execute function public.set_updated_at()', t);
  end loop;
end $$;

-- 員工本人改自己的聯絡資料：改寫入 employee_contact
create or replace function public.update_my_contact(p_tenant uuid, p_fields jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_emp uuid;
  k text;
  v_allowed text[] := array['personal_email','mobile','phone','address','emergency_name','emergency_relation','emergency_phone'];
  v_sets text[] := '{}';
begin
  select id into v_emp from public.employees where tenant_id = p_tenant and user_id = auth.uid() and status = 'active';
  if v_emp is null then raise exception 'no active employee is linked to your account'; end if;
  for k in select jsonb_object_keys(p_fields) loop
    if not (k = any(v_allowed)) then raise exception 'field % cannot be changed here', k; end if;
    v_sets := v_sets || format('%I = nullif(trim(%L), '''')', k, p_fields ->> k);
  end loop;
  if array_length(v_sets, 1) is null then return; end if;
  insert into public.employee_contact(employee_id, tenant_id) values (v_emp, p_tenant) on conflict (employee_id) do nothing;
  execute format('update public.employee_contact set %s where employee_id = %L', array_to_string(v_sets, ', '), v_emp);
end $$;

-- CSV 匯入：依欄位寫入對應的表
create or replace function public.import_employees(p_tenant uuid, p_rows jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  r jsonb; i int := 0; v_id uuid; v_ins int := 0; v_upd int := 0;
  k text; v_sets text[]; v_no text; v_mgr text; v_b uuid; v_m uuid;
  v_emp_cols text[] := array['last_name','middle_name','first_name','english_name','email','hire_date','employment_type','probation_end','shift_type'];
  v_contact_cols text[] := array['personal_email','mobile','phone','address','emergency_name','emergency_relation','emergency_phone'];
  v_personal_cols text[] := array['gender','birth_date','nationality','registered_address'];
begin
  if not public.has_tenant_role(p_tenant, array['owner','admin','hr']::public.member_role[]) then
    raise exception 'only owners, admins and HR can import employees';
  end if;
  if jsonb_typeof(p_rows) <> 'array' then raise exception 'rows must be an array'; end if;
  if jsonb_array_length(p_rows) > 2000 then raise exception 'at most 2000 rows per import'; end if;

  for r in select * from jsonb_array_elements(p_rows) loop
    i := i + 1;
    v_no := nullif(trim(r ->> 'employee_no'), '');
    if v_no is null then raise exception 'row %: employee_no is required', i; end if;
    select id into v_id from public.employees where tenant_id = p_tenant and employee_no = v_no;
    if v_id is null then
      if nullif(trim(coalesce(r ->> 'first_name', '')), '') is null then raise exception 'row % (%): first_name is required for a new employee', i, v_no; end if;
      insert into public.employees(tenant_id, employee_no, full_name, first_name) values (p_tenant, v_no, v_no, trim(r ->> 'first_name')) returning id into v_id;
      v_ins := v_ins + 1;
    else
      v_upd := v_upd + 1;
    end if;

    v_sets := '{}';
    foreach k in array v_emp_cols loop
      if r ? k then v_sets := v_sets || format('%I = (jsonb_populate_record(null::public.employees, $2)).%I', k, k); end if;
    end loop;
    if r ? 'work_site_code' then
      if r ->> 'work_site_code' is null then v_b := null;
      else
        select id into v_b from public.buildings where tenant_id = p_tenant and code = r ->> 'work_site_code';
        if v_b is null then raise exception 'row % (%): unknown work site code %', i, v_no, r ->> 'work_site_code'; end if;
      end if;
      v_sets := v_sets || format('work_building_id = %L', v_b);
    end if;
    if array_length(v_sets, 1) is not null then
      begin
        execute format('update public.employees set %s where id = $1', array_to_string(v_sets, ', ')) using v_id, r;
      exception when others then
        raise exception 'row % (%): %', i, v_no, sqlerrm;
      end;
    end if;

    v_sets := '{}';
    foreach k in array v_contact_cols loop
      if r ? k then v_sets := v_sets || format('%I = (jsonb_populate_record(null::public.employee_contact, $2)).%I', k, k); end if;
    end loop;
    if array_length(v_sets, 1) is not null then
      insert into public.employee_contact(employee_id, tenant_id) values (v_id, p_tenant) on conflict (employee_id) do nothing;
      begin
        execute format('update public.employee_contact set %s where employee_id = $1', array_to_string(v_sets, ', ')) using v_id, r;
      exception when others then
        raise exception 'row % (%): %', i, v_no, sqlerrm;
      end;
    end if;

    v_sets := '{}';
    foreach k in array v_personal_cols loop
      if r ? k then v_sets := v_sets || format('%I = (jsonb_populate_record(null::public.employee_personal, $2)).%I', k, k); end if;
    end loop;
    if array_length(v_sets, 1) is not null then
      insert into public.employee_personal(employee_id, tenant_id) values (v_id, p_tenant) on conflict (employee_id) do nothing;
      begin
        execute format('update public.employee_personal set %s where employee_id = $1', array_to_string(v_sets, ', ')) using v_id, r;
      exception when others then
        raise exception 'row % (%): %', i, v_no, sqlerrm;
      end;
    end if;

    if r ? 'national_id' then
      insert into public.employee_private(employee_id, tenant_id, national_id) values (v_id, p_tenant, nullif(trim(r ->> 'national_id'), ''))
      on conflict (employee_id) do update set national_id = excluded.national_id;
    end if;
  end loop;

  i := 0;
  for r in select * from jsonb_array_elements(p_rows) loop
    i := i + 1;
    if r ? 'manager_no' then
      v_no := trim(r ->> 'employee_no');
      v_mgr := nullif(trim(coalesce(r ->> 'manager_no', '')), '');
      if v_mgr is null then v_m := null;
      else
        select id into v_m from public.employees where tenant_id = p_tenant and employee_no = v_mgr;
        if v_m is null then raise exception 'row % (%): manager % does not exist', i, v_no, v_mgr; end if;
      end if;
      begin
        update public.employees set manager_employee_id = v_m where tenant_id = p_tenant and employee_no = v_no;
      exception when others then
        raise exception 'row % (%): %', i, v_no, sqlerrm;
      end;
    end if;
  end loop;

  insert into public.data_transfer_log(tenant_id, kind, entity, row_count, detail)
  values (p_tenant, 'import', 'employees', jsonb_array_length(p_rows), jsonb_build_object('inserted', v_ins, 'updated', v_upd));
  return jsonb_build_object('inserted', v_ins, 'updated', v_upd);
end $$;
