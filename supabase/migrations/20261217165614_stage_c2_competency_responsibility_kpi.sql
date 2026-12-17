-- ---------- competencies ----------
create table public.competencies (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  code text not null,
  name text not null,
  category text not null default 'skill' check (category in ('knowledge','skill','behavior')),
  description text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, code),
  unique (tenant_id, id)
);

create table public.competency_levels (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  competency_id uuid not null,
  level int not null check (level >= 1),
  name text,
  description text,
  assessment_method text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (competency_id, level),
  foreign key (tenant_id, competency_id) references public.competencies(tenant_id, id)
);

create table public.position_competencies (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  position_id uuid not null,
  competency_id uuid not null,
  required_level int not null check (required_level >= 1),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (position_id, competency_id),
  foreign key (tenant_id, position_id) references public.job_positions(tenant_id, id),
  foreign key (tenant_id, competency_id) references public.competencies(tenant_id, id)
);

create table public.employee_competencies (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  employee_id uuid not null,
  competency_id uuid not null,
  level int not null check (level >= 1),
  assessed_on date not null,
  assessed_by uuid default auth.uid() references auth.users(id),
  evidence text,
  valid_until date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (tenant_id, employee_id) references public.employees(tenant_id, id),
  foreign key (tenant_id, competency_id) references public.competencies(tenant_id, id)
);
create index employee_competencies_emp_idx on public.employee_competencies(employee_id, competency_id, assessed_on desc);

-- ---------- responsibilities + RACI ----------
create table public.responsibilities (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  code text not null,
  name text not null,
  category text,
  description text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, code),
  unique (tenant_id, id)
);

create table public.position_responsibilities (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  position_id uuid not null,
  responsibility_id uuid not null,
  raci text not null check (raci in ('R','A','C','I')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (position_id, responsibility_id),
  foreign key (tenant_id, position_id) references public.job_positions(tenant_id, id),
  foreign key (tenant_id, responsibility_id) references public.responsibilities(tenant_id, id)
);
-- exactly one Accountable position per responsibility
create unique index position_responsibilities_one_accountable
  on public.position_responsibilities(responsibility_id) where raci = 'A';

-- ---------- KPI definitions (versioned: they drive bonus) ----------
create table public.kpi_definitions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  code text not null,
  name text not null,
  description text,
  formula_text text,
  unit text,
  data_source text,
  frequency text,
  higher_is_better boolean not null default true,
  version int not null default 1,
  status public.config_status not null default 'draft',
  effective_from date,
  effective_to date,
  previous_version_id uuid references public.kpi_definitions(id),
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
create trigger guard_kpi_definitions before update on public.kpi_definitions
  for each row execute function public.guard_versioned_row();

create table public.position_kpis (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  position_id uuid not null,
  kpi_definition_id uuid not null,
  weight numeric not null check (weight >= 0 and weight <= 100),
  target_value numeric,
  target_note text,
  effective_from date not null,
  effective_to date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (tenant_id, position_id) references public.job_positions(tenant_id, id),
  foreign key (tenant_id, kpi_definition_id) references public.kpi_definitions(tenant_id, id),
  check (effective_to is null or effective_to >= effective_from)
);
create index position_kpis_pos_idx on public.position_kpis(position_id);

-- ---------- RLS / updated_at / audit ----------
do $$
declare t text;
begin
  foreach t in array array['competencies','competency_levels','position_competencies','employee_competencies',
                           'responsibilities','position_responsibilities','kpi_definitions','position_kpis']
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

drop policy "editors insert" on public.kpi_definitions;
create policy "editors insert" on public.kpi_definitions for insert to authenticated
  with check (status = 'draft' and public.has_tenant_role(tenant_id, array['owner','admin','hr']::public.member_role[]));
drop policy "editors delete" on public.kpi_definitions;
create policy "editors delete" on public.kpi_definitions for delete to authenticated
  using (status = 'draft' and public.has_tenant_role(tenant_id, array['owner','admin','hr']::public.member_role[]));

-- new draft version of a KPI definition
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
  insert into public.kpi_definitions(tenant_id, code, name, description, formula_text, unit, data_source, frequency,
                                     higher_is_better, version, status, effective_from, previous_version_id, change_reason)
  select r.tenant_id, r.code, coalesce(p_name, r.name), r.description, coalesce(p_formula_text, r.formula_text),
         r.unit, r.data_source, r.frequency, r.higher_is_better,
         (select max(version) + 1 from public.kpi_definitions where tenant_id = r.tenant_id and code = r.code),
         'draft', p_effective_from, r.id, p_reason
  returning id into v_new;
  return v_new;
end $$;
revoke all on function public.create_kpi_definition_version(uuid, text, text, date, text) from public, anon;
grant execute on function public.create_kpi_definition_version(uuid, text, text, date, text) to authenticated;
