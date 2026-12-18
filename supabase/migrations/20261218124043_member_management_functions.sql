-- 成員與角色管理：關掉 tenant_members 的直接寫入，改走有規則檢查的函式。
-- 修補：admin 自行升為 owner、刪除或降級最後一位 owner、admin 新增 owner／admin。

drop policy if exists "owner/admin add members" on public.tenant_members;
drop policy if exists "owner/admin update members" on public.tenant_members;
drop policy if exists "owner/admin remove members" on public.tenant_members;
revoke insert, update, delete on public.tenant_members from authenticated, anon;

-- 列出成員。email 只給 owner／admin，其他角色看到 null（個資最少化）。
create or replace function public.list_tenant_members(p_tenant_id uuid)
returns table(user_id uuid, email text, role public.member_role, created_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
declare v_can_see_email boolean;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  if not public.is_tenant_member(p_tenant_id) then raise exception 'not allowed'; end if;
  v_can_see_email := public.has_tenant_role(p_tenant_id, array['owner','admin']::public.member_role[]);
  return query
    select m.user_id,
           case when v_can_see_email then u.email::text end,
           m.role, m.created_at
    from public.tenant_members m
    left join auth.users u on u.id = m.user_id
    where m.tenant_id = p_tenant_id
    order by m.created_at, m.user_id;
end $$;

-- 用 email 加入已註冊的使用者。
create or replace function public.add_tenant_member(p_tenant_id uuid, p_email text, p_role public.member_role)
returns uuid
language plpgsql security definer set search_path = public as $$
declare v_uid uuid; v_caller_owner boolean;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  if not public.has_tenant_role(p_tenant_id, array['owner','admin']::public.member_role[]) then
    raise exception 'not allowed';
  end if;
  v_caller_owner := public.has_tenant_role(p_tenant_id, array['owner']::public.member_role[]);
  if p_role in ('owner','admin') and not v_caller_owner then
    raise exception 'only owners can manage owners and admins';
  end if;
  select id into v_uid from auth.users where lower(email) = lower(trim(p_email)) limit 1;
  if v_uid is null then raise exception 'user not found'; end if;
  if exists (select 1 from public.tenant_members where tenant_id = p_tenant_id and user_id = v_uid) then
    raise exception 'already a member';
  end if;
  insert into public.tenant_members(tenant_id, user_id, role) values (p_tenant_id, v_uid, p_role);
  return v_uid;
end $$;

-- 改角色。
create or replace function public.set_tenant_member_role(p_tenant_id uuid, p_user_id uuid, p_role public.member_role)
returns void
language plpgsql security definer set search_path = public as $$
declare v_old public.member_role; v_caller_owner boolean;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  if not public.has_tenant_role(p_tenant_id, array['owner','admin']::public.member_role[]) then
    raise exception 'not allowed';
  end if;
  v_caller_owner := public.has_tenant_role(p_tenant_id, array['owner']::public.member_role[]);
  -- 鎖住這家公司的 owner 列，避免兩個人同時把最後兩位 owner 都降級
  perform 1 from public.tenant_members where tenant_id = p_tenant_id and role = 'owner' for update;
  select role into v_old from public.tenant_members where tenant_id = p_tenant_id and user_id = p_user_id;
  if v_old is null then raise exception 'record not found'; end if;
  if v_old = p_role then return; end if;
  if (v_old in ('owner','admin') or p_role in ('owner','admin')) and not v_caller_owner then
    raise exception 'only owners can manage owners and admins';
  end if;
  if v_old = 'owner' and p_role <> 'owner'
     and (select count(*) from public.tenant_members where tenant_id = p_tenant_id and role = 'owner') <= 1 then
    raise exception 'cannot remove the last owner';
  end if;
  update public.tenant_members set role = p_role where tenant_id = p_tenant_id and user_id = p_user_id;
end $$;

-- 移除成員；任何成員都可以移除自己（離開公司）。
create or replace function public.remove_tenant_member(p_tenant_id uuid, p_user_id uuid)
returns void
language plpgsql security definer set search_path = public as $$
declare v_old public.member_role; v_caller_owner boolean;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  if not public.is_tenant_member(p_tenant_id) then raise exception 'not allowed'; end if;
  perform 1 from public.tenant_members where tenant_id = p_tenant_id and role = 'owner' for update;
  select role into v_old from public.tenant_members where tenant_id = p_tenant_id and user_id = p_user_id;
  if v_old is null then raise exception 'record not found'; end if;
  if p_user_id <> auth.uid() then
    if not public.has_tenant_role(p_tenant_id, array['owner','admin']::public.member_role[]) then
      raise exception 'not allowed';
    end if;
    v_caller_owner := public.has_tenant_role(p_tenant_id, array['owner']::public.member_role[]);
    if v_old in ('owner','admin') and not v_caller_owner then
      raise exception 'only owners can manage owners and admins';
    end if;
  end if;
  if v_old = 'owner'
     and (select count(*) from public.tenant_members where tenant_id = p_tenant_id and role = 'owner') <= 1 then
    raise exception 'cannot remove the last owner';
  end if;
  delete from public.tenant_members where tenant_id = p_tenant_id and user_id = p_user_id;
end $$;

revoke all on function public.list_tenant_members(uuid) from public, anon;
revoke all on function public.add_tenant_member(uuid, text, public.member_role) from public, anon;
revoke all on function public.set_tenant_member_role(uuid, uuid, public.member_role) from public, anon;
revoke all on function public.remove_tenant_member(uuid, uuid) from public, anon;
grant execute on function public.list_tenant_members(uuid) to authenticated;
grant execute on function public.add_tenant_member(uuid, text, public.member_role) to authenticated;
grant execute on function public.set_tenant_member_role(uuid, uuid, public.member_role) to authenticated;
grant execute on function public.remove_tenant_member(uuid, uuid) to authenticated;
