# 目前狀態（只保留最新進度；完成的事直接刪掉）

最後更新：2026-12-17

## 進行中
- 階段 A 程式碼在分支 `claude/stage-a-foundation`，尚未合併 main。骨架已由帳號 B 實測通過。

## 下一步
1. 階段 B 資料表：部門、製程、職稱、職位、職級、員工任職；含「模板內容複製成公司設定」的步驟。
2. 完成後把資料表與 RPC 清單寫進這裡，讓帳號 B 接畫面。
3. 帳號 B 的 UI 修正（重複代碼的中文錯誤訊息、名稱與代碼的前端檢查）。

## 卡住／待確認
- 使用者需在 Supabase 後台手動開啟「外洩密碼保護」（Authentication 設定）；正式上線前也要重新打開信箱驗證。
- 測試帳號 hrsalary-test@example.com 與「測試公司」仍在資料庫，上線前要刪除。
- 薪資規則（項目、公式、加班、獎金、扣項）等使用者提供。
- In-Charge 與 Supervisor 是否不同職級待確認。

## 資料庫
已套用到 Supabase 的 migration（檔名版本號 = 資料庫版本號）：
- `20261217160607_stage_a_platform_foundation`
- `20261217163907_stage_a_security_hardening`
- 安全檢查剩餘警告為刻意保留：`create_tenant`、`is_tenant_member`、`has_tenant_role` 需開放給登入使用者（RLS 與建立公司依賴它們）。

## 各帳號分區
### 帳號 A
- 分支：`claude/stage-a-foundation`
- 工作範圍：資料庫、RLS、版本核准機制、薪資邏輯。
- 已完成（2026-12-17）：安全檢查修正與版本號對齊；已驗證稽核 trigger 與狀態跳轉防護在權限收回後仍正常。
- 目前：準備階段 B 資料表。
### 帳號 B
（填寫目前分支與正在做的事）
