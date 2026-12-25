-- 發布鎖定（資料庫強制）：已發布的週，從 API（角色 authenticated）直接新增、修改、刪除班表與開機例外都會被擋。
-- 請假核准／取消、換班核准等資料庫函式以函式擁有者身分執行（current_user 不是 authenticated），不受限，所以發布後仍可請假、換班。
-- 管理員要改班表，先取消發布。直接用 SQL 編輯器（postgres）操作也不受限。
create or replace function public.tg_roster_publish_lock() returns trigger
language plpgsql set search_path = public as $$
declare r public.roster_entries; v_locked boolean;
begin
  if current_user <> 'authenticated' then return coalesce(new, old); end if;
  for r in select * from (select old.* where tg_op in ('UPDATE','DELETE') union all select new.* where tg_op in ('INSERT','UPDATE')) x loop
    select exists (
      select 1
        from public.employee_assignments a
        join public.job_positions p on p.id = a.position_id and p.tenant_id = a.tenant_id
        join public.roster_publications rp on rp.tenant_id = a.tenant_id and rp.department_id = p.department_id and rp.week_start = date_trunc('week', r.work_date)::date
       where a.tenant_id = r.tenant_id and a.employee_id = r.employee_id
         and (a.effective_from is null or a.effective_from <= r.work_date)
         and (a.effective_to is null or a.effective_to >= r.work_date)) into v_locked;
    if v_locked then raise exception 'roster is published for that week; unpublish it first'; end if;
  end loop;
  return coalesce(new, old);
end $$;
create trigger roster_publish_lock before insert or update or delete on public.roster_entries for each row execute function public.tg_roster_publish_lock();

create or replace function public.tg_run_override_publish_lock() returns trigger
language plpgsql set search_path = public as $$
declare v_dept uuid; v_date date; v_t uuid; v_locked boolean; i int;
begin
  if current_user <> 'authenticated' then return coalesce(new, old); end if;
  for i in 1..2 loop
    if i = 1 and tg_op = 'INSERT' then continue; end if;
    if i = 2 and tg_op = 'DELETE' then continue; end if;
    v_date := case i when 1 then old.run_date else new.run_date end;
    v_t := case i when 1 then old.tenant_id else new.tenant_id end;
    select department_id into v_dept from public.equipment where id = case i when 1 then old.equipment_id else new.equipment_id end;
    select exists (select 1 from public.roster_publications rp where rp.tenant_id = v_t and rp.department_id = v_dept and rp.week_start = date_trunc('week', v_date)::date) into v_locked;
    if v_locked then raise exception 'roster is published for that week; unpublish it first'; end if;
  end loop;
  return coalesce(new, old);
end $$;
create trigger run_override_publish_lock before insert or update or delete on public.equipment_run_overrides for each row execute function public.tg_run_override_publish_lock();
