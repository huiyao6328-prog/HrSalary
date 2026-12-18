# 目前狀態（只保留最新進度；完成的事直接刪掉）

最後更新：2026-12-17（深夜，帳號 A 自主進行階段 C）

## 進行中
- 階段 A、B、C 已合併進 `main`。
- 帳號 A：階段 C（制度變數與核准流程、能力、職責與 RACI、KPI、制度檢查）資料庫已完成並套用到 Supabase，已合併進 `main`（使用者指示直接合併；「待使用者確認」清單仍待使用者看過）。

## 下一步
1. 帳號 B 依「階段 B 資料表介面」做階段 B 畫面（套用模板按鈕 → 部門／製程 → 職稱／職級 → 職位 → 員工與任職），再依「階段 C 介面」做制度變數、核准、能力、職責、KPI、制度檢查畫面。
2. 使用者看過「待使用者確認」清單，有要改的決定再告訴帳號 A。
3. 薪資引擎：等使用者提供公式。

## 卡住／待確認
- 使用者需在 Supabase 後台手動開啟「外洩密碼保護」（Authentication 設定）；正式上線前也要重新打開信箱驗證。
- 測試帳號 hrsalary-test@example.com 與「測試公司」（代碼 acctb-test）仍在資料庫，上線前要刪除。
- 薪資規則（項目、公式、加班、獎金、扣項）等使用者提供。
- 階段 C 我自行做的決定請使用者確認，見下方「待使用者確認」。
- In-Charge 與 Supervisor 是否不同職級待確認。

## 資料庫
已套用到 Supabase 的 migration（檔名版本號 = 資料庫版本號）：
- `20261217160607_stage_a_platform_foundation`
- `20261217163907_stage_a_security_hardening`
- `20261217164443_stage_b_org_and_job_architecture`
- `20261217165437_stage_c1_policy_and_approval_workflow`
- `20261217165614_stage_c2_competency_responsibility_kpi`
- `20261217165917_stage_c3_governance_check`
- `20261217170123_stage_c4_rls_initplan_fix`
- 安全檢查剩餘警告為刻意保留：所有 RPC（`create_tenant`、`apply_industry_template`、`transition_config` 等）與 RLS 輔助函式都要開放給登入使用者，函式內部自行檢查角色。
- 效能檢查剩餘 INFO（外鍵沒有索引）：目前資料量小，暫不處理，之後有慢查詢再補。

## 階段 B 資料表介面（皆有 tenant_id、RLS、稽核；讀取＝公司成員，寫入＝owner/admin/hr，更新另含 approver）
- `apply_industry_template(p_tenant_id)`：RPC。把模板複製成公司設定（6 部門、11 製程全掛 Production、JG1–JG10 草稿職級）。每家公司只能套用一次，已有部門會報錯 `template already applied`。製程歸屬部門是預設，使用者可改。
- `departments`：code、name、parent_id（上級部門）、sort_order、is_active
- `processes`：code、name、department_id、process_type、sequence_no、is_active
- `job_titles`：code、name、job_family、aliases（text[]）、is_active
- `job_grades`（有版本）：code、name、level_order、description、version、status、effective_from/to、change_reason。生效日要在草稿階段設定；核准後內容不可改，改要新增版本（previous_version_id）。狀態：draft→pending→approved→active→archived；只能新增或刪除 draft。
- `job_positions`：code、name、department_id、process_id、job_title_id（必填）、job_grade_id、headcount、reports_to_position_id、is_active
- `employees`：employee_no、full_name、hire_date、status（active/inactive）、user_id（選填）。只存最少個資。
- `employee_assignments`：employee_id、position_id、is_primary、effective_from、effective_to、change_reason。同一員工的主要任職期間不可重疊（資料庫擋）。
- `process_assignments`：process_id、employee_id、role（in_charge/deputy）、effective_from/to
- 跨公司引用會被資料庫擋下（複合外鍵）。刪除被引用的資料會失敗，畫面請改用停用（is_active）。
- 錯誤訊息為英文，畫面需轉成中文。

