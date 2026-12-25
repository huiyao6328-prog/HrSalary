-- 組織卡片圖的「檢查表單」改連到表格模組：職位 ↔ 表格編號 ↔ 填寫時機。
create table public.position_forms (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  position_id uuid not null,
  form_code text not null,
  timing text not null default 'any' check (timing in ('am','pm','any')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (position_id, form_code),
  foreign key (tenant_id, position_id) references public.job_positions(tenant_id, id) on delete cascade
);
create index position_forms_tenant_idx on public.position_forms(tenant_id);
alter table public.position_forms enable row level security;
create policy "members read" on public.position_forms for select to authenticated using (public.is_tenant_member(tenant_id));
create policy "editors insert" on public.position_forms for insert to authenticated
  with check (public.has_tenant_role(tenant_id, array['owner','admin','hr']::public.member_role[]));
create policy "editors update" on public.position_forms for update to authenticated
  using (public.has_tenant_role(tenant_id, array['owner','admin','hr']::public.member_role[]))
  with check (public.has_tenant_role(tenant_id, array['owner','admin','hr']::public.member_role[]));
create policy "editors delete" on public.position_forms for delete to authenticated
  using (public.has_tenant_role(tenant_id, array['owner','admin','hr']::public.member_role[]));
create trigger set_updated_at before update on public.position_forms for each row execute function public.set_updated_at();
create trigger audit_position_forms after insert or update or delete on public.position_forms for each row execute function public.audit_trigger();

-- 舊的文字清單轉成草稿表格：每個職位、每個時段（上班／下班）一張，項目都是勾選；之後需送審核准才生效
do $$
declare r record; v_p text; v_form uuid; v_code text; v_i int;
begin
  for r in select id, tenant_id, code, name, name_en, daily_checklist from public.job_positions where jsonb_array_length(daily_checklist) > 0 loop
    foreach v_p in array array['am','pm'] loop
      if exists (select 1 from jsonb_array_elements(r.daily_checklist) e where e->>'p' = v_p) then
        v_code := 'CK-' || r.code || '-' || upper(v_p);
        insert into public.forms(tenant_id, code, name, name_en, frequency, description, change_reason)
        values (r.tenant_id, v_code, r.name || case v_p when 'am' then ' 上班檢查' else ' 下班檢查' end,
                coalesce(r.name_en, r.name) || case v_p when 'am' then ' start-of-shift check' else ' end-of-shift check' end,
                'daily', '由組織卡片圖的文字檢查清單自動轉入，請確認內容後設定生效日並送審', '由文字清單轉入')
        returning id into v_form;
        v_i := 0;
        insert into public.form_items(tenant_id, form_id, label, item_type, required, sort_order)
        select r.tenant_id, v_form, e.value->>'t', 'check', false, row_number() over ()
          from jsonb_array_elements(r.daily_checklist) e where e.value->>'p' = v_p;
        insert into public.position_forms(tenant_id, position_id, form_code, timing) values (r.tenant_id, r.id, v_code, v_p);
      end if;
    end loop;
  end loop;
end $$;

alter table public.job_positions drop constraint job_positions_daily_checklist_shape;
alter table public.job_positions drop column daily_checklist;
