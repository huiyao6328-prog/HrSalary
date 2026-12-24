# 目前狀態（只保留最新進度；完成的事直接刪掉）

最後更新：2026-12-24（帳號 A：列表排序／拖曳欄寬、英文欄位補齊）

## 進行中
- 階段 A、B、C 已合併進 `main`。
- 資料雙語、帳號 B 的資料庫請求、In-Charge 最低職級規則已完成並合併進 `main`。細節見 `docs/handoff/04_A_TO_B_20261218.md`。
- 帳號 A：階段 C（制度變數與核准流程、能力、職責與 RACI、KPI、制度檢查）資料庫已完成並套用到 Supabase，已合併進 `main`（使用者指示直接合併；「待使用者確認」清單仍待使用者看過）。

- 帳號 A（使用者要求，分支 `claude/acct-a-grid-i18n`，尚未合併，等使用者同意）：所有列表加「點欄名排序（升→降→取消）＋拖曳欄寬（雙擊欄線還原）」，共用元件 `src/components/DataGrid.tsx`，已接到 CrudTable、VersionedTable、員工任職、核准紀錄、成員、能力落差表。另補英文欄位（migration `20261224153733_i18n_more_english_columns`，已套用）：job_titles.job_family_en/aliases_en、responsibilities.category_en、competency_levels.assessment_method_en、kpi_definitions.formula_text_en/data_source_en；畫面對應欄位已加英文輸入格。給帳號 B：這是帳號 A 應使用者要求動到前端，合併前請看一下。
- 英文版仍會出現中文的原因：使用者自己輸入的資料沒填英文（員工姓名、變更原因、核准意見、沒有 `_en` 的名稱）；介面文字已掃描，皆有英文。

- 帳號 A（使用者要求，分支 `claude/acct-a-equipment`）：第一批「機械設備」進行中。已完成：資料表 `equipment`、`work_cells`（已套用，版本 20261224165622）、`/equipment` 與 `/work-cells` 兩頁、機械建議人力計算（`src/lib/equipment.ts`）；`ct company` 已填入 20 台範例機械與 1 個作業單元（全部虛構）。新組織圖已做：`/headcount` 部門人數圖（部門／職稱／編制與現有／機械，垂直水平可切換，基準日可選）。給帳號 B：這些畫面是帳號 A 應使用者要求做的。

- 帳號 A（分支 `claude/acct-a-shifts-power`）：第二批「班制與班表、電費與面積」已完成：`/shifts`、`/power` 兩頁；migration `20261224170629` 已套用。`ct company` 的 PPC 部門已建三班制範例（早 6／中 5／晚 3 人，虛構）。`ct company` 的電費參數（electricity_rate 等）還沒生效，要先到制度變數頁補齊範例、核准、啟用。

- 帳號 A（分支 `claude/acct-a-forms`）：第三批「表格與職責樹」已完成：`/forms`（版本管理＋項目編輯）、`/form-fill`（填寫與更正）、`/duty-tree`（職責樹）、職責頁新增「用到的表格」分頁；migration `20261224171536` 已套用。`ct company` 有三張虛構表格：QC-001、MT-001 已啟用，SAF-001 停在「待核准」等使用者核准。

- 帳號 A（分支 `claude/acct-a-org-interact`）：`/org-cards` 組織卡片圖（左鍵編輯、右鍵選欄位）已完成，migration `20261224172556` 已套用。

## 下一步
1. 使用者看過「待使用者確認」清單，有要改的決定再告訴帳號 A。
2. 薪資引擎：等使用者提供公式。

## 卡住／待確認
- 正式上線前要重新確認 Supabase「Confirm email」信箱驗證已開啟。（外洩密碼保護已開啟並驗證完成。）
- 測試帳號 hrsalary-test@example.com 與「測試公司」（代碼 acctb-test）仍在資料庫，上線前要刪除。
- 薪資規則（項目、公式、加班、獎金、扣項）等使用者提供。
- 階段 C 我自行做的決定請使用者確認，見下方「待使用者確認」。
- In-Charge 對應 JG6（使用者 2026-12-18 確認），Supervisor（JG7）較高。模板 JG6 已改為「組長／製程負責人 / Team Leader / In-Charge」。此改動只影響之後新套用模板的公司；已套用的公司（含測試公司）不變。
- 模板中英對照為我採用帳號 B 的建議翻譯（生產部、品保部、生管部、工務部、人資部、行政部；JG7 主任等），請使用者確認用詞。

