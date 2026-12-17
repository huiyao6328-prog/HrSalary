-- Stage A: platform foundation (multi-tenant, RLS, audit, approval, versioned config)
create type public.member_role as enum ('owner','admin','hr','approver','viewer');
create type public.config_status as enum ('draft','pending','approved','active','archived');

create table public.industry_templates (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  description text,
  content jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
alter table public.industry_templates enable row level security;
create policy "templates readable by signed-in users" on public.industry_templates
  for select to authenticated using (true);

create table public.tenants (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null unique,
  industry_template_id uuid references public.industry_templates(id),
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.tenants enable row level security;

create table public.tenant_members (
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role public.member_role not null default 'viewer',
  created_at timestamptz not null default now(),
  primary key (tenant_id, user_id)
);
create index tenant_members_user_idx on public.tenant_members(user_id);
alter table public.tenant_members enable row level security;

create or replace function public.is_tenant_member(tid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.tenant_members
                 where tenant_id = tid and user_id = auth.uid());
$$;

create or replace function public.has_tenant_role(tid uuid, roles public.member_role[])
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.tenant_members
                 where tenant_id = tid and user_id = auth.uid() and role = any(roles));
$$;

revoke all on function public.is_tenant_member(uuid) from public, anon;
revoke all on function public.has_tenant_role(uuid, public.member_role[]) from public, anon;
grant execute on function public.is_tenant_member(uuid) to authenticated;
grant execute on function public.has_tenant_role(uuid, public.member_role[]) to authenticated;

create policy "members read own tenant" on public.tenants
  for select to authenticated using (public.is_tenant_member(id));
create policy "owner/admin update tenant" on public.tenants
  for update to authenticated
  using (public.has_tenant_role(id, array['owner','admin']::public.member_role[]))
  with check (public.has_tenant_role(id, array['owner','admin']::public.member_role[]));

create policy "members read members" on public.tenant_members
  for select to authenticated using (public.is_tenant_member(tenant_id));
create policy "owner/admin add members" on public.tenant_members
  for insert to authenticated
  with check (public.has_tenant_role(tenant_id, array['owner','admin']::public.member_role[]));
create policy "owner/admin update members" on public.tenant_members
  for update to authenticated
  using (public.has_tenant_role(tenant_id, array['owner','admin']::public.member_role[]))
  with check (public.has_tenant_role(tenant_id, array['owner','admin']::public.member_role[]));
create policy "owner/admin remove members" on public.tenant_members
  for delete to authenticated
  using (public.has_tenant_role(tenant_id, array['owner','admin']::public.member_role[]));

create or replace function public.create_tenant(p_name text, p_slug text, p_template_code text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_tid uuid;
  v_tpl uuid;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  if p_template_code is not null then
    select id into v_tpl from public.industry_templates where code = p_template_code;
  end if;
  insert into public.tenants(name, slug, industry_template_id, created_by)
  values (p_name, p_slug, v_tpl, auth.uid()) returning id into v_tid;
  insert into public.tenant_members(tenant_id, user_id, role) values (v_tid, auth.uid(), 'owner');
  return v_tid;
end $$;
revoke all on function public.create_tenant(text,text,text) from public, anon;
grant execute on function public.create_tenant(text,text,text) to authenticated;

create table public.audit_logs (
  id bigint generated always as identity primary key,
  tenant_id uuid,
  table_name text not null,
  record_id text,
  action text not null,
  old_data jsonb,
  new_data jsonb,
  actor uuid,
  created_at timestamptz not null default now()
);
create index audit_logs_tenant_idx on public.audit_logs(tenant_id, created_at desc);
alter table public.audit_logs enable row level security;
create policy "owner/admin read audit" on public.audit_logs
  for select to authenticated
  using (tenant_id is not null and public.has_tenant_role(tenant_id, array['owner','admin']::public.member_role[]));

create or replace function public.audit_trigger()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  j jsonb := to_jsonb(coalesce(new, old));
  v_tid uuid;
begin
  v_tid := coalesce((j->>'tenant_id')::uuid,
                    case when tg_table_name = 'tenants' then (j->>'id')::uuid end);
  insert into public.audit_logs(tenant_id, table_name, record_id, action, old_data, new_data, actor)
  values (v_tid, tg_table_name, coalesce(j->>'id', j->>'user_id'), tg_op,
          case when tg_op in ('UPDATE','DELETE') then to_jsonb(old) end,
          case when tg_op in ('INSERT','UPDATE') then to_jsonb(new) end,
          auth.uid());
  return coalesce(new, old);
end $$;

create trigger audit_tenants after insert or update or delete on public.tenants
  for each row execute function public.audit_trigger();
create trigger audit_tenant_members after insert or update or delete on public.tenant_members
  for each row execute function public.audit_trigger();

create table public.approval_records (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  entity_table text not null,
  entity_id uuid not null,
  version int,
  action text not null check (action in ('submit','approve','reject','activate','archive')),
  comment text,
  actor uuid not null default auth.uid() references auth.users(id),
  created_at timestamptz not null default now()
);
create index approval_records_entity_idx on public.approval_records(tenant_id, entity_table, entity_id);
alter table public.approval_records enable row level security;
create policy "members read approvals" on public.approval_records
  for select to authenticated using (public.is_tenant_member(tenant_id));
create policy "approvers write approvals" on public.approval_records
  for insert to authenticated
  with check (actor = auth.uid()
    and public.has_tenant_role(tenant_id, array['owner','admin','hr','approver']::public.member_role[]));

create table public.policy_variables (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  key text not null,
  value_type text not null check (value_type in ('string','number','boolean','json')),
  value jsonb not null,
  description text,
  version int not null default 1,
  status public.config_status not null default 'draft',
  effective_from date,
  effective_to date,
  previous_version_id uuid references public.policy_variables(id),
  change_reason text,
  created_by uuid default auth.uid() references auth.users(id),
  approved_by uuid references auth.users(id),
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, key, version),
  check (effective_to is null or effective_from is null or effective_to >= effective_from)
);
create index policy_variables_lookup_idx on public.policy_variables(tenant_id, key, status);
alter table public.policy_variables enable row level security;

create policy "members read variables" on public.policy_variables
  for select to authenticated using (public.is_tenant_member(tenant_id));
create policy "editors create variables" on public.policy_variables
  for insert to authenticated
  with check (status = 'draft'
    and public.has_tenant_role(tenant_id, array['owner','admin','hr']::public.member_role[]));
create policy "editors/approvers update variables" on public.policy_variables
  for update to authenticated
  using (public.has_tenant_role(tenant_id, array['owner','admin','hr','approver']::public.member_role[]))
  with check (public.has_tenant_role(tenant_id, array['owner','admin','hr','approver']::public.member_role[]));
create policy "editors delete draft variables" on public.policy_variables
  for delete to authenticated
  using (status = 'draft'
    and public.has_tenant_role(tenant_id, array['owner','admin','hr']::public.member_role[]));

create or replace function public.guard_versioned_config()
returns trigger language plpgsql as $$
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

create trigger guard_policy_variables before update on public.policy_variables
  for each row execute function public.guard_versioned_config();
create trigger audit_policy_variables after insert or update or delete on public.policy_variables
  for each row execute function public.audit_trigger();

insert into public.industry_templates(code, name, description, content) values
('printing_packaging', 'Printing & Packaging Manufacturing',
 'Starter template for printing and food-packaging manufacturers',
 '{"departments":["Production","QA","PPC","Maintenance","HR","Admin"],
   "processes":["Prepress","Offset Printing","Flexo Printing","Slitting","Sheeting","Die Cutting","Paper Cup","Paper Bag","Paper Box","Corrugated","Packing"],
   "job_grades":{"min":"JG1","max":"JG10"}}'::jsonb);