## 階段 C 介面（已在 main）
**核准流程（所有版本化設定共用）：** 版本化的表有 `policy_variables`、`job_grades`、`kpi_definitions`。
- `transition_config(p_table, p_id, p_action, p_comment)`：action 為 `submit`、`approve`、`reject`、`activate`、`archive`。**狀態不能直接 update，只能呼叫這個函式**（直接改會報 `status changes must go through transition_config`）。會自動寫入 `approval_records`。
  - submit：draft→pending，owner/admin/hr；**送審前必須已有 effective_from**。
  - approve／reject／activate／archive：owner/admin/approver。
  - activate 會自動把同代碼的舊 active 版本封存，並把其 effective_to 設為新版生效日前一天。
  - 若制度變數 `approval_require_different_user` 生效為 true，建立者不能核准自己建立的版本。
- `create_policy_variable_version(p_id, p_value, p_effective_from, p_reason)`、`create_job_grade_version(p_id, p_name, p_description, p_effective_from, p_reason)`、`create_kpi_definition_version(p_id, p_name, p_formula_text, p_effective_from, p_reason)`：從現有版本複製出新的草稿版本。同代碼已有 draft 或 pending 時會拒絕。
- `get_policy_value(p_tenant, p_key, p_on)`：回傳某日期生效的制度變數值（jsonb），沒有生效值回傳 null。可查歷史日期。

**制度變數：** `policy_variables`（key、value_type、value、description、version、status、effective_from/to、change_reason）。`seed_default_policy_variables(p_tenant_id)` 補齊 14 個範例變數（草稿，標註「範例值，需經管理層核准」）；`apply_industry_template` 會自動呼叫。

**能力：** `competencies`（category: knowledge/skill/behavior）、`competency_levels`（level、說明、評核方法）、`position_competencies`（職位要求等級）、`employee_competencies`（員工評核歷史，取最新一筆）。

**職責與 RACI：** `responsibilities`、`position_responsibilities`（raci: R/A/C/I）。**每項職責只能有一個 Accountable**（資料庫擋，違反會報唯一索引錯誤）。

**KPI：** `kpi_definitions`（有版本：code、name、formula_text、unit、data_source、frequency、higher_is_better）、`position_kpis`（職位的 KPI 權重 0–100、目標值、生效期間）。

**制度檢查：** `governance_check(p_tenant, p_on)` 回傳 severity（error/warning/info）、rule_code、message（中文）、entity_table、entity_id。13 條規則：POSITION_NO_GRADE、POSITION_GRADE_NOT_ACTIVE、GRADE_MISMATCH、REPORTING_CYCLE、RESP_NO_ACCOUNTABLE、RESP_NO_RESPONSIBLE、KPI_WEIGHT_SUM、PROCESS_NO_INCHARGE、OVER_HEADCOUNT、EMPLOYEE_NO_ASSIGNMENT、COMPETENCY_GAP、DEPARTMENT_NO_POSITION、POLICY_WEIGHT_SUM。這是規則式檢查，不是 AI 模型。

## 待使用者確認（帳號 A 自行決定的事，睡醒後請看）
1. **核准者可以是建立者本人**（預設）。你目前是一人公司，強制換人會卡住。若要嚴格分權，把制度變數 `approval_require_different_user` 改成 true 並核准啟用即可，不用改程式。
2. **能力、職責、職稱、部門、職位不做版本**，只用「停用」加稽核紀錄；只有職級、KPI 定義、制度變數有版本與核准，因為這三項直接影響薪資與獎金。若你希望能力標準也要核准流程，告訴我。
3. **每項職責只能有一個 Accountable（最終負責人）**，由資料庫強制。符合文件「避免兩個職位同時是唯一負責人」，但若你們實際有共同負責的情況會被擋。
4. **範例制度變數全部是草稿，沒有生效。** 包含文件中的 85%／100%／115% 與 70／20／10，這些是文件寫的初步假設，不是正式政策。制度檢查因此會提示「績效權重尚未啟用」，這是正常的。
5. **制度檢查用規則，不用 AI 模型。** 規則能抓大部分結構問題，不需要 API 金鑰也不會有額外費用。AI 分析留待之後再看是否需要。
6. **送審前必須先填生效日**，因為核准後生效日不能改。
7. **我沒有把階段 C 合併進 main**，等你看過上面幾點再決定。
8. **外洩密碼保護與測試資料清理**仍需你手動處理（見上方「卡住／待確認」）。

