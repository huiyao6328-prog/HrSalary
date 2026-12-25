# 資料庫介面（單一來源：資料表、函式、migration 清單）

新增或修改資料庫時，只在這份更新；`01_STATUS.md` 不重複記。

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

## 階段 A 之後新增的表與函式（2026-12-24，帳號 A；皆有 tenant_id、RLS、稽核；讀＝成員，寫＝owner/admin/hr）
- migration（版本號 = 資料庫版本號）：`20261224153733_i18n_more_english_columns`、`20261224160123_department_sort_order_shift`、`20261224165622_equipment_and_work_cells`、`20261224170629_shifts_roster_power_policy`、`20261224171536_forms_and_records`、`20261224172556_position_duty_text_and_checklist`、`20261225000501_position_forms`、`20261225150351_sites_and_capacity_units`、`20261225161952_employee_profile`、`20261225163902_member_role_dept_manager`、`20261225163958_dept_manager_contact_import`、`20261225164220_unlink_employee_on_member_removal`。
- `equipment`（機械）、`work_cells`（作業單元）：機械有代碼、製程、部門、規格、廠牌、財產編號、電壓、功率 kW、面積、操作空間、廠房樓層、狀態、操作員／幫手／一人可兼管台數；財產編號在公司內唯一。
- `shift_patterns`（班制，每部門同時只能一個使用中）、`shift_slots`（班別：時段、每班需求人數）、`roster_entries`（每人每天一格；slot 空 = 休）。RPC `create_shift_pattern(p_tenant, p_department, 2|3)`。
- 電費制度變數：`electricity_rate`、`power_load_factor`、`power_working_days`（走一般版本核准流程；`policy_variable_defaults()` 已含）。
- `forms`（版本化，`transition_config` 支援 `forms`）、`form_items`（只有草稿版本可改，觸發器強制）、`form_records`（只能經 `submit_form_record` 新增；沒有 update／delete；更正用 `corrects_record_id`）、`responsibility_forms`（職責 ↔ 表格編號，永遠用該編號目前使用中的版本）。RPC：`create_form_version`、`submit_form_record`。
- `job_positions` 新增 `duty_text`、`duty_text_en`。`daily_checklist` 已於 20261225000501 移除，改用 `position_forms`。
- `departments.sort_order` 有觸發器：填入已存在的數字時，原本的數字自動 +1 往後排。
- `position_forms`（職位 ↔ 表格編號 ↔ 填寫時機 am/pm/any；唯一鍵 position_id+form_code；owner/admin/hr 可寫、成員可讀、有稽核）。舊文字清單已轉成草稿表格 `CK-<職位代碼>-AM/PM`，待核准。
- `buildings`、`building_floors`、`capacity_units`：廠房、樓層、產能單位主檔（後台維護）。`equipment` 的文字欄 `building`/`floor`/`capacity` 已刪除，改用 `building_id`、`floor_id`、`capacity_qty`＋`capacity_unit_id`；舊資料已自動轉換。新公司建立時自動帶 sheet/hr、pcs/min、m/min（trigger `seed_capacity_units`）。
- `employees` 新增姓名三格（`last_name`/`middle_name`/`first_name`）、英文名、性別、生日、國籍、聯絡（公司／個人 Email、手機、市話、通訊／戶籍地址、緊急聯絡人三欄）、僱用類型、試用期結束日、直屬主管、工作地點（廠房）、班別類型。`full_name` 變成自動組合欄（trigger `employees_full_name`）：含英文字母 = 名 中間名 姓，否則 = 姓＋名；舊程式只給 full_name 時會整串放進 first_name，所以其他頁面與 migration 都不用改。
- `employee_private`：身分證字號另表，RLS 只有 owner／admin／hr 能讀寫；刻意不掛 audit_trigger（稽核會寫明文）。
- 角色新增 `dept_manager`（部門主管）。`department_managers` 記錄他管哪些部門（只有該角色能被指定，角色改掉會自動清除）；`manages_department(tenant, dept)`：owner／admin／hr 全部、部門主管只有被指定的部門，之後排班與核准一律用它判斷。
- `link_employee_user(tenant, employee, user)`（owner／admin）：員工 ↔ 登入帳號，一個帳號在一家公司只對應一位員工；成員被移除時自動解除。
- `update_my_contact(tenant, fields)`：員工本人只能改個人 Email、手機、市話、通訊與戶籍地址、緊急聯絡人三欄（白名單，其他欄位會報錯）。
- `import_employees(tenant, rows)`（owner／admin／hr）：員工 CSV 匯入，整批同一交易；`data_transfer_log` 記匯入匯出（誰、何時、幾筆、欄位）；匯出前由前端呼叫 `log_data_export`。
- **員工個資分表**（`20261225165145_employee_personal_data_split`）：`employees` 只留名單類欄位（編號、姓名、到職日、公司 Email、僱用類型…，全員可讀）。`employee_contact`（個人 Email、手機、市話、通訊地址、緊急聯絡人）：owner／admin／hr、員工本人、負責該員工「目前任職部門」（含兼任）的部門主管可讀；`employee_personal`（性別、出生日期、國籍、戶籍地址）：只有 owner／admin／hr 與員工本人可讀；`employee_private`（身分證）維持 owner／admin／hr。三張表寫入只有 owner／admin／hr（員工本人經 `update_my_contact` 只能改聯絡欄位）。判斷函式 `can_view_employee_contact`、`can_view_employee_personal`，之後排班與請假要限制「自己部門」也用同一套。三張表都不掛 audit_trigger。
- **排班核心**（`20261225165741_roster_core_machine_plan_overtime`）：`equipment` 新增 `shift_pattern_id`、`run_weekdays`（0=日…6=六，預設週一到六）、`fixed_overtime_hours`；`equipment_run_overrides`（某機械某天的開機例外，`slot_id` 空 = 整天）；`roster_entries` 新增 `equipment_id`、`overtime_hours`、`overtime_source`（machine 帶入／manual 手動）。`roster_entries` 與開機例外的寫入改為：owner／admin／hr，或被指定管該部門的部門主管（`can_roster_employee`、`manages_department`）。班制、班別、機械本身仍只有 owner／admin／hr 能改。
- **請假與換班**（`20261225170644_leave_and_shift_swap`）：`leave_types`（假別主檔，新公司自動帶 7 種）、`leave_requests`、`shift_swaps`；`roster_entries.leave_request_id`（核准的請假在班表上的標記）。三張表讀取：本人，或能排該員工班表的人（`can_roster_employee`）；寫入一律走函式：`request_leave`、`decide_leave`（核准時把期間班表改成休並標記；不能核准自己的假，人資以上例外）、`cancel_leave`、`request_swap`（兩人當天都要有班、不能請假中、同天不能有未結案換班）、`respond_swap`（只有對象本人）、`decide_swap`（兩人都要在核准者管轄；核准時重新確認班沒變，班別、機械、加班一起互換）、`cancel_swap`。`my_employee_id(tenant)` 回傳登入者對應的在職員工。
- **班表發布**（`20261225171143_roster_publications`）：`roster_publications(department_id, week_start)`，owner／admin／hr 或該部門主管可發布與取消；所有成員可讀。
- **班表發布後才可見**（`20261225171541_roster_visible_after_publish`）：`roster_entries` 讀取改為 `can_read_roster_entry`：能排該員工班表的人（owner／admin／hr、管該部門的主管）永遠可讀，其他成員只讀得到「該員工當天所屬部門、該週已發布」的班表。換班預覽、月班表、人力檢查對一般員工會看到空白。
- **發布鎖定（資料庫強制）**（`20261225171737_roster_publish_lock`）：觸發器 `roster_publish_lock`（`roster_entries`）與 `run_override_publish_lock`（`equipment_run_overrides`）：該員工（機械所屬部門）當天任職部門的該週已發布時，從 API（角色 authenticated）新增、修改、刪除都會報錯；請假核准／取消、換班核准的函式以函式擁有者身分執行，不受限。判斷依據是 `current_user <> 'authenticated'`，所以若有新的資料庫函式要在已發布週修改班表，要用 security definer。