## 資料庫
已套用到 Supabase 的 migration（檔名版本號 = 資料庫版本號）：
- `20261217160607_stage_a_platform_foundation`
- `20261217163907_stage_a_security_hardening`
- `20261217164443_stage_b_org_and_job_architecture`
- `20261217165437_stage_c1_policy_and_approval_workflow`
- `20261217165614_stage_c2_competency_responsibility_kpi`
- `20261217165917_stage_c3_governance_check`
- `20261217170123_stage_c4_rls_initplan_fix`
- `20261218001031_i18n_bilingual_columns_and_template`
- `20261218001247_i18n_b_requests_grade_resolution_transfer_cycle`
- `20261218001607_template_jg6_in_charge`
- `20261218002004_in_charge_min_grade_rule`
- `20261218124043_member_management_functions`（成員函式；`tenant_members` 取消直接寫入）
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

**制度檢查：** `governance_check(p_tenant, p_on)` 回傳 severity（error/warning/info）、rule_code、message（中文）、entity_table、entity_id。14 條規則（含新增的 INCHARGE_GRADE_LOW）：POSITION_NO_GRADE、POSITION_GRADE_NOT_ACTIVE、GRADE_MISMATCH、REPORTING_CYCLE、RESP_NO_ACCOUNTABLE、RESP_NO_RESPONSIBLE、KPI_WEIGHT_SUM、PROCESS_NO_INCHARGE、OVER_HEADCOUNT、EMPLOYEE_NO_ASSIGNMENT、COMPETENCY_GAP、DEPARTMENT_NO_POSITION、POLICY_WEIGHT_SUM、INCHARGE_GRADE_LOW（製程負責人的職級低於制度變數 `in_charge_min_grade`，預設範例值 JG6；變數核准啟用後才檢查）。回傳欄位有 `message`（中文）與 `message_en`（英文）。這是規則式檢查，不是 AI 模型。

## 待使用者確認（帳號 A 自行決定的事，睡醒後請看）
- 第三批：項目型態只有勾選／數字／文字／選單。見 `02_DECISIONS.md` 2026-12-24 第三批。
- 機械設備第一批：班制設在部門（回覆中斷，暫定）；占用面積做法（機械面積＋操作空間＋廠房樓層，走道另算）；表格項目型態。見 `02_DECISIONS.md` 2026-12-24。
1. **核准者可以是建立者本人**（預設）。你目前是一人公司，強制換人會卡住。若要嚴格分權，把制度變數 `approval_require_different_user` 改成 true 並核准啟用即可，不用改程式。
2. **能力、職責、職稱、部門、職位不做版本**，只用「停用」加稽核紀錄；只有職級、KPI 定義、制度變數有版本與核准，因為這三項直接影響薪資與獎金。若你希望能力標準也要核准流程，告訴我。
3. **每項職責只能有一個 Accountable（最終負責人）**，由資料庫強制。符合文件「避免兩個職位同時是唯一負責人」，但若你們實際有共同負責的情況會被擋。
4. **範例制度變數全部是草稿，沒有生效。** 包含文件中的 85%／100%／115% 與 70／20／10，這些是文件寫的初步假設，不是正式政策。制度檢查因此會提示「績效權重尚未啟用」，這是正常的。
5. **制度檢查用規則，不用 AI 模型。** 規則能抓大部分結構問題，不需要 API 金鑰也不會有額外費用。AI 分析留待之後再看是否需要。
6. **送審前必須先填生效日**，因為核准後生效日不能改。
7. **測試資料清理與信箱驗證確認**仍需你手動處理（見上方「卡住／待確認」）。

## 各帳號分區
### 帳號 A
- 分支：從 `main` 開 `claude/acct-a-*`
- 工作範圍：資料庫、RLS、版本核准機制、薪資邏輯。
- 階段 C 畫面（使用者要求由帳號 A 做）：新增 `/t/[tenantId]/` 下的 policies、competencies、responsibilities、kpis、governance 五頁，共用版本審核流程在 `src/components/VersionWorkflow.tsx`；已 `next build` 通過，並用測試帳號實測中英文頁面皆可載入。
- 目前：資料雙語、模板中英對照、帳號 B 的資料庫請求、In-Charge 規則已完成並已合併；薪資引擎等公式。

