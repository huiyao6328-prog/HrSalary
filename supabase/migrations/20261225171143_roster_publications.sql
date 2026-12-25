-- 班表發布：每個部門每週一筆。發布後前端鎖住該週，要改先取消發布；只是前端提醒，不是資料庫強制。
create table public.roster_publications (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  department_id uuid not null,
  week_start date not null check (extract(isodow from week_start) = 1),
  published_by uuid not null default auth.uid(),
  published_at timestamptz not null default now(),
  unique (department_id, week_start),
  foreign key (tenant_id, department_id) references public.departments(tenant_id, id) on delete cascade
);
create index roster_publications_tenant_idx on public.roster_publications(tenant_id, week_start);
alter table public.roster_publications enable row level security;
create policy "members read" on public.roster_publications for select to authenticated using (public.is_tenant_member(tenant_id));
create policy "managers insert" on public.roster_publications for insert to authenticated with check (public.has_tenant_role(tenant_id, array['owner','admin','hr']::public.member_role[]) or public.manages_department(tenant_id, department_id));
create policy "managers delete" on public.roster_publications for delete to authenticated using (public.has_tenant_role(tenant_id, array['owner','admin','hr']::public.member_role[]) or public.manages_department(tenant_id, department_id));
create trigger audit_roster_publications after insert or update or delete on public.roster_publications for each row execute function public.audit_trigger();
