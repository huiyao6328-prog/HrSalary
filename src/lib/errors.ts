// 把 Supabase／PostgreSQL 的英文錯誤轉成目前語言的友善提示。
import { tr } from "@/lib/i18n";

type DbError = { code?: string; message: string; details?: string | null };
type Msg = [zh: string, en: string];

const RAISED: [RegExp, Msg][] = [
  [/template already applied/, ["這家公司已經套用過模板，不能重複套用。", "The template has already been applied to this company."]],
  [/tenant has no industry template/, ["這家公司建立時沒有選擇產業模板。", "This company was created without an industry template."]],
  [/not allowed/, ["沒有權限執行此操作。", "You don't have permission to do this."]],
  [/roster is published/, ["這週班表已發布，不能修改。請先按「取消發布」。", "This week's roster is published. Unpublish it first."]],
  [/department already has an active shift pattern/, ["這個部門已經有使用中的班制。要換班制，請先停用原本的。", "This department already has an active shift pattern. Deactivate it first."]],
  [/shifts must be 2 or 3/, ["班制只能是二班或三班。", "Only two-shift or three-shift patterns are supported."]],
  [/form is not active/, ["這張表格目前沒有生效，不能填寫。請先核准並啟用。", "This form is not active, so it can't be filled in. Approve and activate it first."]],
  [/required item missing: (.+)/, ["必填項目沒填：$1", "Required item missing: $1"]],
  [/value out of range for (.+)/, ["「$1」的數值超出範圍。", "Value out of range for \"$1\"."]],
  [/invalid option for (.+)/, ["「$1」選了不在清單內的選項。", "Invalid option for \"$1\"."]],
  [/invalid value for (.+)/, ["「$1」的內容格式不對。", "Invalid value for \"$1\"."]],
  [/correction must use the same form version/, ["更正必須使用同一個版本的表格。", "A correction must use the same form version."]],
  [/not authenticated/, ["請先登入。", "Please sign in first."]],
  [/approved configuration content is immutable/, ["已送審或核准的內容不能修改，請建立新版本。", "Submitted or approved content can't be changed. Create a new version instead."]],
  [/invalid status transition/, ["不允許的狀態變更。", "This status change isn't allowed."]],
  [/status changes must go through transition_config/, ["狀態不能直接修改，請使用送審、核准等按鈕。", "Status can't be edited directly. Use the Submit / Approve buttons."]],
  [/cannot \w+ a record in status/, ["目前的狀態不能執行這個動作，請重新整理後再試。", "This action isn't available in the current status. Refresh and try again."]],
  [/effective_from is required before submit/, ["送審前必須先設定生效日。", "Set an effective date before submitting."]],
  [/policy requires a different person to approve/, ["公司制度規定不能核准自己建立的版本，請由其他人核准。", "Company policy requires someone else to approve a version you created."]],
  [/an open draft or pending version already exists/, ["已經有尚未完成的草稿或待核准版本，請先處理那一版。", "A draft or pending version already exists. Finish that one first."]],
  [/user not found/, ["找不到這個 email 的帳號，請對方先到登入頁註冊。", "No account uses this email. Ask them to sign up first."]],
  [/already a member/, ["這個人已經是本公司成員。", "This person is already a member."]],
  [/only owners can manage owners and admins/, ["只有擁有者可以設定或異動擁有者、管理員。", "Only owners can grant or change owner and admin roles."]],
  [/cannot remove the last owner/, ["公司至少要保留一位擁有者。要換人請先加入新的擁有者，再調整原本的。", "A company needs at least one owner. Add the new owner first, then change the old one."]],
  [/record not found/, ["找不到這筆資料，可能已被刪除。", "Record not found. It may have been deleted."]],
  [/reporting cycle detected/, ["直屬上級設定會形成循環匯報，請改選其他職位。", "This creates a reporting loop. Choose another position."]],
  [/employee is not active/, ["這位員工已離職，不能再指派任職。", "This employee has left and can't be assigned."]],
  [/position is not active/, ["這個職位已停用，不能指派。", "This position is inactive and can't be assigned."]],
  [/an assignment already starts on or after the transfer date/, ["這位員工在調職日當天或之後已經有主要任職，請調整日期。", "The employee already has a primary assignment starting on or after this date. Choose another date."]],
];

const UNIQUE: [RegExp, Msg][] = [
  [/tenants_slug_key/, ["這個代碼已經有公司使用，請換一個。", "This code is already used by another company."]],
  [/employees_tenant_id_employee_no_key/, ["員工編號重複，請換一個。", "This employee number is already in use."]],
  [/job_grades_tenant_id_code_version_key/, ["這個職級代碼已經存在；要調整既有職級，請用「建立新版本」。", "This grade code already exists. To change an existing grade, use \"New version\"."]],
  [/position_responsibilities_one_accountable/, ["每項職責只能有一個 A（最終負責），請先把原本的 A 改掉。", "Each responsibility can have only one A (Accountable). Change the existing A first."]],
  [/position_responsibilities_position_id_responsibility_id_key/, ["這個職位已經設定過這項職責。", "This position already has this responsibility."]],
  [/position_competencies_position_id_competency_id_key/, ["這個職位已經設定過這項能力要求。", "This position already requires this competency."]],
  [/competency_levels_competency_id_level_key/, ["這個能力的這個等級已經存在。", "This level already exists for the competency."]],
  [/forms_tenant_id_code_version_key/, ["這個表格代碼已經存在；要調整請用「建立新版本」。", "This form code already exists. Use \"New version\" to change it."]],
  [/responsibility_forms_responsibility_id_form_code_key/, ["這項職責已經設定過這張表格。", "This responsibility already uses this form."]],
  [/policy_variables_tenant_id_key_version_key/, ["這個變數代碼已經存在；要調整請用「建立新版本」。", "This variable key already exists. Use \"New version\" to change it."]],
  [/kpi_definitions_tenant_id_code_version_key/, ["這個 KPI 代碼已經存在；要調整請用「建立新版本」。", "This KPI code already exists. Use \"New version\" to change it."]],
  [/_code_key/, ["代碼重複，請換一個。", "This code is already in use."]],
];

