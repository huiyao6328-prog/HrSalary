-- 請假與換班
-- 假別主檔
create table public.leave_types (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  code text not null, name text not null, name_en text,
  is_paid boolean not null default true,
  sort_order int not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (tenant_id, code), unique (tenant_id, id)
);
create or replace function public.seed_leave_types(p_tenant uuid) returns void
language sql security definer set search_path = public as $$
  insert into public.leave_types(tenant_id, code, name, name_en, is_paid, sort_order) values
    (p_tenant, 'ANNUAL', '特休', 'Annual leave', true, 1),
    (p_tenant, 'PERSONAL', '事假', 'Personal leave', false, 2),
    (p_tenant, 'SICK', '病假', 'Sick leave', true, 3),
    (p_tenant, 'OFFICIAL', '公假', 'Official leave', true, 4),
    (p_tenant, 'MARRIAGE', '婚假', 'Marriage leave', true, 5),
    (p_tenant, 'BEREAVEMENT', '喪假', 'Bereavement leave', true, 6),
    (p_tenant, 'MATERNITY', '產假', 'Maternity leave', true, 7)
  on conflict (tenant_id, code) do nothing;
$$;
revoke all on function public.seed_leave_types(uuid) from public, anon, authenticated;
create or replace function public.tg_seed_leave_types() returns trigger language plpgsql security definer set search_path = public as $$
begin perform public.seed_leave_types(new.id); return new; end $$;
create trigger seed_leave_types after insert on public.tenants for each row execute function public.tg_seed_leave_types();
select public.seed_leave_types(id) from public.tenants;

-- 請假單
create table public.leave_requests (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  employee_id uuid not null,
  leave_type_id uuid not null,
  start_date date not null,
  end_date date not null,
  hours numeric(6,2) not null check (hours > 0),
  reason text,
  status text not null default 'pending' check (status in ('pending','approved','rejected','cancelled')),
  requested_by uuid not null default auth.uid(),
  decided_by uuid, decided_at timestamptz, decision_note text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  check (end_date >= start_date),
  unique (tenant_id, id),
  foreign key (tenant_id, employee_id) references public.employees(tenant_id, id),
  foreign key (tenant_id, leave_type_id) references public.leave_types(tenant_id, id)
);
create index leave_requests_emp_idx on public.leave_requests(tenant_id, employee_id, start_date);

-- 換班單：同一天兩人互換整個班（含負責機械與加班）
create table public.shift_swaps (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  work_date date not null,
  requester_id uuid not null,
  partner_id uuid not null,
  requester_slot_id uuid, requester_equipment_id uuid,
  partner_slot_id uuid, partner_equipment_id uuid,
  reason text,
  status text not null default 'pending_partner' check (status in ('pending_partner','pending_manager','approved','rejected','cancelled')),
  requested_by uuid not null default auth.uid(),
  partner_decided_at timestamptz,
  decided_by uuid, decided_at timestamptz, decision_note text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  check (requester_id <> partner_id),
  foreign key (tenant_id, requester_id) references public.employees(tenant_id, id),
  foreign key (tenant_id, partner_id) references public.employees(tenant_id, id)
);
create index shift_swaps_date_idx on public.shift_swaps(tenant_id, work_date);

alter table public.roster_entries add column leave_request_id uuid references public.leave_requests(id) on delete set null;