### 帳號 B（YAO）
- 分支：`claude/acct-b-stage-c-ui`、`claude/acct-b-members-ui` 都已合併進 `main`（使用者指示）。下一個工作從 `main` 開新的 `claude/acct-b-*`。
- 工作範圍：前端／UI；不改 Supabase 資料庫結構，需要新欄位就寫在下方「請求」。
- 雲端環境：已有 HrSalary 專用環境（允許 Supabase 網域），開 HrSalary 工作階段時要選它。
- 已完成（2026-12-18，皆用測試帳號中英文實測）：
  - 階段 B 畫面已配合帳號 A 新功能：職位讀 `job_positions_with_grade` 顯示「目前適用」職級；調職改用 `transfer_employee`；總覽有「補上模板的中英文名稱」與「補齊範例制度變數」按鈕。
  - 階段 C 畫面（路徑 `/t/[tenantId]/…`）：
    - 制度變數 `/policies`、職級 `/job-grades`、KPI 定義：共用 `src/components/VersionedTable.tsx`（草稿 → 送審 → 核准 → 啟用 → 封存，建立新版本）。
    - 核准紀錄 `/approvals`：讀 `approval_records`，可依表篩選。
    - 能力 `/competencies`：能力項目＋等級定義、職位需求、員工評定、落差分析（可選基準日）。
    - 職責 `/responsibilities`：職責項目＋RACI 矩陣（畫面先擋第二個 A，資料庫唯一索引為最後防線）。
    - KPI `/kpis`：KPI 定義（版本化）＋職位 KPI（權重、目標、起訖日；今天有效權重合計不是 100% 會提示）。
    - 制度檢查 `/governance`：呼叫 `governance_check`，依語言顯示 `message`／`message_en`，可選日期，附「前往」連結。
  - 員工個人頁 `/employees/[employeeId]`（員工列表點姓名進入，唯讀）：基本資料、主要職位／部門／製程／基準日生效職級、任職歷程、製程負責人、能力需求與落差、目前職位的 KPI、RACI 職責；可選基準日。落差與職級解析共用 `src/lib/competency.ts`（與 `COMPETENCY_GAP`、`resolve_job_grade` 同邏輯）。
  - 總覽儀表板（`src/components/Dashboard.tsx`）：在職員工、在職／編制、待核准、制度檢查錯誤與警告數；待核准清單、制度檢查摘要、未來 30 天異動（任職、製程負責人開始或結束、能力評定到期）。
  - 組織圖 `/org`：依 `reports_to_position_id` 畫匯報樹，顯示基準日在職者（連到個人頁）、主要任職人數／編制（黃色出缺、紅色超編）、生效職級；可依部門篩選（保留上級鏈）、收合節點。
  - `CrudTable` 新增 `fixed`（新增時固定值）與 `allowDelete`（只用在對應表：等級定義、職位需求、員工評定、職位 KPI）。主檔仍只能停用。
- 測試公司另有員工 E002 陳小華（2027-01-05 起任 DIE_OP），用來測試儀表板與組織圖。
- 測試帳號（都在「測試公司」slug `acctb-test`；密碼不寫進 repo，需要時問使用者）：`hrsalary-test@example.com`（owner）、`hrsalary-viewer@example.com`（viewer，2026-12-18 建立）。
- 檢視者唯讀已實測（2026-12-18）：14 頁與所有子分頁都看得到資料，但沒有任何可寫的按鈕或下拉選單；直接呼叫 API 新增、修改、刪除、各 RPC、自升 owner 都被 RLS 或函式擋下。
- 上線前：刪除兩個測試帳號與「測試公司」的測試資料。
- 請求給帳號 A：成員與角色管理已完成（見 `08_A_TO_B_20261218.md`），目前沒有未完成請求。
  - 階段 C 交接記錄見 `docs/handoff/05_B_TO_A_20261218.md`。
- 2026-12-18 使用者決定：階段 C 畫面保留帳號 B 的版本（見 `07_B_TO_A_20261218.md`）。帳號 A 的 `claude/acct-a-stage-c-ui` 已先合併進 main，帳號 B 已把 main 併進本分支，5 個重複頁面、`layout.tsx`、`errors.ts` 以帳號 B 版本為準；帳號 A 的 `src/components/VersionWorkflow.tsx` 保留但目前沒有頁面使用。帳號 A 區塊裡「階段 C 畫面」那一行已不適用。成員函式已由帳號 A 完成（2026-12-18）。
- 成員與角色管理 `/members`（2026-12-18，用兩個測試帳號實測）：列出成員（email 只有 owner/admin 看得到）、用 email 加入已註冊帳號、改角色（下拉選單）、移除、離開公司（離開後導回公司列表）。全部走帳號 A 的 4 個函式，不直接寫 `tenant_members`。
  - 畫面先擋：admin 只看得到 hr/approver/viewer 可選、不能動 owner/admin 也不能改自己；最後一位 owner 不能降級或離開（選項與按鈕停用）；改自己的角色會先確認並重新載入。
  - `TenantInfo` 新增 `userId`、`canManageMembers`；`errors.ts` 補上 4 個成員錯誤字串。
  - API 實測：admin 降級 owner、自升 owner、移除 owner、最後一位 owner 降級、直接 update 成員表，全部被資料庫擋下。
- 下一步（帳號 B）：薪資畫面等薪資公式。
