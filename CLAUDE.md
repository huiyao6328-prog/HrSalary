# 開工規則（每次必讀）

1. 開工前先 `git pull`，再依序讀：
   - `docs/handoff/00_CORE.md`（核心記憶，長期不變）
   - `docs/handoff/01_STATUS.md`（目前狀態，只有最新進度）
   - `docs/handoff/02_DECISIONS.md`（重要決策與原因）
2. 不要只依賴上一個 Session 的對話記憶；以這三份文件為準。
3. 收工前：更新 `01_STATUS.md`（完成的事直接刪掉）、必要時追加 `02_DECISIONS.md`，並把分支推上去。
4. 兩個帳號同時使用：每個帳號各用自己的分支，STATUS 只改自己那一區。
5. 資料庫變更一律寫成 `supabase/migrations/` 的檔案，並在 `docs/DATABASE.md` 記下已套用的版本。
6. 回覆與說明文字使用繁體中文。
7. 開工：讀完文件後，先檢查實際程式碼與文件是否一致，再開始改。
8. 收工交接只記「今天的變化」：已解決的問題從 STATUS 刪除，不要重述整個專案；資料庫變更寫 `docs/DATABASE.md`，永久決策寫 `02_DECISIONS.md`，里程碑才寫 `docs/CHANGELOG.md`；同一件事只放一處。`01_STATUS.md` 控制在一頁。
9. 收工前：確認實際程式碼變更與測試結果、下一步具體可執行，另一個 Session 不用再問就能接手。
