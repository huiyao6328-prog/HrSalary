# 開工規則（每次必讀）

1. 開工前先 `git pull`，再依序讀：
   - `docs/handoff/00_CORE.md`（核心記憶，長期不變）
   - `docs/handoff/01_STATUS.md`（目前狀態，只有最新進度）
   - `docs/handoff/02_DECISIONS.md`（重要決策與原因）
2. 不要只依賴上一個 Session 的對話記憶；以這三份文件為準。
3. 收工前：更新 `01_STATUS.md`（完成的事直接刪掉）、必要時追加 `02_DECISIONS.md`，並把分支推上去。
4. 兩個帳號同時使用：每個帳號各用自己的分支，STATUS 只改自己那一區。
5. 資料庫變更一律寫成 `supabase/migrations/` 的檔案，並在 STATUS 記下已套用的版本。
6. 回覆與說明文字使用繁體中文。