const CHECKS: [RegExp, Msg][] = [
  // 沒命名的資料表層級檢查會叫「表名_check」：job_positions 是「不能向自己匯報」，其餘是生效期間
  [/"job_positions_check"/, ["職位不能向自己匯報。", "A position can't report to itself."]],
  [/weight/, ["權重必須介於 0 到 100。", "Weight must be between 0 and 100."]],
  [/required_level|level/, ["等級必須大於或等於 1。", "Level must be 1 or higher."]],
  [/raci/, ["RACI 只能是 R、A、C、I。", "RACI must be R, A, C or I."]],
  [/category/, ["類別值不正確。", "Invalid category."]],
  [/value_type/, ["值的類型不正確。", "Invalid value type."]],
  [/headcount/, ["編制人數不能小於 0。", "Headcount can't be negative."]],
  [/reports_to_position_id/, ["職位不能向自己匯報。", "A position can't report to itself."]],
  [/effective/, ["結束日不能早於生效日。", "End date can't be before the effective date."]],
  [/status/, ["狀態值不正確。", "Invalid status."]],
  [/role/, ["角色值不正確。", "Invalid role."]],
  // 放最後：前面都沒對到時，「表名_check」視為生效期間檢查
  [/"\w+_check"/, ["結束日不能早於生效日。", "End date can't be before the effective date."]],
];

const COLUMN_LABELS: Record<string, Msg> = {
  code: ["代碼", "Code"],
  name: ["名稱", "Name"],
  full_name: ["姓名", "Full name"],
  employee_no: ["員工編號", "Employee no."],
  level_order: ["職級順序", "Level order"],
  job_title_id: ["職稱", "Job title"],
  employee_id: ["員工", "Employee"],
  position_id: ["職位", "Position"],
  process_id: ["製程", "Process"],
  effective_from: ["生效日", "Effective from"],
  role: ["角色", "Role"],
};

const pick = (m: Msg) => tr(m[0], m[1]);

export function dbErrorMessage(error: DbError | null | undefined): string {
  if (!error) return "";
  const msg = error.message ?? "";
  const all = `${msg} ${error.details ?? ""}`;

  for (const [re, m] of RAISED) {
    const hit = msg.match(re);
    if (hit) return pick(m).replace("$1", hit[1] ?? "");
  }

  switch (error.code) {
    case "23505":
      for (const [re, m] of UNIQUE) if (re.test(all)) return pick(m);
      return tr("資料重複。", "Duplicate record.");
    case "23503":
      if (/still referenced/.test(all))
        return tr("這筆資料已被其他資料引用，無法刪除，請改用停用。", "This record is used elsewhere and can't be deleted. Deactivate it instead.");
      return tr("引用的資料不存在或不屬於本公司。", "The referenced record doesn't exist or belongs to another company.");
    case "23514":
      // 只比對約束名稱所在的 message，不看 details（裡面是資料內容）
      for (const [re, m] of CHECKS) if (re.test(msg)) return pick(m);
      return tr("資料不符合規則。", "The data doesn't meet the rules.");
    case "23P01":
      return tr(
        "主要任職期間與這位員工現有的主要任職重疊，請先結束舊任職或調整日期。",
        "This primary assignment overlaps the employee's existing primary assignment. End the old one or change the dates."
      );
    case "23502": {
      const col = msg.match(/column "([^"]+)"/)?.[1];
      const label = col && COLUMN_LABELS[col] ? pick(COLUMN_LABELS[col]) : col ?? "";
      return tr(`必填欄位未填：${label}`, `Required field missing: ${label}`);
    }
    case "22P02":
    case "22007":
    case "22008":
      return tr("欄位格式不正確。", "Invalid field format.");
    case "42501":
      return tr("沒有權限執行此操作。", "You don't have permission to do this.");
  }
  if (/row-level security/.test(msg)) return tr("沒有權限執行此操作。", "You don't have permission to do this.");
  if (/Failed to fetch|fetch failed|NetworkError/.test(msg)) return tr("連線失敗，請檢查網路後再試。", "Connection failed. Check your network and try again.");
  if (/Invalid login credentials/.test(msg)) return tr("帳號或密碼錯誤。", "Incorrect email or password.");
  if (/Email not confirmed/.test(msg)) return tr("信箱尚未驗證，請先到信箱完成驗證。", "Email not confirmed. Check your inbox first.");
  if (/User already registered/.test(msg)) return tr("這個信箱已經註冊過。", "This email is already registered.");
  if (/Password should be at least/.test(msg)) return tr("密碼長度不足。", "Password is too short.");
  if (/Email address .* is invalid/.test(msg)) return tr("信箱格式不正確或不被接受。", "This email address is invalid or not accepted.");
  return tr(`操作失敗：${msg}`, `Operation failed: ${msg}`);
}
