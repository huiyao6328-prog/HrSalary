-- ===== 1. position grade: resolve the version in force on a date (positions keep pointing at any version of the grade) =====
create or replace function public.resolve_job_grade(p_grade_id uuid, p_on date default current_date)
returns uuid language sql stable set search_path = public as $$
  select g.id
    from public.job_grades g
    join public.job_grades g0 on g0.id = p_grade_id and g.tenant_id = g0.tenant_id and g.code = g0.code
   where g.activated_at is not null and g.status in ('active','archived')
     and g.effective_from <= p_on and (g.effective_to is null or p_on <= g.effective_to)
   order by g.effective_from desc, g.version desc
   limit 1;
$$;
revoke all on function public.resolve_job_grade(uuid, date) from public, anon;
grant execute on function public.resolve_job_grade(uuid, date) to authenticated;

create or replace view public.job_positions_with_grade with (security_invoker = true) as
select p.*,
       rg.id        as current_grade_id,
       rg.code      as current_grade_code,
       rg.name      as current_grade_name,
       rg.name_en   as current_grade_name_en,
       rg.version   as current_grade_version
  from public.job_positions p
  left join public.job_grades rg on rg.id = public.resolve_job_grade(p.job_grade_id, current_date);
grant select on public.job_positions_with_grade to authenticated;
revoke all on public.job_positions_with_grade from anon;

