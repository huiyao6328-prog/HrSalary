-- 廠房、樓層、產能單位改成後台主檔（下拉選單），機械設備改用它們。
create table public.buildings (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  code text not null,
  name text not null,
  name_en text,
  sort_order int not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, code),
  unique (tenant_id, id)
);
create table public.building_floors (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  building_id uuid not null,
  code text not null,
  name text not null,
  name_en text,
  sort_order int not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (building_id, code),
  unique (tenant_id, id),
  foreign key (tenant_id, building_id) references public.buildings(tenant_id, id)
);
create table public.capacity_units (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  code text not null,            -- 下拉選單顯示的文字，例如 sheet/hr
  name text,                     -- 中文說明
  name_en text,
  sort_order int not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, code),
  unique (tenant_id, id)
);

do $$
declare t text;
begin
  foreach t in array array['buildings','building_floors','capacity_units']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy "members read" on public.%I for select to authenticated using (public.is_tenant_member(tenant_id))', t);
    execute format('create policy "editors insert" on public.%I for insert to authenticated with check (public.has_tenant_role(tenant_id, array[''owner'',''admin'',''hr'']::public.member_role[]))', t);
    execute format('create policy "editors update" on public.%I for update to authenticated using (public.has_tenant_role(tenant_id, array[''owner'',''admin'',''hr'']::public.member_role[])) with check (public.has_tenant_role(tenant_id, array[''owner'',''admin'',''hr'']::public.member_role[]))', t);
    execute format('create policy "editors delete" on public.%I for delete to authenticated using (public.has_tenant_role(tenant_id, array[''owner'',''admin'',''hr'']::public.member_role[]))', t);
    execute format('create trigger set_updated_at before update on public.%I for each row execute function public.set_updated_at()', t);
    execute format('create trigger audit_%I after insert or update or delete on public.%I for each row execute function public.audit_trigger()', t, t);
    execute format('create index %I on public.%I(tenant_id)', t || '_tenant_idx', t);
  end loop;
end $$;
create index building_floors_building_idx on public.building_floors(building_id);

-- 預設產能單位：sheet/hr、pcs/min、m/min（其他例如 pcs/hr 到後台自行新增）
create or replace function public.seed_capacity_units(p_tenant uuid) returns void
language sql security definer set search_path = public as $$
  insert into public.capacity_units(tenant_id, code, name, name_en, sort_order) values
    (p_tenant, 'sheet/hr', '張／小時', 'sheets per hour', 1),
    (p_tenant, 'pcs/min', '件／分', 'pieces per minute', 2),
    (p_tenant, 'm/min', '公尺／分', 'metres per minute', 3)
  on conflict (tenant_id, code) do nothing;
$$;
revoke all on function public.seed_capacity_units(uuid) from public, anon, authenticated;

create or replace function public.tg_seed_capacity_units() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform public.seed_capacity_units(new.id);
  return new;
end $$;
create trigger seed_capacity_units after insert on public.tenants for each row execute function public.tg_seed_capacity_units();
select public.seed_capacity_units(id) from public.tenants;

-- 機械設備改用主檔
alter table public.equipment
  add column building_id uuid,
  add column floor_id uuid,
  add column capacity_qty numeric(14,2) check (capacity_qty is null or capacity_qty >= 0),
  add column capacity_unit_id uuid,
  add foreign key (tenant_id, building_id) references public.buildings(tenant_id, id),
  add foreign key (tenant_id, floor_id) references public.building_floors(tenant_id, id),
  add foreign key (tenant_id, capacity_unit_id) references public.capacity_units(tenant_id, id);
create index equipment_building_idx on public.equipment(tenant_id, building_id);

-- 把原本的文字搬進主檔
insert into public.buildings(tenant_id, code, name, sort_order)
select tenant_id, building, building, row_number() over (partition by tenant_id order by building)
  from (select distinct tenant_id, building from public.equipment where nullif(trim(building), '') is not null) x;
insert into public.building_floors(tenant_id, building_id, code, name, sort_order)
select x.tenant_id, b.id, x.floor, x.floor, row_number() over (partition by x.building_id_key order by x.floor)
  from (select distinct e.tenant_id, e.building, e.floor, e.tenant_id::text || e.building as building_id_key
          from public.equipment e where nullif(trim(e.building), '') is not null and nullif(trim(e.floor), '') is not null) x
  join public.buildings b on b.tenant_id = x.tenant_id and b.code = x.building;
update public.equipment e set building_id = b.id
  from public.buildings b where b.tenant_id = e.tenant_id and b.code = e.building;
update public.equipment e set floor_id = f.id
  from public.building_floors f join public.buildings b on b.id = f.building_id
 where f.tenant_id = e.tenant_id and b.code = e.building and f.code = e.floor and e.building_id = b.id;

-- 產能：「數字 單位」拆開；單位對不到預設的就在該公司新增一個
create temp table _cap as
select id, tenant_id,
       nullif(replace((regexp_match(capacity, '^\s*([0-9][0-9,\.]*)\s*(.*)$'))[1], ',', ''), '')::numeric as qty,
       trim((regexp_match(capacity, '^\s*([0-9][0-9,\.]*)\s*(.*)$'))[2]) as unit_text
  from public.equipment where nullif(trim(capacity), '') is not null;
create temp table _unit_map(unit_text text, code text);
insert into _unit_map values ('張／小時','sheet/hr'), ('件／分','pcs/min'), ('公尺／分','m/min'), ('盒／小時','box/hr'), ('張／分','sheet/min'), ('刀／分','cut/min');
insert into public.capacity_units(tenant_id, code, name, sort_order)
select distinct c.tenant_id, coalesce(m.code, c.unit_text), c.unit_text, 10
  from _cap c left join _unit_map m on m.unit_text = c.unit_text
 where nullif(c.unit_text, '') is not null
on conflict (tenant_id, code) do nothing;
update public.equipment e set capacity_qty = c.qty,
       capacity_unit_id = (select u.id from public.capacity_units u
                             left join _unit_map m on m.unit_text = c.unit_text
                            where u.tenant_id = c.tenant_id and u.code = coalesce(m.code, c.unit_text))
  from _cap c where c.id = e.id;

alter table public.equipment drop column building, drop column floor, drop column capacity;