-- 工具函式
create or replace function public.my_employee_id(p_tenant uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select id from public.employees where tenant_id = p_tenant and user_id = auth.uid() and status = 'active' limit 1;
$$;
revoke all on function public.my_employee_id(uuid) from public, anon;
grant execute on function public.my_employee_id(uuid) to authenticated;

-- RLS：讀取 = 本人、能排該員工班表的人；寫入一律經函式
alter table public.leave_types enable row level security;
alter table public.leave_requests enable row level security;
alter table public.shift_swaps enable row level security;
create policy "members read" on public.leave_types for select to authenticated using (public.is_tenant_member(tenant_id));
create policy "hr insert" on public.leave_types for insert to authenticated with check (public.has_tenant_role(tenant_id, array['owner','admin','hr']::public.member_role[]));
create policy "hr update" on public.leave_types for update to authenticated using (public.has_tenant_role(tenant_id, array['owner','admin','hr']::public.member_role[])) with check (public.has_tenant_role(tenant_id, array['owner','admin','hr']::public.member_role[]));
create policy "hr delete" on public.leave_types for delete to authenticated using (public.has_tenant_role(tenant_id, array['owner','admin','hr']::public.member_role[]));
create policy "scoped read" on public.leave_requests for select to authenticated using (employee_id = public.my_employee_id(tenant_id) or public.can_roster_employee(tenant_id, employee_id));
create policy "scoped read" on public.shift_swaps for select to authenticated using (
  requester_id = public.my_employee_id(tenant_id) or partner_id = public.my_employee_id(tenant_id)
  or public.can_roster_employee(tenant_id, requester_id) or public.can_roster_employee(tenant_id, partner_id));
do $$
declare t text;
begin
  foreach t in array array['leave_types','leave_requests','shift_swaps'] loop
    execute format('create trigger set_updated_at before update on public.%I for each row execute function public.set_updated_at()', t);
    execute format('create trigger audit_%I after insert or update or delete on public.%I for each row execute function public.audit_trigger()', t, t);
    execute format('create index %I on public.%I(tenant_id)', t || '_tenant_idx', t);
  end loop;
end $$;

-- 請假：本人申請（或能排班的人代申請）
create or replace function public.request_leave(p_tenant uuid, p_employee uuid, p_type uuid, p_start date, p_end date, p_hours numeric, p_reason text)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if p_employee is distinct from public.my_employee_id(p_tenant) and not public.can_roster_employee(p_tenant, p_employee) then
    raise exception 'not allowed';
  end if;
  if not exists (select 1 from public.employees where id = p_employee and tenant_id = p_tenant and status = 'active') then raise exception 'record not found'; end if;
  if not exists (select 1 from public.leave_types where id = p_type and tenant_id = p_tenant and is_active) then raise exception 'unknown leave type'; end if;
  if p_end < p_start then raise exception 'end date is before start date'; end if;
  if p_end - p_start > 120 then raise exception 'leave is too long (over 120 days)'; end if;
  if p_hours is null or p_hours <= 0 then raise exception 'hours must be positive'; end if;
  if exists (select 1 from public.leave_requests where tenant_id = p_tenant and employee_id = p_employee and status in ('pending','approved') and start_date <= p_end and end_date >= p_start) then
    raise exception 'overlaps an existing leave request';
  end if;
  insert into public.leave_requests(tenant_id, employee_id, leave_type_id, start_date, end_date, hours, reason)
  values (p_tenant, p_employee, p_type, p_start, p_end, p_hours, nullif(trim(coalesce(p_reason, '')), '')) returning id into v_id;
  return v_id;
end $$;

-- 核准或退回請假；核准時把這段期間的班表改成「休（請假）」
create or replace function public.decide_leave(p_id uuid, p_approve boolean, p_note text)
returns void language plpgsql security definer set search_path = public as $$
declare r public.leave_requests; d date;
begin
  select * into r from public.leave_requests where id = p_id for update;
  if r.id is null then raise exception 'record not found'; end if;
  if not public.can_roster_employee(r.tenant_id, r.employee_id) then raise exception 'not allowed'; end if;
  if r.employee_id = public.my_employee_id(r.tenant_id) and not public.has_tenant_role(r.tenant_id, array['owner','admin','hr']::public.member_role[]) then
    raise exception 'you cannot decide your own request';
  end if;
  if r.status <> 'pending' then raise exception 'request is no longer pending'; end if;
  update public.leave_requests set status = case when p_approve then 'approved' else 'rejected' end, decided_by = auth.uid(), decided_at = now(), decision_note = nullif(trim(coalesce(p_note, '')), '') where id = p_id;
  if p_approve then
    for d in select generate_series(r.start_date, r.end_date, interval '1 day')::date loop
      insert into public.roster_entries(tenant_id, employee_id, work_date, slot_id, equipment_id, overtime_hours, overtime_source, leave_request_id)
      values (r.tenant_id, r.employee_id, d, null, null, 0, 'manual', r.id)
      on conflict (tenant_id, employee_id, work_date) do update set slot_id = null, equipment_id = null, overtime_hours = 0, overtime_source = 'manual', leave_request_id = r.id;
    end loop;
  end if;
end $$;

-- 取消請假：本人可取消待核准的；能排班的人可取消已核准的（班表上的休會一併清掉，變回未排）
create or replace function public.cancel_leave(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r public.leave_requests; v_own boolean;
begin
  select * into r from public.leave_requests where id = p_id for update;
  if r.id is null then raise exception 'record not found'; end if;
  v_own := r.employee_id = public.my_employee_id(r.tenant_id);
  if not (public.can_roster_employee(r.tenant_id, r.employee_id) or (v_own and r.status = 'pending')) then raise exception 'not allowed'; end if;
  if r.status not in ('pending','approved') then raise exception 'request is already closed'; end if;
  update public.leave_requests set status = 'cancelled', decided_by = auth.uid(), decided_at = now() where id = p_id;
  delete from public.roster_entries where leave_request_id = p_id;
end $$;

-- 換班：申請人（或代申請的主管）選同一天的對象，兩人當天都要有班表紀錄
create or replace function public.request_swap(p_tenant uuid, p_requester uuid, p_partner uuid, p_date date, p_reason text)
returns uuid language plpgsql security definer set search_path = public as $$
declare a public.roster_entries; b public.roster_entries; v_id uuid;
begin
  if p_requester is distinct from public.my_employee_id(p_tenant) and not public.can_roster_employee(p_tenant, p_requester) then raise exception 'not allowed'; end if;
  if p_requester = p_partner then raise exception 'cannot swap with yourself'; end if;
  if p_date < current_date then raise exception 'cannot swap a past date'; end if;
  select * into a from public.roster_entries where tenant_id = p_tenant and employee_id = p_requester and work_date = p_date;
  select * into b from public.roster_entries where tenant_id = p_tenant and employee_id = p_partner and work_date = p_date;
  if a.id is null or b.id is null then raise exception 'both people need a roster entry on that date'; end if;
  if a.leave_request_id is not null or b.leave_request_id is not null then raise exception 'a person on leave cannot swap'; end if;
  if a.slot_id is not distinct from b.slot_id and a.equipment_id is not distinct from b.equipment_id then raise exception 'the two shifts are the same'; end if;
  if exists (select 1 from public.shift_swaps where tenant_id = p_tenant and work_date = p_date and status in ('pending_partner','pending_manager') and (requester_id in (p_requester, p_partner) or partner_id in (p_requester, p_partner))) then
    raise exception 'one of them already has a pending swap that day';
  end if;
  insert into public.shift_swaps(tenant_id, work_date, requester_id, partner_id, requester_slot_id, requester_equipment_id, partner_slot_id, partner_equipment_id, reason)
  values (p_tenant, p_date, p_requester, p_partner, a.slot_id, a.equipment_id, b.slot_id, b.equipment_id, nullif(trim(coalesce(p_reason, '')), '')) returning id into v_id;
  return v_id;
end $$;

-- 對方同意或拒絕
create or replace function public.respond_swap(p_id uuid, p_accept boolean) returns void
language plpgsql security definer set search_path = public as $$
declare r public.shift_swaps;
begin
  select * into r from public.shift_swaps where id = p_id for update;
  if r.id is null then raise exception 'record not found'; end if;
  if r.partner_id is distinct from public.my_employee_id(r.tenant_id) then raise exception 'not allowed'; end if;
  if r.status <> 'pending_partner' then raise exception 'request is no longer waiting for you'; end if;
  update public.shift_swaps set status = case when p_accept then 'pending_manager' else 'rejected' end, partner_decided_at = now() where id = p_id;
end $$;

-- 主管核准或退回；核准時重新確認兩人的班沒變，然後互換（班別、機械、加班一起換）
create or replace function public.decide_swap(p_id uuid, p_approve boolean, p_note text) returns void
language plpgsql security definer set search_path = public as $$
declare r public.shift_swaps; a public.roster_entries; b public.roster_entries; me uuid;
begin
  select * into r from public.shift_swaps where id = p_id for update;
  if r.id is null then raise exception 'record not found'; end if;
  if not (public.can_roster_employee(r.tenant_id, r.requester_id) and public.can_roster_employee(r.tenant_id, r.partner_id)) then raise exception 'not allowed'; end if;
  me := public.my_employee_id(r.tenant_id);
  if me in (r.requester_id, r.partner_id) and not public.has_tenant_role(r.tenant_id, array['owner','admin','hr']::public.member_role[]) then
    raise exception 'you cannot decide a swap you are part of';
  end if;
  if r.status <> 'pending_manager' then raise exception 'request is not waiting for a manager'; end if;
  if p_approve then
    select * into a from public.roster_entries where tenant_id = r.tenant_id and employee_id = r.requester_id and work_date = r.work_date for update;
    select * into b from public.roster_entries where tenant_id = r.tenant_id and employee_id = r.partner_id and work_date = r.work_date for update;
    if a.id is null or b.id is null
       or a.slot_id is distinct from r.requester_slot_id or a.equipment_id is distinct from r.requester_equipment_id
       or b.slot_id is distinct from r.partner_slot_id or b.equipment_id is distinct from r.partner_equipment_id then
      raise exception 'the roster changed after the request; ask them to request again';
    end if;
    update public.roster_entries set slot_id = b.slot_id, equipment_id = b.equipment_id, overtime_hours = b.overtime_hours, overtime_source = b.overtime_source where id = a.id;
    update public.roster_entries set slot_id = a.slot_id, equipment_id = a.equipment_id, overtime_hours = a.overtime_hours, overtime_source = a.overtime_source where id = b.id;
  end if;
  update public.shift_swaps set status = case when p_approve then 'approved' else 'rejected' end, decided_by = auth.uid(), decided_at = now(), decision_note = nullif(trim(coalesce(p_note, '')), '') where id = p_id;
end $$;

-- 取消換班：申請人在核准前可取消；能排班的人也可以
create or replace function public.cancel_swap(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r public.shift_swaps;
begin
  select * into r from public.shift_swaps where id = p_id for update;
  if r.id is null then raise exception 'record not found'; end if;
  if not (r.requester_id = public.my_employee_id(r.tenant_id) or (public.can_roster_employee(r.tenant_id, r.requester_id) and public.can_roster_employee(r.tenant_id, r.partner_id))) then raise exception 'not allowed'; end if;
  if r.status not in ('pending_partner','pending_manager') then raise exception 'request is already closed'; end if;
  update public.shift_swaps set status = 'cancelled' where id = p_id;
end $$;

do $$
declare f text;
begin
  foreach f in array array['request_leave(uuid,uuid,uuid,date,date,numeric,text)','decide_leave(uuid,boolean,text)','cancel_leave(uuid)','request_swap(uuid,uuid,uuid,date,text)','respond_swap(uuid,boolean)','decide_swap(uuid,boolean,text)','cancel_swap(uuid)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
