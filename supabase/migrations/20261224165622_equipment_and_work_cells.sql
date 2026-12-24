-- 機械設備與作業單元（使用者指示納入；原 MVP 範圍不含設備，見 DECISIONS 2026-12-24）
-- work_cells：一組人輪流照顧不同類型的機械（例如數位課噴墨、裁切、貼膜）；單元內的機械不再單獨算人力。
create table public.work_cells (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  code text not null,
  name text not null,
  name_en text,
  department_id uuid,
  people int not null default 1 check (people >= 0),
  note text,
  note_en text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, code),
  unique (tenant_id, id),
  foreign key (tenant_id, department_id) references public.departments(tenant_id, id)
);

create table public.equipment (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  code text not null,
  name text not null,
  name_en text,
  process_id uuid,                -- 類型（製程）
  department_id uuid,             -- 部門／課
  cell_id uuid,                   -- 歸入作業單元時，人力由單元統一設定
  spec text,
  brand text,
  purchase_date date,
  capacity text,
  asset_no text,                  -- 設備編號（財產編號）
  voltage text,
  power_kw numeric(10,2) check (power_kw is null or power_kw >= 0),
  area_m2 numeric(10,2) check (area_m2 is null or area_m2 >= 0),             -- 機械本身占用面積
  operating_area_m2 numeric(10,2) check (operating_area_m2 is null or operating_area_m2 >= 0), -- 操作空間
  building text,                  -- 廠房
  floor text,                     -- 樓層
  status text not null default 'active' check (status in ('active','maintenance','idle','retired')),
  operator_count int not null default 1 check (operator_count >= 0),
  helper_count int not null default 0 check (helper_count >= 0),
  machines_per_operator int not null default 1 check (machines_per_operator >= 1),  -- 一位操作員可同時兼管同類型幾台
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, code),
  unique (tenant_id, id),
  foreign key (tenant_id, process_id) references public.processes(tenant_id, id),
  foreign key (tenant_id, department_id) references public.departments(tenant_id, id),
  foreign key (tenant_id, cell_id) references public.work_cells(tenant_id, id)
);
create unique index equipment_asset_no_key on public.equipment(tenant_id, asset_no) where asset_no is not null;
create index equipment_dept_idx on public.equipment(tenant_id, department_id);
create index equipment_process_idx on public.equipment(tenant_id, process_id);
create index equipment_cell_idx on public.equipment(tenant_id, cell_id);

do $$
declare t text;
begin
  foreach t in array array['work_cells','equipment']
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
