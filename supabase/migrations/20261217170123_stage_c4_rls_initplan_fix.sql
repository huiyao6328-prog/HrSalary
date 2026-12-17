drop policy "approvers write approvals" on public.approval_records;
create policy "approvers write approvals" on public.approval_records
  for insert to authenticated
  with check (actor = (select auth.uid())
    and public.has_tenant_role(tenant_id, array['owner','admin','hr','approver']::public.member_role[]));