## 各帳號分區
### 帳號 A
- 分支：從 `main` 開 `claude/acct-a-*`
- 工作範圍：資料庫、RLS、版本核准機制、薪資邏輯。
- 目前：階段 C 資料庫完成並已合併；等待薪資公式。

### 帳號 B（YAO）
- 分支：`claude/acct-b-stage-b-ui`（從 `claude/acct-a-stage-b` 分出，已合併 main 的階段 C），**尚未合併 main**。
- 工作範圍：前端／UI；不改 Supabase 資料庫結構，需要新欄位就寫在下方「請求」。
- 雲端環境：已有 HrSalary 專用環境（允許 Supabase 網域），開 HrSalary 工作階段時要選它。
- 目前：階段 B 畫面完成並用測試帳號實測（2026-12-17）。路徑 `/t/[tenantId]/…`：
  - 總覽（各表筆數、套用模板按鈕）、部門、製程、職稱、職級、職位、員工與任職、製程負責人。
  - 共用：`src/lib/errors.ts`（資料庫錯誤轉中文）、`src/components/CrudTable.tsx`（新增／編輯／停用，不提供刪除）。
  - 職級：狀態一律走 `transition_config`；新版本走 `create_job_grade_version`；退回、核准會詢問意見寫入 comment。
  - 權限：依 tenant_members.role 顯示按鈕（owner/admin/hr 可編輯；owner/admin/approver 可核准）。檢視者唯讀畫面尚未用第二個帳號實測。
- 介面中英切換（2026-12-18）：右上角「English／中文」按鈕，選擇記在瀏覽器。寫法是 `t("中文", "English")`（`src/lib/i18n.tsx`），錯誤訊息也是中英對照。已實測所有頁面英文模式無殘留中文介面文字。
- 資料雙語（畫面已預備）：表格會偵測資料表有沒有 `name_en` 欄位，有就自動多一格「名稱（英文）」；英文模式顯示 `name_en`，空白時退回 `name`。欄位加好後畫面不用改。
- 下一步：階段 C 畫面（制度變數、核准紀錄、能力、職責 RACI、KPI、制度檢查）。
- 請求給帳號 A：完整說明見 `docs/handoff/03_B_TO_A_20261218.md`（含模板通用翻譯建議，請 Jeff 確認後寫進模板）。
  1. **職位的職級指向特定版本 id。** 職級改版啟用後，職位仍指向已封存的舊版本（畫面會標示黃色）。請決定：改成以職級代碼引用，或啟用新版時自動把職位換到新版本。
  2. **調職要兩步驟**（結束舊任職 → 新增新任職），目前在畫面做，新增失敗時畫面會把舊任職改回。建議提供 RPC 一次完成。
  3. **員工設為離職不會自動結束任職與製程負責人。** 是否要資料庫處理，或只靠制度檢查提示？
  4. **職位循環匯報**資料庫不擋，目前在畫面存檔前檢查；若要強制請加在資料庫。
  5. **資料中英雙語（使用者要求）**：請加可空白的英文欄位，慣例 `name` = 中文（主要）、`name_en` = 英文（選填）。
     - `name_en`：tenants、departments、processes、job_titles、job_grades、job_positions，以及階段 C 的 competencies、responsibilities、kpi_definitions。
     - `description_en`：job_grades、industry_templates、policy_variables、competency_levels（說明）。industry_templates 另加 `name_en`。
     - 模板內容改成雙語，例如 `{"name":"生產部","name_en":"Production"}`，`apply_industry_template` 一併複製 `name_en`；JG1–JG10 也帶中英名稱。
     - `create_job_grade_version`、`create_kpi_definition_version` 複製舊版的 `name_en`（目前畫面在建立後另外補寫）。
     - `create_tenant` 加 `p_name_en` 參數（選填）。
     - 員工姓名不翻譯，不需要英文欄位。
