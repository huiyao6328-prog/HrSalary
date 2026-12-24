-- 規則：排序數字（數字越小越前面）手動填入後，若已有同樣的數字，原本的（含更後面的）自動加 1 往後排。
create or replace function public.shift_department_sort_order()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if pg_trigger_depth() > 1 then return new; end if;   -- 避免連鎖觸發
  if tg_op = 'UPDATE' and new.sort_order is not distinct from old.sort_order then return new; end if;
  if exists (select 1 from public.departments
              where tenant_id = new.tenant_id and sort_order = new.sort_order and id <> new.id) then
    update public.departments set sort_order = sort_order + 1
     where tenant_id = new.tenant_id and sort_order >= new.sort_order and id <> new.id;
  end if;
  return new;
end $$;
revoke all on function public.shift_department_sort_order() from public, anon, authenticated;

drop trigger if exists trg_departments_shift_sort on public.departments;
create trigger trg_departments_shift_sort
  before insert or update of sort_order on public.departments
  for each row execute function public.shift_department_sort_order();
