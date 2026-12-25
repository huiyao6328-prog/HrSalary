-- 排班核心：機械班制與開機計畫、班表指定機械與加班、部門主管可排班
-- 1) 機械：使用的班制、每週開機日、每班固定加班
alter table public.equipment
  add column shift_pattern_id uuid,
  add column run_weekdays int[] not null default '{1,2,3,4,5,6}',
  add column fixed_overtime_hours numeric(4,2) not null default 0 check (fixed_overtime_hours >= 0 and fixed_overtime_hours <= 12),
  add constraint equipment_shift_pattern_fk foreign key (tenant_id, shift_pattern_id) references public.shift_patterns(tenant_id, id),
  add constraint equipment_run_weekdays_ck check (run_weekdays <@ array[0,1,2,3,4,5,6]);

-- 2) 開機計畫的例外：某天某班照常開或不開（slot_id 空白 = 當天全部班別）
create table public.equipment_run_overrides (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  equipment_id uuid not null,
  run_date date not null,
  slot_id uuid,
  is_running boolean not null,
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (tenant_id, equipment_id) references public.equipment(tenant_id, id) on delete cascade,
  foreign key (tenant_id, slot_id) references public.shift_slots(tenant_id, id) on delete cascade
);
create unique index equipment_run_overrides_uq on public.equipment_run_overrides(equipment_id, run_date, coalesce(slot_id, '00000000-0000-0000-0000-000000000000'::uuid));
create index equipment_run_overrides_date_idx on public.equipment_run_overrides(tenant_id, run_date);

-- 3) 班表：負責機械與加班
alter table public.roster_entries
  add column equipment_id uuid,
  add column overtime_hours numeric(4,2) not null default 0 check (overtime_hours >= 0 and overtime_hours <= 12),
  add column overtime_source text not null default 'manual' check (overtime_source in ('machine','manual')),
  add constraint roster_entries_equipment_fk foreign key (tenant_id, equipment_id) references public.equipment(tenant_id, id),
  add constraint roster_entries_ot_needs_slot check (overtime_hours = 0 or slot_id is not null);
create index roster_entries_equipment_idx on public.roster_entries(tenant_id, equipment_id, work_date) where equipment_id is not null;

-- 4) 權限：擁有者／管理員／人資全部；部門主管只能排自己部門的人與機械
create or replace function public.can_roster_employee(p_tenant uuid, p_employee uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.has_tenant_role(p_tenant, array['owner','admin','hr']::public.member_role[])
      or exists (
        select 1 from public.employee_assignments a
          join public.job_positions p on p.id = a.position_id and p.tenant_id = a.tenant_id
         where a.tenant_id = p_tenant and a.employee_id = p_employee
           and (a.effective_from is null or a.effective_from <= current_date + 62)
           and (a.effective_to is null or a.effective_to >= current_date - 62)
           and public.manages_department(p_tenant, p.department_id));
$$;
revoke all on function public.can_roster_employee(uuid, uuid) from public, anon;
grant execute on function public.can_roster_employee(uuid, uuid) to authenticated;

drop policy "editors insert" on public.roster_entries;
drop policy "editors update" on public.roster_entries;
drop policy "editors delete" on public.roster_entries;
create policy "managers insert" on public.roster_entries for insert to authenticated with check (public.can_roster_employee(tenant_id, employee_id));
create policy "managers update" on public.roster_entries for update to authenticated using (public.can_roster_employee(tenant_id, employee_id)) with check (public.can_roster_employee(tenant_id, employee_id));
create policy "managers delete" on public.roster_entries for delete to authenticated using (public.can_roster_employee(tenant_id, employee_id));

alter table public.equipment_run_overrides enable row level security;
create policy "members read" on public.equipment_run_overrides for select to authenticated using (public.is_tenant_member(tenant_id));
create policy "managers insert" on public.equipment_run_overrides for insert to authenticated with check (public.has_tenant_role(tenant_id, array['owner','admin','hr']::public.member_role[]) or exists (select 1 from public.equipment e where e.id = equipment_id and e.tenant_id = tenant_id and public.manages_department(tenant_id, e.department_id)));
create policy "managers update" on public.equipment_run_overrides for update to authenticated using (public.has_tenant_role(tenant_id, array['owner','admin','hr']::public.member_role[]) or exists (select 1 from public.equipment e where e.id = equipment_id and e.tenant_id = tenant_id and public.manages_department(tenant_id, e.department_id))) with check (public.has_tenant_role(tenant_id, array['owner','admin','hr']::public.member_role[]) or exists (select 1 from public.equipment e where e.id = equipment_id and e.tenant_id = tenant_id and public.manages_department(tenant_id, e.department_id)));
create policy "managers delete" on public.equipment_run_overrides for delete to authenticated using (public.has_tenant_role(tenant_id, array['owner','admin','hr']::public.member_role[]) or exists (select 1 from public.equipment e where e.id = equipment_id and e.tenant_id = tenant_id and public.manages_department(tenant_id, e.department_id)));
create trigger set_updated_at before update on public.equipment_run_overrides for each row execute function public.set_updated_at();
create trigger audit_equipment_run_overrides after insert or update or delete on public.equipment_run_overrides for each row execute function public.audit_trigger();
create index equipment_run_overrides_tenant_idx on public.equipment_run_overrides(tenant_id);
