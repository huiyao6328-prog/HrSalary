-- 班表發布後員工才看得到：擁有者／管理員／人資與管該部門的主管永遠看得到；其他成員只看得到已發布週的班表
create or replace function public.can_read_roster_entry(p_tenant uuid, p_employee uuid, p_date date) returns boolean
language sql stable security definer set search_path = public as $$
  select public.can_roster_employee(p_tenant, p_employee)
      or exists (
        select 1
          from public.employee_assignments a
          join public.job_positions p on p.id = a.position_id and p.tenant_id = a.tenant_id
          join public.roster_publications rp on rp.tenant_id = a.tenant_id and rp.department_id = p.department_id and rp.week_start = date_trunc('week', p_date)::date
         where a.tenant_id = p_tenant and a.employee_id = p_employee
           and (a.effective_from is null or a.effective_from <= p_date)
           and (a.effective_to is null or a.effective_to >= p_date));
$$;
revoke all on function public.can_read_roster_entry(uuid, uuid, date) from public, anon;
grant execute on function public.can_read_roster_entry(uuid, uuid, date) to authenticated;
drop policy "members read" on public.roster_entries;
create policy "published or manager read" on public.roster_entries for select to authenticated using (public.can_read_roster_entry(tenant_id, employee_id, work_date));
