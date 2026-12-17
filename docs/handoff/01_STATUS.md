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
  - 已過：`npm install`、`tsc --noEmit`、`npm run build`；登入頁可正常顯示，連線失敗時會顯示錯誤訊息。
  - 未測：登入、註冊、建立公司（雲端環境網路尚未允許 Supabase 網域）。
  - 資料庫唯讀檢查：6 張表都已開 RLS；`create_tenant` 等 5 個函式存在；模板 1 筆。
  - 發現（交給帳號 A，B 不改資料庫）：
    1. Supabase 安全檢查 5 項警告：`guard_versioned_config` 沒設 search_path；`audit_trigger` 可被 anon/authenticated 經 RPC 呼叫；`has_tenant_role`、`is_tenant_member`、`create_tenant` 為 SECURITY DEFINER 且開放給 authenticated（後兩者可能是刻意的，需確認）。
    2. 資料庫記錄的 migration 版本是 `20261217160607`，與檔名 `20261217000000` 不一致。