-- ===== 2. transfer an employee in one step =====
create or replace function public.transfer_employee(p_employee_id uuid, p_position_id uuid, p_effective_from date, p_reason text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_tid uuid; v_status text; v_active boolean; v_new uuid;
begin
  select tenant_id, status into v_tid, v_status from public.employees where id = p_employee_id;
  if v_tid is null then raise exception 'record not found'; end if;
  if not public.has_tenant_role(v_tid, array['owner','admin','hr']::public.member_role[]) then
    raise exception 'not allowed';
  end if;
  if v_status <> 'active' then raise exception 'employee is not active'; end if;
  select is_active into v_active from public.job_positions where id = p_position_id and tenant_id = v_tid;
  if v_active is null then raise exception 'record not found'; end if;
  if not v_active then raise exception 'position is not active'; end if;
  if exists (select 1 from public.employee_assignments
              where employee_id = p_employee_id and is_primary and effective_from >= p_effective_from) then
    raise exception 'an assignment already starts on or after the transfer date';
  end if;

  update public.employee_assignments
     set effective_to = p_effective_from - 1
   where employee_id = p_employee_id and is_primary
     and (effective_to is null or effective_to >= p_effective_from);

  insert into public.employee_assignments(tenant_id, employee_id, position_id, is_primary, effective_from, change_reason)
  values (v_tid, p_employee_id, p_position_id, true, p_effective_from, p_reason)
  returning id into v_new;
  return v_new;
end $$;
revoke all on function public.transfer_employee(uuid, uuid, date, text) from public, anon;
grant execute on function public.transfer_employee(uuid, uuid, date, text) to authenticated;

-- ===== 3. an employee set to inactive: open assignments end automatically (today) =====
create or replace function public.end_assignments_on_inactive()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update public.employee_assignments
     set effective_to = greatest(effective_from, current_date),
         change_reason = coalesce(change_reason, '員工離職，自動結束 / Employee inactive, ended automatically')
   where employee_id = new.id and (effective_to is null or effective_to > current_date);
  update public.process_assignments
     set effective_to = greatest(effective_from, current_date),
         change_reason = coalesce(change_reason, '員工離職，自動結束 / Employee inactive, ended automatically')
   where employee_id = new.id and (effective_to is null or effective_to > current_date);
  return new;
end $$;
revoke all on function public.end_assignments_on_inactive() from public, anon, authenticated;
create trigger employees_end_assignments after update of status on public.employees
  for each row when (old.status = 'active' and new.status = 'inactive')
  execute function public.end_assignments_on_inactive();

-- ===== 4. reporting cycles are rejected by the database =====
create or replace function public.check_no_reporting_cycle()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.reports_to_position_id is null then return new; end if;
  if exists (
    with recursive up as (
      select id, reports_to_position_id from public.job_positions where id = new.reports_to_position_id
      union
      select p.id, p.reports_to_position_id from public.job_positions p join up on p.id = up.reports_to_position_id
    )
    select 1 from up where id = new.id
  ) then
    raise exception 'reporting cycle detected';
  end if;
  return new;
end $$;
revoke all on function public.check_no_reporting_cycle() from public, anon, authenticated;
create trigger job_positions_no_cycle before insert or update of reports_to_position_id on public.job_positions
  for each row execute function public.check_no_reporting_cycle();

-- ===== 5. governance_check: bilingual messages, grade resolved by date =====
drop function public.governance_check(uuid, date);
create or replace function public.governance_check(p_tenant uuid, p_on date default current_date)
returns table(severity text, rule_code text, message text, message_en text, entity_table text, entity_id uuid)
language sql stable set search_path = public as $$
with recursive chain as (
  select id as start_id, reports_to_position_id as nxt, array[id] as path
    from public.job_positions where tenant_id = p_tenant and reports_to_position_id is not null
  union all
  select c.start_id, p.reports_to_position_id, c.path || p.id
    from chain c join public.job_positions p on p.id = c.nxt
   where p.id <> all(c.path) and p.reports_to_position_id is not null
),
cur_assign as (
  select employee_id, position_id from public.employee_assignments
   where tenant_id = p_tenant and is_primary and effective_from <= p_on
     and (effective_to is null or effective_to >= p_on)
),
w as (
  select public.get_policy_value(p_tenant, 'weight_kpi', p_on)        as k,
         public.get_policy_value(p_tenant, 'weight_competency', p_on) as c,
         public.get_policy_value(p_tenant, 'weight_discipline', p_on) as d
)
select 'warning', 'POSITION_NO_GRADE',
       '職位「' || name || '」尚未指定職級',
       'Position "' || coalesce(name_en, name) || '" has no job grade assigned',
       'job_positions', id
  from public.job_positions where tenant_id = p_tenant and is_active and job_grade_id is null
union all
select 'warning', 'POSITION_GRADE_NOT_ACTIVE',
       '職位「' || p.name || '」的職級 ' || g.code || ' 在 ' || p_on || ' 沒有已核准啟用的版本',
       'Position "' || coalesce(p.name_en, p.name) || '": job grade ' || g.code || ' has no approved active version on ' || p_on,
       'job_positions', p.id
  from public.job_positions p join public.job_grades g on g.id = p.job_grade_id
 where p.tenant_id = p_tenant and p.is_active and public.resolve_job_grade(g.id, p_on) is null
union all
select 'warning', 'GRADE_MISMATCH',
       '職位「' || p.name || '」職級（' || g.code || '）高於其匯報對象「' || b.name || '」（' || gb.code || '）',
       'Position "' || coalesce(p.name_en, p.name) || '" (' || g.code || ') is graded above its manager "' || coalesce(b.name_en, b.name) || '" (' || gb.code || ')',
       'job_positions', p.id
  from public.job_positions p
  join public.job_grades g on g.id = p.job_grade_id
  join public.job_positions b on b.id = p.reports_to_position_id
  join public.job_grades gb on gb.id = b.job_grade_id
 where p.tenant_id = p_tenant and g.level_order > gb.level_order
union all
select distinct 'error', 'REPORTING_CYCLE',
       '職位「' || p.name || '」的匯報關係形成循環',
       'The reporting line of position "' || coalesce(p.name_en, p.name) || '" forms a cycle',
       'job_positions', p.id
  from chain c join public.job_positions p on p.id = c.start_id where c.nxt = c.start_id
union all
select 'error', 'RESP_NO_ACCOUNTABLE',
       '職責「' || r.name || '」沒有指定 Accountable（最終負責）職位',
       'Responsibility "' || coalesce(r.name_en, r.name) || '" has no Accountable position',
       'responsibilities', r.id
  from public.responsibilities r
 where r.tenant_id = p_tenant and r.is_active
   and not exists (select 1 from public.position_responsibilities x where x.responsibility_id = r.id and x.raci = 'A')
union all
select 'warning', 'RESP_NO_RESPONSIBLE',
       '職責「' || r.name || '」沒有指定 Responsible（執行）職位',
       'Responsibility "' || coalesce(r.name_en, r.name) || '" has no Responsible position',
       'responsibilities', r.id
  from public.responsibilities r
 where r.tenant_id = p_tenant and r.is_active
   and not exists (select 1 from public.position_responsibilities x where x.responsibility_id = r.id and x.raci = 'R')
union all
select 'error', 'KPI_WEIGHT_SUM',
       '職位「' || p.name || '」的 KPI 權重合計為 ' || s.total || '，應為 100',
       'KPI weights of position "' || coalesce(p.name_en, p.name) || '" add up to ' || s.total || ', expected 100',
       'job_positions', p.id
  from (select position_id, sum(weight) as total from public.position_kpis
         where tenant_id = p_tenant and effective_from <= p_on and (effective_to is null or effective_to >= p_on)
         group by position_id having sum(weight) <> 100) s
  join public.job_positions p on p.id = s.position_id
union all
select 'warning', 'PROCESS_NO_INCHARGE',
       '製程「' || pr.name || '」目前沒有負責人（In-Charge）',
       'Process "' || coalesce(pr.name_en, pr.name) || '" currently has no In-Charge',
       'processes', pr.id
  from public.processes pr
 where pr.tenant_id = p_tenant and pr.is_active
   and not exists (select 1 from public.process_assignments a
                    where a.process_id = pr.id and a.role = 'in_charge'
                      and a.effective_from <= p_on and (a.effective_to is null or a.effective_to >= p_on))
union all
select 'warning', 'OVER_HEADCOUNT',
       '職位「' || p.name || '」現有 ' || x.n || ' 人，超過編制 ' || p.headcount,
       'Position "' || coalesce(p.name_en, p.name) || '" has ' || x.n || ' people, above its headcount of ' || p.headcount,
       'job_positions', p.id
  from (select position_id, count(*) n from cur_assign group by position_id) x
  join public.job_positions p on p.id = x.position_id
 where x.n > p.headcount
union all
select 'info', 'EMPLOYEE_NO_ASSIGNMENT',
       '員工「' || e.full_name || '」目前沒有任職職位',
       'Employee "' || e.full_name || '" has no current position assignment',
       'employees', e.id
  from public.employees e
 where e.tenant_id = p_tenant and e.status = 'active'
   and not exists (select 1 from cur_assign a where a.employee_id = e.id)
union all
select 'info', 'COMPETENCY_GAP',
       '員工「' || e.full_name || '」在「' || c.name || '」要求 L' || pc.required_level || '，目前 '
         || coalesce('L' || ec.level, '尚無評核'),
       'Employee "' || e.full_name || '" needs L' || pc.required_level || ' in "' || coalesce(c.name_en, c.name)
         || '", currently ' || coalesce('L' || ec.level, 'not assessed'),
       'employees', e.id
  from cur_assign a
  join public.position_competencies pc on pc.position_id = a.position_id
  join public.competencies c on c.id = pc.competency_id
  join public.employees e on e.id = a.employee_id
  left join lateral (select level from public.employee_competencies x
                      where x.employee_id = a.employee_id and x.competency_id = pc.competency_id
                        and x.assessed_on <= p_on and (x.valid_until is null or x.valid_until >= p_on)
                      order by x.assessed_on desc limit 1) ec on true
 where coalesce(ec.level, 0) < pc.required_level
union all
select 'info', 'DEPARTMENT_NO_POSITION',
       '部門「' || d.name || '」沒有任何啟用的職位',
       'Department "' || coalesce(d.name_en, d.name) || '" has no active positions',
       'departments', d.id
  from public.departments d
 where d.tenant_id = p_tenant and d.is_active
   and not exists (select 1 from public.job_positions p where p.department_id = d.id and p.is_active)
union all
select case when w.k is null or w.c is null or w.d is null then 'info' else 'error' end,
       'POLICY_WEIGHT_SUM',
       case when w.k is null or w.c is null or w.d is null
            then '績效權重（KPI／能力／紀律）尚未全部核准啟用'
            else '績效權重合計為 ' || ((w.k)::text::numeric + (w.c)::text::numeric + (w.d)::text::numeric) || '，應為 100' end,
       case when w.k is null or w.c is null or w.d is null
            then 'Performance review weights (KPI / competency / discipline) are not all approved and active yet'
            else 'Performance review weights add up to ' || ((w.k)::text::numeric + (w.c)::text::numeric + (w.d)::text::numeric) || ', expected 100' end,
       'policy_variables', null::uuid
  from w
 where w.k is null or w.c is null or w.d is null
    or (w.k)::text::numeric + (w.c)::text::numeric + (w.d)::text::numeric <> 100;
$$;
revoke all on function public.governance_check(uuid, date) from public, anon;
grant execute on function public.governance_check(uuid, date) to authenticated;
