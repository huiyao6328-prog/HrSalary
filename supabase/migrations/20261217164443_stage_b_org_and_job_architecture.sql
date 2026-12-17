-- Stage B: organization & job architecture
create extension if not exists btree_gist with schema extensions;

create or replace function public.set_updated_at()
returns trigger language plpgsql set search_path = public as $$
begin new.updated_at := now(); return new; end $$;

-- ---------- departments ----------
create table public.departments (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  code text not null,
  name text not null,
  parent_id uuid,
  sort_order int not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, code),
  unique (tenant_id, id),
  foreign key (tenant_id, parent_id) references public.departments(tenant_id, id)
);

-- ---------- processes ----------
create table public.processes (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  code text not null,
  name text not null,
  department_id uuid,
  process_type text,
  sequence_no int not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, code),
  unique (tenant_id, id),
  foreign key (tenant_id, department_id) references public.departments(tenant_id, id)
);

-- ---------- job titles ----------
create table public.job_titles (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  code text not null,
  name text not null,
  job_family text,
  aliases text[] not null default '{}',
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, code),
  unique (tenant_id, id)
);

-- ---------- job grades (versioned: they drive salary) ----------
create table public.job_grades (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  code text not null,
  name text not null,
  level_order int not null,
  description text,
  version int not null default 1,
  status public.config_status not null default 'draft',
  effective_from date,
  effective_to date,
  previous_version_id uuid references public.job_grades(id),
  change_reason text,
  created_by uuid default auth.uid() references auth.users(id),
  approved_by uuid references auth.users(id),
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, code, version),
  unique (tenant_id, id),
  check (effective_to is null or effective_from is null or effective_to >= effective_from)
);

create or replace function public.guard_versioned_row()
returns trigger language plpgsql set search_path = public as $$
declare
  skip text[] := array['status','effective_to','approved_by','approved_at','updated_at','change_reason'];
begin
  if old.status <> 'draft'
     and (to_jsonb(new) - skip) is distinct from (to_jsonb(old) - skip) then
    raise exception 'approved configuration content is immutable; create a new version instead';
  end if;
  if new.status is distinct from old.status then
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
create trigger guard_job_grades before update on public.job_grades
  for each row execute function public.guard_versioned_row();

-- ---------- job positions ----------
create table public.job_positions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  code text not null,
  name text not null,
  department_id uuid,
  process_id uuid,
  job_title_id uuid not null,
  job_grade_id uuid,
  headcount int not null default 1 check (headcount >= 0),
  reports_to_position_id uuid,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, code),
  unique (tenant_id, id),
  foreign key (tenant_id, department_id) references public.departments(tenant_id, id),
  foreign key (tenant_id, process_id) references public.processes(tenant_id, id),
  foreign key (tenant_id, job_title_id) references public.job_titles(tenant_id, id),
  foreign key (tenant_id, job_grade_id) references public.job_grades(tenant_id, id),
  foreign key (tenant_id, reports_to_position_id) references public.job_positions(tenant_id, id),
  check (reports_to_position_id is distinct from id)
);

-- ---------- employees (minimal personal data) ----------
create table public.employees (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  user_id uuid references auth.users(id),
  employee_no text not null,
  full_name text not null,
  hire_date date,
  status text not null default 'active' check (status in ('active','inactive')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, employee_no),
  unique (tenant_id, id)
);

-- ---------- employee assignments (effective-dated history) ----------
create table public.employee_assignments (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  employee_id uuid not null,
  position_id uuid not null,
  is_primary boolean not null default true,
  effective_from date not null,
  effective_to date,
  change_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (tenant_id, employee_id) references public.employees(tenant_id, id),
  foreign key (tenant_id, position_id) references public.job_positions(tenant_id, id),
  check (effective_to is null or effective_to >= effective_from),
  exclude using gist (
    employee_id with =,
    daterange(effective_from, coalesce(effective_to, 'infinity'::date), '[]') with &&
  ) where (is_primary)
);

-- ---------- process assignments (who is in charge of a process) ----------
create table public.process_assignments (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  process_id uuid not null,
  employee_id uuid not null,
  role text not null check (role in ('in_charge','deputy')),
  effective_from date not null,
  effective_to date,
  change_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (tenant_id, process_id) references public.processes(tenant_id, id),
  foreign key (tenant_id, employee_id) references public.employees(tenant_id, id),
  check (effective_to is null or effective_to >= effective_from)
);

-- ---------- RLS, updated_at, audit for every stage B table ----------
do $$
declare t text;
begin
  foreach t in array array['departments','processes','job_titles','job_grades','job_positions',
                           'employees','employee_assignments','process_assignments']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy "members read" on public.%I for select to authenticated using (public.is_tenant_member(tenant_id))', t);
    execute format('create policy "editors insert" on public.%I for insert to authenticated with check (public.has_tenant_role(tenant_id, array[''owner'',''admin'',''hr'']::public.member_role[]))', t);
    execute format('create policy "editors update" on public.%I for update to authenticated using (public.has_tenant_role(tenant_id, array[''owner'',''admin'',''hr'',''approver'']::public.member_role[])) with check (public.has_tenant_role(tenant_id, array[''owner'',''admin'',''hr'',''approver'']::public.member_role[]))', t);
    execute format('create policy "editors delete" on public.%I for delete to authenticated using (public.has_tenant_role(tenant_id, array[''owner'',''admin'',''hr'']::public.member_role[]))', t);
    execute format('create trigger set_updated_at before update on public.%I for each row execute function public.set_updated_at()', t);
    execute format('create trigger audit_%I after insert or update or delete on public.%I for each row execute function public.audit_trigger()', t, t);
    execute format('create index %I on public.%I(tenant_id)', t || '_tenant_idx', t);
  end loop;
end $$;

-- grades: only drafts may be inserted or deleted
drop policy "editors insert" on public.job_grades;
create policy "editors insert" on public.job_grades for insert to authenticated
  with check (status = 'draft' and public.has_tenant_role(tenant_id, array['owner','admin','hr']::public.member_role[]));
drop policy "editors delete" on public.job_grades;
create policy "editors delete" on public.job_grades for delete to authenticated
  using (status = 'draft' and public.has_tenant_role(tenant_id, array['owner','admin','hr']::public.member_role[]));

create index employee_assignments_emp_idx on public.employee_assignments(employee_id);
create index job_positions_dept_idx on public.job_positions(tenant_id, department_id);

-- ---------- apply industry template: copy template content into company config ----------
create or replace function public.apply_industry_template(p_tenant_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_content jsonb;
  v_prod uuid;
  v_dept int := 0; v_proc int := 0; v_grade int := 0;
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

  return jsonb_build_object('departments', v_dept, 'processes', v_proc, 'job_grades', v_grade);
end $$;
revoke all on function public.apply_industry_template(uuid) from public, anon;
grant execute on function public.apply_industry_template(uuid) to authenticated;
