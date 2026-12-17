create or replace function public.governance_check(p_tenant uuid, p_on date default current_date)
returns table(severity text, rule_code text, message text, entity_table text, entity_id uuid)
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
-- 1. position without a grade
select 'warning', 'POSITION_NO_GRADE', '職位「' || name || '」尚未指定職級', 'job_positions', id
  from public.job_positions where tenant_id = p_tenant and is_active and job_grade_id is null
union all
-- 2. position's grade is not an active (approved) version
select 'warning', 'POSITION_GRADE_NOT_ACTIVE', '職位「' || p.name || '」的職級 ' || g.code || ' 尚未核准啟用', 'job_positions', p.id
  from public.job_positions p join public.job_grades g on g.id = p.job_grade_id
 where p.tenant_id = p_tenant and p.is_active and g.status <> 'active'
union all
-- 3. subordinate graded above its manager
select 'warning', 'GRADE_MISMATCH', '職位「' || p.name || '」職級（' || g.code || '）高於其匯報對象「' || b.name || '」（' || gb.code || '）', 'job_positions', p.id
  from public.job_positions p
  join public.job_grades g on g.id = p.job_grade_id
  join public.job_positions b on b.id = p.reports_to_position_id
  join public.job_grades gb on gb.id = b.job_grade_id
 where p.tenant_id = p_tenant and g.level_order > gb.level_order
union all
-- 4. reporting cycle
select distinct 'error', 'REPORTING_CYCLE', '職位「' || p.name || '」的匯報關係形成循環', 'job_positions', p.id
  from chain c join public.job_positions p on p.id = c.start_id where c.nxt = c.start_id
union all
-- 5. responsibility without an Accountable position
select 'error', 'RESP_NO_ACCOUNTABLE', '職責「' || r.name || '」沒有指定 Accountable（最終負責）職位', 'responsibilities', r.id
  from public.responsibilities r
 where r.tenant_id = p_tenant and r.is_active
   and not exists (select 1 from public.position_responsibilities x where x.responsibility_id = r.id and x.raci = 'A')
union all
-- 6. responsibility without a Responsible position
select 'warning', 'RESP_NO_RESPONSIBLE', '職責「' || r.name || '」沒有指定 Responsible（執行）職位', 'responsibilities', r.id
  from public.responsibilities r
 where r.tenant_id = p_tenant and r.is_active
   and not exists (select 1 from public.position_responsibilities x where x.responsibility_id = r.id and x.raci = 'R')
union all
-- 7. KPI weights of a position do not add to 100
select 'error', 'KPI_WEIGHT_SUM', '職位「' || p.name || '」的 KPI 權重合計為 ' || s.total || '，應為 100', 'job_positions', p.id
  from (select position_id, sum(weight) as total from public.position_kpis
         where tenant_id = p_tenant and effective_from <= p_on and (effective_to is null or effective_to >= p_on)
         group by position_id having sum(weight) <> 100) s
  join public.job_positions p on p.id = s.position_id
union all
-- 8. process without an in-charge person
select 'warning', 'PROCESS_NO_INCHARGE', '製程「' || pr.name || '」目前沒有負責人（In-Charge）', 'processes', pr.id
  from public.processes pr
 where pr.tenant_id = p_tenant and pr.is_active
   and not exists (select 1 from public.process_assignments a
                    where a.process_id = pr.id and a.role = 'in_charge'
                      and a.effective_from <= p_on and (a.effective_to is null or a.effective_to >= p_on))
union all
-- 9. more people assigned than the position's headcount
select 'warning', 'OVER_HEADCOUNT', '職位「' || p.name || '」現有 ' || x.n || ' 人，超過編制 ' || p.headcount, 'job_positions', p.id
  from (select position_id, count(*) n from cur_assign group by position_id) x
  join public.job_positions p on p.id = x.position_id
 where x.n > p.headcount
union all
-- 10. active employee with no current assignment
select 'info', 'EMPLOYEE_NO_ASSIGNMENT', '員工「' || e.full_name || '」目前沒有任職職位', 'employees', e.id
  from public.employees e
 where e.tenant_id = p_tenant and e.status = 'active'
   and not exists (select 1 from cur_assign a where a.employee_id = e.id)
union all
-- 11. employee below required competency level of the current position
select 'info', 'COMPETENCY_GAP',
       '員工「' || e.full_name || '」在「' || c.name || '」要求 L' || pc.required_level || '，目前 '
         || coalesce('L' || ec.level, '尚無評核'), 'employees', e.id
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
-- 12. department without active positions
select 'info', 'DEPARTMENT_NO_POSITION', '部門「' || d.name || '」沒有任何啟用的職位', 'departments', d.id
  from public.departments d
 where d.tenant_id = p_tenant and d.is_active
   and not exists (select 1 from public.job_positions p where p.department_id = d.id and p.is_active)
union all
-- 13. evaluation weights
select case when w.k is null or w.c is null or w.d is null then 'info' else 'error' end,
       'POLICY_WEIGHT_SUM',
       case when w.k is null or w.c is null or w.d is null
            then '績效權重（KPI／能力／紀律）尚未全部核准啟用'
            else '績效權重合計為 ' || ((w.k)::text::numeric + (w.c)::text::numeric + (w.d)::text::numeric) || '，應為 100' end,
       'policy_variables', null::uuid
  from w
 where w.k is null or w.c is null or w.d is null
    or (w.k)::text::numeric + (w.c)::text::numeric + (w.d)::text::numeric <> 100;
$$;
revoke all on function public.governance_check(uuid, date) from public, anon;
grant execute on function public.governance_check(uuid, date) to authenticated;
