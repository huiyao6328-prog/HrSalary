# 目前狀態（只保留最新進度；完成的事直接刪掉）

最後更新：2026-12-17

## 進行中
- 階段 A 已合併進 `main`（資料庫、骨架、登入／建立公司，已實測）。
- 帳號 A：階段 B 資料表已建好並套用到 Supabase（分支 `claude/acct-a-stage-b`，尚未合併 main）。

## 下一步
1. 帳號 B 依下方「階段 B 資料表介面」做階段 B 畫面（建議順序：套用模板按鈕 → 部門／製程 → 職稱／職級 → 職位 → 員工與任職）。
2. 帳號 A：階段 C 制度變數的管理介面所需資料，以及薪資引擎設計（等薪資規則）。
3. 合併 `claude/acct-a-stage-b` 進 main 後，帳號 B 從 main 開分支。

## 卡住／待確認
- 使用者需在 Supabase 後台手動開啟「外洩密碼保護」（Authentication 設定）；正式上線前也要重新打開信箱驗證。
- 測試帳號 hrsalary-test@example.com 與「測試公司」（代碼 acctb-test）仍在資料庫，上線前要刪除。
- 薪資規則（項目、公式、加班、獎金、扣項）等使用者提供。
- In-Charge 與 Supervisor 是否不同職級待確認。

## 資料庫
已套用到 Supabase 的 migration（檔名版本號 = 資料庫版本號）：
- `20261217160607_stage_a_platform_foundation`
- `20261217163907_stage_a_security_hardening`
- `20261217164443_stage_b_org_and_job_architecture`
- 安全檢查剩餘警告為刻意保留：`create_tenant`、`is_tenant_member`、`has_tenant_role` 需開放給登入使用者（RLS 與建立公司依賴它們）。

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

## 各帳號分區
### 帳號 A
- 分支：`claude/acct-a-stage-b`
- 工作範圍：資料庫、RLS、版本核准機制、薪資邏輯。
- 目前：階段 B 資料表完成；下一步階段 C 與薪資引擎設計。

### 帳號 B（YAO）
- 分支：從 `main` 開 `claude/acct-b-*`
- 工作範圍：前端／UI；不改 Supabase 資料庫結構，需要新欄位就寫在下方「請求」。
- 雲端環境：已有 HrSalary 專用環境（允許 Supabase 網域），開 HrSalary 工作階段時要選它。
- 目前：可開始階段 B 畫面（見「下一步」）。階段 B 分支未合併前，從 `claude/acct-a-stage-b` 分出；合併後改從 main。
- 請求給帳號 A：（無）
