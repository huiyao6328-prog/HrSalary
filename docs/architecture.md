# HrSalary 架構（階段 A）

## 多租戶
- 單一資料庫，所有業務表帶 `tenant_id`，以 Supabase RLS 隔離。
- `tenant_members` 記錄使用者與公司的角色：owner / admin / hr / approver / viewer。
- 產業模板 `industry_templates` 為全平台共用，公司建立時選用。
- 建立公司一律透過 RPC `create_tenant`，建立者自動成為 owner。

## 設定治理（所有制度、薪資規則共用）
欄位：`version`、`status`（draft→pending→approved→active→archived）、`effective_from/to`、
`previous_version_id`、`change_reason`、`created_by`、`approved_by`。
- 核准後內容不可改，只能建立新版本（資料庫 trigger 強制）。
- `audit_logs` 自動記錄新增／修改／刪除，含修改前後內容。
- `approval_records` 記錄送審、核准、退回等動作。
- `policy_variables` 是第一個採用此模式的表，後續主檔比照。

## 階段
A 平台基礎（本版）→ B 組織職務 → C 制度變數 → D 薪資引擎（規則待補）。
設備、OEE、能源不在 MVP。

## 本機啟動
1. 複製 `.env.example` 為 `.env.local`
2. `npm install`
3. `npm run dev`，開啟 http://localhost:3000
