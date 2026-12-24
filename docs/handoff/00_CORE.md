# 核心記憶（只寫一次，長期使用；改動要慎重）

## 專案目標
Company Operating & HR Governance System：把公司制度（組織、職責、職級、能力、績效、薪資）變成可設定、可修改、可追蹤、可執行的系統變數，不寫死在程式碼。SaaS，多公司。

## 架構原則
- 三層：Industry Template → Company Configuration → Operational Execution。模板不是公司制度；核准後的公司設定才生效；執行模組只用有效版本。
- 多租戶：單一資料庫，業務表都有 `tenant_id`，以 Supabase RLS 隔離。
- 所有制度與規則帶版本：`version`、`status`（draft→pending→approved→active→archived）、`effective_from/to`、核准人。核准後內容不可改，只能新增版本。
- 新版本不得回溯改寫已結算的薪資、績效紀錄。
- 薪資規則資料化（薪資項目、公式存資料庫），結算時保存當時規則版本快照。
- 不寫死：部門、製程、職稱、職級、薪資規則、KPI 權重等。

## 技術
Next.js + TypeScript、Supabase（PostgreSQL、Auth、RLS）、Vercel、GitHub。
Supabase 專案：HrSalary，ID `lhqddmtnkrfsuskcethg`，區域 ap-southeast-1。
來源規劃文件：repo 根目錄的 V2 規劃 docx。

## MVP 範圍
階段 A 平台基礎 → B 組織職務 → C 制度變數 → D 薪資引擎。（原本設備、OEE、能源不在 MVP；2026-12-24 起使用者指示納入機械設備、班表、電費、表格，見 DECISIONS。OEE 仍未做。）

## 兩個帳號協作規則
- 每個帳號一條分支，命名 `claude/acct-a-*`、`claude/acct-b-*`。
- 開工先 pull；STATUS 分區書寫；DECISIONS 只追加並署名。

## 文件分工（同一件事只放一處）
- 資料庫介面、migration 清單 → `docs/DATABASE.md`
- 系統架構 → `docs/architecture.md`
- 目前進度、待辦、已知問題 → `docs/handoff/01_STATUS.md`（一頁為限）
- 決策與原因 → `docs/handoff/02_DECISIONS.md`（只追加）
- 重要歷史 → `docs/CHANGELOG.md`
