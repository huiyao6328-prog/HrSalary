-- 成員被移除時，解除他和員工的對應
create or replace function public.tg_unlink_employee_on_member_removal() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update public.employees set user_id = null where tenant_id = old.tenant_id and user_id = old.user_id;
  return old;
end $$;
create trigger unlink_employee_on_member_removal after delete on public.tenant_members
  for each row execute function public.tg_unlink_employee_on_member_removal();
