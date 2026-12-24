-- 組織卡片圖用：職位的工作責任說明與每日檢查項目（上班 am／下班 pm）
alter table public.job_positions
  add column duty_text text,
  add column duty_text_en text,
  add column daily_checklist jsonb not null default '[]'::jsonb,
  add constraint job_positions_daily_checklist_shape check (
    jsonb_typeof(daily_checklist) = 'array'
    and not jsonb_path_exists(daily_checklist, '$[*] ? (!(@.p == "am" || @.p == "pm") || @.t.type() != "string")')
  );
