-- new configurable variable: minimum grade for a process In-Charge
create or replace function public.policy_variable_defaults()
returns table(key text, value_type text, value jsonb, description text, description_en text)
language sql immutable set search_path = public as $$
  select * from (values
    ('organization_model','string','"PROCESS_BASED"'::jsonb,'以製程為核心的生產管理架構','Process-based production management structure'),
    ('process_supervisor_required','boolean','true'::jsonb,'主要製程是否必須配置專屬主管','Whether each main process must have a dedicated supervisor'),
    ('in_charge_min_grade','string','"JG6"'::jsonb,'製程負責人（In-Charge）的最低職級','Minimum job grade for a process In-Charge'),
    ('job_grade_min','string','"JG1"'::jsonb,'最低職級','Lowest job grade'),
    ('job_grade_max','string','"JG10"'::jsonb,'最高職級','Highest job grade'),
    ('competency_level_count','number','4'::jsonb,'能力等級數（L1–L4）','Number of competency levels (L1–L4)'),
    ('weight_kpi','number','70'::jsonb,'績效評估：KPI 權重（%）','Performance review: KPI weight (%)'),
    ('weight_competency','number','20'::jsonb,'績效評估：能力權重（%）','Performance review: competency weight (%)'),
    ('weight_discipline','number','10'::jsonb,'績效評估：紀律權重（%）','Performance review: discipline weight (%)'),
    ('review_frequency','string','"MONTHLY"'::jsonb,'績效評估頻率','Performance review frequency'),
    ('performance_bonus_frequency','string','"QUARTERLY"'::jsonb,'績效獎金結算頻率','Performance bonus settlement frequency'),
    ('salary_min_factor','number','0.85'::jsonb,'薪資級距下限係數（初步假設）','Salary band minimum factor (preliminary assumption)'),
    ('salary_mid_factor','number','1.00'::jsonb,'薪資級距中位係數（初步假設）','Salary band midpoint factor (preliminary assumption)'),
    ('salary_max_factor','number','1.15'::jsonb,'薪資級距上限係數（初步假設）','Salary band maximum factor (preliminary assumption)'),
    ('approval_require_different_user','boolean','false'::jsonb,'核准者是否必須不同於建立者','Whether the approver must be a different person from the creator')
  ) d(key, value_type, value, description, description_en);
$$;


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
),
min_grade as (
  select (public.get_policy_value(p_tenant, 'in_charge_min_grade', p_on) #>> '{}') as code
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
-- In-Charge holds a position graded below the configured minimum (policy variable in_charge_min_grade)
select 'warning', 'INCHARGE_GRADE_LOW',
       '製程「' || pr.name || '」的負責人「' || e.full_name || '」職級（' || g.code || '）低於負責人最低職級（' || mg.code || '）',
       'In-Charge "' || e.full_name || '" of process "' || coalesce(pr.name_en, pr.name) || '" is graded ' || g.code || ', below the minimum In-Charge grade (' || mg.code || ')',
       'process_assignments', a.id
  from public.process_assignments a
  join public.processes pr on pr.id = a.process_id
  join public.employees e on e.id = a.employee_id
  join cur_assign ca on ca.employee_id = a.employee_id
  join public.job_positions pos on pos.id = ca.position_id
  join public.job_grades g on g.id = public.resolve_job_grade(pos.job_grade_id, p_on)
  cross join min_grade mg
 where a.tenant_id = p_tenant and a.role = 'in_charge'
   and a.effective_from <= p_on and (a.effective_to is null or a.effective_to >= p_on)
   and mg.code is not null
   and g.level_order < (select max(level_order) from public.job_grades where tenant_id = p_tenant and code = mg.code)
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
