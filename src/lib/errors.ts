// 把 Supabase／PostgreSQL 的英文錯誤轉成中文提示。
type DbError = { code?: string; message: string; details?: string | null };

const RAISED: [RegExp, string][] = [
  [/template already applied/, "這家公司已經套用過模板，不能重複套用。"],
  [/tenant has no industry template/, "這家公司建立時沒有選擇產業模板。"],
  [/not allowed/, "沒有權限執行此操作。"],
  [/not authenticated/, "請先登入。"],
  [/approved configuration content is immutable/, "已送審或核准的內容不能修改，請建立新版本。"],
  [/invalid status transition/, "不允許的狀態變更。"],
  [/status changes must go through transition_config/, "狀態不能直接修改，請使用送審、核准等按鈕。"],
  [/cannot \w+ a record in status/, "目前的狀態不能執行這個動作，請重新整理後再試。"],
  [/effective_from is required before submit/, "送審前必須先設定生效日。"],
  [/policy requires a different person to approve/, "公司制度規定不能核准自己建立的版本，請由其他人核准。"],
  [/an open draft or pending version already exists/, "已經有尚未完成的草稿或待核准版本，請先處理那一版。"],
  [/record not found/, "找不到這筆資料，可能已被刪除。"],
];

const UNIQUE: [RegExp, string][] = [
  [/tenants_slug_key/, "這個代碼已經有公司使用，請換一個。"],
  [/employees_tenant_id_employee_no_key/, "員工編號重複，請換一個。"],
  [/job_grades_tenant_id_code_version_key/, "這個職級代碼已經存在；要調整既有職級，請用「建立新版本」。"],
  [/_code_key/, "代碼重複，請換一個。"],
];

const CHECKS: [RegExp, string][] = [
  [/headcount/, "編制人數不能小於 0。"],
  [/reports_to_position_id/, "職位不能向自己匯報。"],
  [/effective/, "結束日不能早於生效日。"],
  [/status/, "狀態值不正確。"],
  [/role/, "角色值不正確。"],
];

const COLUMN_LABELS: Record<string, string> = {
  code: "代碼",
  name: "名稱",
  full_name: "姓名",
  employee_no: "員工編號",
  level_order: "職級順序",
  job_title_id: "職稱",
  employee_id: "員工",
  position_id: "職位",
  process_id: "製程",
  effective_from: "生效日",
  role: "角色",
};

export function dbErrorMessage(error: DbError | null | undefined): string {
  if (!error) return "";
  const msg = error.message ?? "";
  const all = `${msg} ${error.details ?? ""}`;

  for (const [re, zh] of RAISED) if (re.test(msg)) return zh;

  switch (error.code) {
    case "23505":
      for (const [re, zh] of UNIQUE) if (re.test(all)) return zh;
      return "資料重複。";
    case "23503":
      if (/still referenced/.test(all)) return "這筆資料已被其他資料引用，無法刪除，請改用停用。";
      return "引用的資料不存在或不屬於本公司。";
    case "23514":
      for (const [re, zh] of CHECKS) if (re.test(all)) return zh;
      return "資料不符合規則。";
    case "23P01":
      return "主要任職期間與這位員工現有的主要任職重疊，請先結束舊任職或調整日期。";
    case "23502": {
      const col = msg.match(/column "([^"]+)"/)?.[1];
      return `必填欄位未填：${(col && COLUMN_LABELS[col]) || col || ""}`;
    }
    case "22P02":
    case "22007":
    case "22008":
      return "欄位格式不正確。";
    case "42501":
      return "沒有權限執行此操作。";
  }
  if (/row-level security/.test(msg)) return "沒有權限執行此操作。";
  if (/Failed to fetch|fetch failed|NetworkError/.test(msg)) return "連線失敗，請檢查網路後再試。";
  if (/Invalid login credentials/.test(msg)) return "帳號或密碼錯誤。";
  if (/Email not confirmed/.test(msg)) return "信箱尚未驗證，請先到信箱完成驗證。";
  if (/User already registered/.test(msg)) return "這個信箱已經註冊過。";
  if (/Password should be at least/.test(msg)) return "密碼長度不足。";
  if (/Email address .* is invalid/.test(msg)) return "信箱格式不正確或不被接受。";
  return `操作失敗：${msg}`;
}
