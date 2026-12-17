# 目前狀態（只保留最新進度；完成的事直接刪掉）

最後更新：2026-12-17

## 進行中
- 階段 A 程式碼在分支 `claude/stage-a-foundation`，尚未合併 main。

## 下一步
1. 實測 Next.js 骨架（npm install、登入、建立公司）。
2. 跑 Supabase 安全檢查（advisors）並修正。
3. 階段 B：部門、製程、職稱、職位、職級、員工任職。

## 卡住／待確認
- 薪資規則（項目、公式、加班、獎金、扣項）等使用者提供。
- In-Charge 與 Supervisor 是否不同職級待確認。

## 資料庫
已套用到 Supabase 的 migration：`20261217000000_stage_a_platform_foundation`

## 各帳號分區
### 帳號 A
（填寫目前分支與正在做的事）
### 帳號 B（YAO）
- 分支：`claude/acct-b-ui`（從 `claude/stage-a-foundation` 分出）
- 工作範圍：前端／UI；不改 Supabase 資料庫結構。
- 目前：實測階段 A 骨架（2026-12-17）。
  - 已過：`npm install`、`tsc --noEmit`、`npm run build`；登入、建立公司、重新整理後仍保持登入、登出都正常。
  - 建立公司後：建立者自動成為 owner；`tenants`、`tenant_members` 各寫 1 筆稽核紀錄。
  - RLS 實測：另一個登入使用者看不到這家公司的任何資料（公司、成員、稽核都是 0 筆）。
  - 測試資料（測完可刪）：帳號 `hrsalary-test@example.com`（用 SQL 直接建立，已驗證；Supabase 不接受 example.com 註冊）、公司「測試公司」代碼 `acctb-test`。
  - `create_tenant` 只記錄模板 ID，不把模板內容複製成公司設定；符合「模板不等於公司制度」，複製步驟留給階段 B／C。
  - 已修 UI：建立公司前檢查名稱、代碼格式（英文小寫／數字／連字號，2–40 字）；代碼重複改顯示中文提示；送出中按鈕停用。
  - 雲端環境：已建立 HrSalary 專用環境（允許 Supabase 網域）。
  - 資料庫檢查（未改結構）：6 張表都已開 RLS；`create_tenant` 等 5 個函式存在；模板 1 筆。
  - 發現（交給帳號 A，B 不改資料庫）：
    1. Supabase 安全檢查 5 項警告：`guard_versioned_config` 沒設 search_path；`audit_trigger` 可被 anon/authenticated 經 RPC 呼叫；`has_tenant_role`、`is_tenant_member`、`create_tenant` 為 SECURITY DEFINER 且開放給 authenticated（後兩者可能是刻意的，需確認）。
    2. 資料庫記錄的 migration 版本是 `20261217160607`，與檔名 `20261217000000` 不一致。
