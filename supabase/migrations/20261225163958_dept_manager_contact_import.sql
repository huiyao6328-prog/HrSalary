-- 部門主管：管哪些部門；員工與登入帳號對應；員工自改聯絡資料；員工 CSV 匯入；匯入匯出紀錄

create table public.department_managers (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  department_id uuid not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (department_id, user_id),
  foreign key (tenant_id, department_id) references public.departments(tenant_id, id)
);
create index department_managers_tenant_idx on public.department_managers(tenant_id);
create index department_managers_user_idx on public.department_managers(user_id);
alter table public.department_managers enable row level security;
create policy "members read" on public.department_managers for select to authenticated using (public.is_tenant_member(tenant_id));
create policy "admins insert" on public.department_managers for insert to authenticated
  with check (public.has_tenant_role(tenant_id, array['owner','admin','hr']::public.member_role[])
              and exists (select 1 from public.tenant_members m where m.tenant_id = department_managers.tenant_id and m.user_id = department_managers.user_id and m.role = 'dept_manager'));
create policy "admins delete" on public.department_managers for delete to authenticated
  using (public.has_tenant_role(tenant_id, array['owner','admin','hr']::public.member_role[]));
create trigger audit_department_managers after insert or update or delete on public.department_managers for each row execute function public.audit_trigger();

-- 這個人能不能管理（排班、核准）某部門：擁有者／管理員／人資全部，部門主管只有被指定的部門
create or replace function public.manages_department(p_tenant uuid, p_dept uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.has_tenant_role(p_tenant, array['owner','admin','hr']::public.member_role[])
      or exists (select 1 from public.department_managers d
                  join public.tenant_members m on m.tenant_id = d.tenant_id and m.user_id = d.user_id and m.role = 'dept_manager'
                 where d.tenant_id = p_tenant and d.department_id = p_dept and d.user_id = auth.uid());
$$;
revoke all on function public.manages_department(uuid, uuid) from public, anon;
grant execute on function public.manages_department(uuid, uuid) to authenticated;

-- 角色離開「部門主管」時，清掉他管的部門
create or replace function public.tg_clear_dept_manager() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.role = 'dept_manager' and (tg_op = 'DELETE' or new.role <> 'dept_manager') then
    delete from public.department_managers where tenant_id = old.tenant_id and user_id = old.user_id;
  end if;
  return coalesce(new, old);
end $$;
create trigger clear_dept_manager after update or delete on public.tenant_members
  for each row execute function public.tg_clear_dept_manager();

-- 員工 ↔ 登入帳號（一個帳號在一家公司只對應一位員工）
create unique index employees_user_unique on public.employees(tenant_id, user_id) where user_id is not null;

create or replace function public.link_employee_user(p_tenant uuid, p_employee uuid, p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.has_tenant_role(p_tenant, array['owner','admin']::public.member_role[]) then
    raise exception 'only owners and admins can link accounts';
  end if;
  if p_user is not null and not exists (select 1 from public.tenant_members where tenant_id = p_tenant and user_id = p_user) then
    raise exception 'that account is not a member of this company';
  end if;
  update public.employees set user_id = null where tenant_id = p_tenant and user_id = p_user and id <> p_employee and p_user is not null;
  update public.employees set user_id = p_user where tenant_id = p_tenant and id = p_employee;
  if not found then raise exception 'employee not found'; end if;
end $$;
revoke all on function public.link_employee_user(uuid, uuid, uuid) from public, anon;
grant execute on function public.link_employee_user(uuid, uuid, uuid) to authenticated;

-- 員工本人只能改自己的聯絡資料（白名單欄位）
create or replace function public.update_my_contact(p_tenant uuid, p_fields jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_emp uuid;
  k text;
  v_allowed text[] := array['personal_email','mobile','phone','address','registered_address','emergency_name','emergency_relation','emergency_phone'];
  v_sets text[] := '{}';
begin
  select id into v_emp from public.employees where tenant_id = p_tenant and user_id = auth.uid() and status = 'active';
  if v_emp is null then raise exception 'no active employee is linked to your account'; end if;
  for k in select jsonb_object_keys(p_fields) loop
    if not (k = any(v_allowed)) then raise exception 'field % cannot be changed here', k; end if;
    v_sets := v_sets || format('%I = nullif(trim(%L), '''')', k, p_fields ->> k);
  end loop;
  if array_length(v_sets, 1) is null then return; end if;
  execute format('update public.employees set %s where id = %L', array_to_string(v_sets, ', '), v_emp);
end $$;
revoke all on function public.update_my_contact(uuid, jsonb) from public, anon;
grant execute on function public.update_my_contact(uuid, jsonb) to authenticated;

-- 匯入匯出紀錄
create table public.data_transfer_log (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  user_id uuid not null default auth.uid(),
  kind text not null check (kind in ('import','export')),
  entity text not null,
  row_count int not null default 0,
  detail jsonb,
  created_at timestamptz not null default now()
);
create index data_transfer_log_tenant_idx on public.data_transfer_log(tenant_id, created_at desc);
alter table public.data_transfer_log enable row level security;
create policy "hr read" on public.data_transfer_log for select to authenticated
  using (public.has_tenant_role(tenant_id, array['owner','admin','hr']::public.member_role[]));

create or replace function public.log_data_export(p_tenant uuid, p_entity text, p_rows int, p_columns text[]) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.has_tenant_role(p_tenant, array['owner','admin','hr']::public.member_role[]) then raise exception 'not allowed'; end if;
  insert into public.data_transfer_log(tenant_id, kind, entity, row_count, detail)
  values (p_tenant, 'export', p_entity, p_rows, jsonb_build_object('columns', to_jsonb(p_columns), 'sensitive', 'national_id' = any(p_columns)));
end $$;
revoke all on function public.log_data_export(uuid, text, int, text[]) from public, anon;
grant execute on function public.log_data_export(uuid, text, int, text[]) to authenticated;

-- 員工 CSV 匯入：整批同一交易，任何一列失敗全部退回。以員工編號判斷新增或更新；
-- 只更新有給的欄位（空白不蓋掉，由前端把「-」轉成 null 才會清空）。
create or replace function public.import_employees(p_tenant uuid, p_rows jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  r jsonb; i int := 0; v_id uuid; v_ins int := 0; v_upd int := 0;
  k text; v_sets text[]; v_no text; v_mgr text; v_site text; v_b uuid; v_m uuid;
  v_cols text[] := array['last_name','middle_name','first_name','english_name','gender','birth_date','nationality','email','personal_email','mobile','phone','address','registered_address','emergency_name','emergency_relation','emergency_phone','hire_date','employment_type','probation_end','shift_type'];
begin
  if not public.has_tenant_role(p_tenant, array['owner','admin','hr']::public.member_role[]) then
    raise exception 'only owners, admins and HR can import employees';
  end if;
  if jsonb_typeof(p_rows) <> 'array' then raise exception 'rows must be an array'; end if;
  if jsonb_array_length(p_rows) > 2000 then raise exception 'at most 2000 rows per import'; end if;

  -- 第一輪：新增與更新（不含主管）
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
    foreach k in array v_cols loop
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
    if r ? 'national_id' then
      insert into public.employee_private(employee_id, tenant_id, national_id) values (v_id, p_tenant, nullif(trim(r ->> 'national_id'), ''))
      on conflict (employee_id) do update set national_id = excluded.national_id;
    end if;
  end loop;

  -- 第二輪：直屬主管（可能指向同一檔案裡剛新增的人）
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
revoke all on function public.import_employees(uuid, jsonb) from public, anon;
grant execute on function public.import_employees(uuid, jsonb) to authenticated;
