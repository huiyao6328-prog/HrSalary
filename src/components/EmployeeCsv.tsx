"use client";

import { useEffect, useMemo, useState } from "react";
import { downloadCsv, parseCsv, toCsv } from "@/lib/csv";
import { dbErrorMessage } from "@/lib/errors";
import { useI18n } from "@/lib/i18n";
import { supabase } from "@/lib/supabase";
import { useTenant } from "@/lib/tenant";
import { Row } from "@/lib/useRows";

/** 員工 CSV 欄位（匯入與匯出共用，欄名固定為英文，第一列不要改） */
const COLS = [
  "employee_no", "last_name", "middle_name", "first_name", "english_name", "gender", "birth_date", "nationality", "national_id",
  "email", "personal_email", "mobile", "phone", "address", "registered_address", "emergency_name", "emergency_relation", "emergency_phone",
  "hire_date", "employment_type", "probation_end", "manager_no", "work_site_code", "shift_type",
] as const;
type Col = (typeof COLS)[number];

const LABEL: Record<Col, [string, string]> = {
  employee_no: ["員工編號", "Employee no."], last_name: ["姓", "Last name"], middle_name: ["中間名", "Middle name"], first_name: ["名", "First name"],
  english_name: ["英文姓名", "English name"], gender: ["性別", "Gender"], birth_date: ["出生日期", "Birth date"], nationality: ["國籍", "Nationality"],
  national_id: ["身分證／居留證號", "National ID"], email: ["公司 Email", "Work email"], personal_email: ["個人 Email", "Personal email"], mobile: ["手機", "Mobile"],
  phone: ["市話", "Phone"], address: ["通訊地址", "Mailing address"], registered_address: ["戶籍地址", "Registered address"], emergency_name: ["緊急聯絡人", "Emergency contact"],
  emergency_relation: ["關係", "Relation"], emergency_phone: ["緊急聯絡電話", "Emergency phone"], hire_date: ["到職日", "Hire date"], employment_type: ["僱用類型", "Employment type"],
  probation_end: ["試用期結束日", "Probation ends"], manager_no: ["直屬主管編號", "Manager no."], work_site_code: ["工作地點代碼", "Work site code"], shift_type: ["班別類型", "Shift type"],
};
const GROUPS: [string, string, Col[]][] = [
  ["身分", "Identity", ["employee_no", "last_name", "middle_name", "first_name", "english_name", "gender", "birth_date", "nationality", "national_id"]],
  ["聯絡", "Contact", ["email", "personal_email", "mobile", "phone", "address", "registered_address", "emergency_name", "emergency_relation", "emergency_phone"]],
  ["任職", "Employment", ["hire_date", "employment_type", "probation_end", "manager_no", "work_site_code", "shift_type"]],
];
const DATES: Col[] = ["birth_date", "hire_date", "probation_end"];
const ENUMS: Partial<Record<Col, Record<string, string>>> = {
  gender: { 男: "male", 女: "female", 其他: "other", male: "male", female: "female", other: "other" },
  employment_type: { 正職: "regular", 約聘: "contract", 臨時: "temp", 派遣: "dispatch", 實習: "intern", regular: "regular", contract: "contract", temp: "temp", dispatch: "dispatch", intern: "intern" },
  shift_type: { 日班: "day", 輪班: "rotating", day: "day", rotating: "rotating" },
};
const ZH_OUT: Partial<Record<Col, Record<string, string>>> = {
  gender: { male: "男", female: "女", other: "其他" },
  employment_type: { regular: "正職", contract: "約聘", temp: "臨時", dispatch: "派遣", intern: "實習" },
  shift_type: { day: "日班", rotating: "輪班" },
};
const dateOk = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s)) && new Date(s + "T00:00:00Z").toISOString().slice(0, 10) === s;

type Plan = { line: number; kind: "new" | "upd" | "err"; no: string; name: string; errs: string[]; changes: string[]; payload: Record<string, string | null> };

export default function EmployeeCsv({ employees, buildings, ready, onDone }: { employees: Row[]; buildings: Row[]; ready: boolean; onDone: () => Promise<void> }) {
  const tenant = useTenant();
  const { t } = useI18n();
  const [tab, setTab] = useState<"imp" | "exp">("imp");
  const [text, setText] = useState("");
  const [plan, setPlan] = useState<Plan[] | null>(null);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [scope, setScope] = useState<"all" | "active">("all");
  const [picked, setPicked] = useState<Set<Col>>(new Set(COLS.filter((c) => c !== "national_id")));
  const lbl = (c: Col) => t(...LABEL[c]);

  // 聯絡與個人資料在另外兩張表（只有擁有者／管理者／人資讀得到）
  const [extra, setExtra] = useState<Map<string, Row> | null>(null);
  const loadExtra = async () => {
    const [c, p] = await Promise.all([
      supabase.from("employee_contact").select("*").eq("tenant_id", tenant.id),
      supabase.from("employee_personal").select("*").eq("tenant_id", tenant.id),
    ]);
    if (c.error || p.error) return setMsg(dbErrorMessage((c.error ?? p.error)!));
    const m = new Map<string, Row>();
    for (const r of [...(c.data ?? []), ...(p.data ?? [])] as Row[]) m.set(r.employee_id, { ...(m.get(r.employee_id) ?? {}), ...r });
    setExtra(m);
  };
  useEffect(() => {
    loadExtra();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tenant.id]);

  const byNo = useMemo(() => new Map(employees.map((e) => [e.employee_no as string, e])), [employees]);

  function preview() {
    setMsg("");
    const rows = parseCsv(text);
    if (rows.length < 2) return setMsg(t("沒有資料列。第一列是欄名，下面才是資料。", "No data rows. The first row is the header."));
    const head = rows[0].map((h) => h.trim());
    const bad = head.filter((h) => !(COLS as readonly string[]).includes(h));
    if (bad.length) return setMsg(t(`不認得的欄名：${bad.join("、")}。請用範本的欄名。`, `Unknown columns: ${bad.join(", ")}. Use the template headers.`));
    if (!head.includes("employee_no")) return setMsg(t("缺少 employee_no 欄。", "The employee_no column is missing."));
    const fileNos = new Set(rows.slice(1).map((r) => (r[head.indexOf("employee_no")] ?? "").trim()));
    const seen = new Set<string>();
    const out: Plan[] = [];
    rows.slice(1).forEach((r, idx) => {
      const o: Partial<Record<Col, string>> = {};
      head.forEach((h, j) => {
        const v = (r[j] ?? "").trim().replace(/^'(?=[=+\-@])/, "");
        o[h as Col] = v;
      });
      const errs: string[] = [];
      const no = o.employee_no ?? "";
      if (!no) errs.push(t("員工編號空白", "Employee no. is empty"));
      else if (seen.has(no)) errs.push(t("員工編號在檔案內重複", "Employee no. repeated in the file"));
      seen.add(no);
      const old = byNo.get(no);
      const payload: Record<string, string | null> = { employee_no: no };
      for (const c of COLS) {
        if (c === "employee_no") continue;
        const raw = o[c];
        if (raw === undefined || raw === "") continue; // 空白：不蓋掉原本的資料
        if (raw === "-") {
          payload[c] = null;
          continue;
        }
        if (DATES.includes(c) && !dateOk(raw)) {
          errs.push(t(`${lbl(c)} 日期格式不對：${raw}（要 YYYY-MM-DD）`, `${lbl(c)}: bad date ${raw} (use YYYY-MM-DD)`));
          continue;
        }
        const en = ENUMS[c];
        if (en) {
          const v = en[raw] ?? en[raw.toLowerCase()];
          if (!v) {
            errs.push(t(`${lbl(c)} 不在清單內：${raw}`, `${lbl(c)}: not an allowed value: ${raw}`));
            continue;
          }
          payload[c] = v;
          continue;
        }
        if (c === "manager_no" && !byNo.has(raw) && !fileNos.has(raw)) errs.push(t(`直屬主管編號不存在：${raw}`, `Manager no. not found: ${raw}`));
        if (c === "manager_no" && raw === no) errs.push(t("直屬主管不能是自己", "A person cannot manage themselves"));
        if (c === "work_site_code" && !buildings.some((b) => b.code === raw)) errs.push(t(`工作地點代碼不存在：${raw}`, `Work site code not found: ${raw}`));
        payload[c] = raw;
      }
      if (!old && !payload.first_name) errs.push(t("新增員工一定要有「名」（first_name）", "A new employee needs first_name"));
      const changes: string[] = [];
      if (old) {
        for (const [k, v] of Object.entries(payload)) {
          if (k === "employee_no") continue;
          const cur = k === "manager_no" ? employees.find((e) => e.id === old.manager_employee_id)?.employee_no : k === "work_site_code" ? buildings.find((b) => b.id === old.work_building_id)?.code : k === "national_id" ? undefined : (extra?.get(old.id)?.[k] ?? old[k]);
          if (k === "national_id" || (cur ?? null) !== v) changes.push(lbl(k as Col));
        }
      }
      const name = [payload.last_name ?? old?.last_name, payload.first_name ?? old?.first_name].filter(Boolean).join("") || (old?.full_name as string) || "—";
      out.push({ line: idx + 2, kind: errs.length ? "err" : old ? "upd" : "new", no, name, errs, changes, payload });
    });
    setPlan(out);
  }

  const count = (k: Plan["kind"]) => plan?.filter((p) => p.kind === k).length ?? 0;

  async function commit() {
    if (!plan) return;
    const rows = plan.filter((p) => p.kind !== "err").map((p) => p.payload);
    if (!rows.length) return;
    setBusy(true);
    setMsg("");
    const { data, error } = await supabase.rpc("import_employees", { p_tenant: tenant.id, p_rows: rows });
    setBusy(false);
    if (error) return setMsg(dbErrorMessage(error));
    const res = data as { inserted: number; updated: number };
    setMsg(t(`已匯入：新增 ${res.inserted} 人、更新 ${res.updated} 人。這次匯入已留下紀錄。`, `Imported: ${res.inserted} added, ${res.updated} updated. The import has been logged.`));
    setPlan(null);
    setText("");
    await Promise.all([onDone(), loadExtra()]);
  }

  async function exportCsv() {
    setBusy(true);
    setMsg("");
    const cols = COLS.filter((c) => picked.has(c));
    let nids = new Map<string, string>();
    if (picked.has("national_id")) {
      const { data, error } = await supabase.from("employee_private").select("employee_id, national_id").eq("tenant_id", tenant.id);
      if (error) {
        setBusy(false);
        return setMsg(dbErrorMessage(error));
      }
      nids = new Map((data ?? []).map((r) => [r.employee_id as string, (r.national_id as string) ?? ""]));
    }
    const list = employees.filter((e) => scope === "all" || e.status === "active");
    const cell = (e: Row, c: Col): string => {
      if (c === "national_id") return nids.get(e.id) ?? "";
      if (c === "manager_no") return employees.find((x) => x.id === e.manager_employee_id)?.employee_no ?? "";
      if (c === "work_site_code") return buildings.find((b) => b.id === e.work_building_id)?.code ?? "";
      const v = (extra?.get(e.id)?.[c] ?? e[c]) as string | null;
      return ZH_OUT[c]?.[v ?? ""] ?? v ?? "";
    };
    const { error: logErr } = await supabase.rpc("log_data_export", { p_tenant: tenant.id, p_entity: "employees", p_rows: list.length, p_columns: cols });
    if (logErr) {
      setBusy(false);
      return setMsg(dbErrorMessage(logErr));
    }
    downloadCsv(`employees_${new Date().toISOString().slice(0, 10)}.csv`, toCsv([...cols], list.map((e) => cols.map((c) => cell(e, c)))));
    setBusy(false);
    setMsg(t(`已匯出 ${list.length} 人、${cols.length} 個欄位（匯出紀錄已寫入${picked.has("national_id") ? "，含敏感欄位" : ""}）。`, `Exported ${list.length} people, ${cols.length} columns (logged${picked.has("national_id") ? ", includes sensitive data" : ""}).`));
  }

  const toggle = (c: Col) =>
    setPicked((p) => {
      const n = new Set(p);
      if (n.has(c)) n.delete(c);
      else n.add(c);
      return n;
    });

  return (
    <div className="card" style={{ margin: "12px 0" }}>
      <div className="actions">
        <button className={tab === "imp" ? "primary" : ""} onClick={() => setTab("imp")}>{t("匯入 CSV", "Import CSV")}</button>
        <button className={tab === "exp" ? "primary" : ""} onClick={() => setTab("exp")}>{t("匯出 CSV", "Export CSV")}</button>
      </div>
      {msg && <p className={msg.startsWith("已") || msg.startsWith("Imp") || msg.startsWith("Exp") ? "muted" : "error"} style={{ marginTop: 8 }}>{msg}</p>}

      {tab === "imp" && (
        <>
          <p className="muted">
            {t(
              "用員工編號判斷：編號已存在 = 更新，不存在 = 新增。空白欄位不會蓋掉原本的資料，要清空請填「-」。日期用 YYYY-MM-DD。直屬主管填主管的員工編號，工作地點填廠房代碼。整批同一次寫入，任何一列出錯，整批退回。部門與職位請到各人的「明細」設定任職。",
              "Matched by employee no.: existing = update, otherwise add. Blank cells keep the current value; use \"-\" to clear. Dates are YYYY-MM-DD. Manager = manager's employee no.; work site = building code. The whole batch is written at once; any failure rolls everything back. Positions are set in each person's Details."
            )}
          </p>
          <div className="actions" style={{ margin: "10px 0" }}>
            <button onClick={() => downloadCsv("employees_template.csv", toCsv([...COLS], []) + "\r\n")}>{t("下載範本", "Download template")}</button>
            <label className="muted">
              {t("選擇 CSV 檔", "Choose a CSV file")}{" "}
              <input
                type="file"
                accept=".csv,text/csv"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (!f) return;
                  f.text().then((x) => {
                    setText(x);
                    setPlan(null);
                  });
                }}
              />
            </label>
          </div>
          <textarea
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setPlan(null);
            }}
            rows={5}
            style={{ width: "100%", fontFamily: "ui-monospace, Menlo, monospace", fontSize: 12, marginTop: 8 }}
            placeholder={t("也可以直接把 CSV 內容貼在這裡", "Or paste the CSV content here")}
            aria-label="CSV"
            spellCheck={false}
          />
          <div className="actions" style={{ marginTop: 10 }}>
            <button className="primary" disabled={!text.trim() || busy || !ready || !extra} onClick={preview}>{ready && extra ? t("預覽", "Preview") : t("員工資料載入中…", "Loading employees…")}</button>
          </div>
          {plan && (
            <>
              <h3>{t("預覽結果", "Preview")}</h3>
              <p>
                <b style={{ color: "var(--primary)" }}>{count("new")}</b> {t("新增", "new")}　<b>{count("upd")}</b> {t("更新", "updates")}　<b style={{ color: "#cf222e" }}>{count("err")}</b> {t("錯誤（略過）", "errors (skipped)")}
              </p>
              <div style={{ overflowX: "auto" }}>
                <table>
                  <thead>
                    <tr><th>{t("列", "Row")}</th><th>{t("結果", "Result")}</th><th>{t("員工編號", "No.")}</th><th>{t("姓名", "Name")}</th><th>{t("說明", "Notes")}</th></tr>
                  </thead>
                  <tbody>
                    {plan.map((p) => (
                      <tr key={p.line}>
                        <td>{p.line}</td>
                        <td><span className={`badge ${p.kind === "err" ? "warn" : p.kind === "upd" ? "info" : ""}`}>{p.kind === "new" ? t("新增", "New") : p.kind === "upd" ? t("更新", "Update") : t("錯誤", "Error")}</span></td>
                        <td>{p.no || "—"}</td>
                        <td>{p.name}</td>
                        <td>{p.errs.length ? <span className="error">{p.errs.join("；")}</span> : p.kind === "upd" ? (p.changes.length ? t(`會改：${p.changes.join("、")}`, `Changes: ${p.changes.join(", ")}`) : t("沒有變動", "No change")) : t("新員工", "New employee")}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="actions" style={{ marginTop: 10 }}>
                <button className="primary" disabled={busy || count("new") + count("upd") === 0} onClick={commit}>
                  {t("確認匯入（錯誤的列會略過）", "Confirm import (error rows are skipped)")}
                </button>
                <button onClick={() => setPlan(null)}>{t("取消", "Cancel")}</button>
              </div>
            </>
          )}
        </>
      )}

      {tab === "exp" && (
        <>
          <div className="actions">
            <label className="muted">
              {t("範圍", "Scope")}{" "}
              <select value={scope} onChange={(e) => setScope(e.target.value as "all" | "active")}>
                <option value="all">{t("全部員工", "All employees")}</option>
                <option value="active">{t("只有在職", "Active only")}</option>
              </select>
            </label>
            <button onClick={() => setPicked(new Set(COLS))}>{t("全選", "All")}</button>
            <button onClick={() => setPicked(new Set())}>{t("全不選", "None")}</button>
          </div>
          {GROUPS.map(([zh, en, cs]) => (
            <div key={zh}>
              <h3>{t(zh, en)}</h3>
              <div style={{ display: "flex", flexWrap: "wrap", gap: "4px 16px" }}>
                {cs.map((c) => (
                  <label key={c} style={{ display: "flex", gap: 6, alignItems: "center" }}>
                    <input type="checkbox" checked={picked.has(c)} onChange={() => toggle(c)} /> {lbl(c)}
                    {c === "national_id" && <span className="badge warn">{t("敏感", "Sensitive")}</span>}
                  </label>
                ))}
              </div>
            </div>
          ))}
          <div className="actions">
            <button className="primary" disabled={busy || picked.size === 0} onClick={exportCsv}>{t("下載 CSV", "Download CSV")}</button>
          </div>
          <p className="muted">{t("匯出會留下紀錄（誰、何時、幾筆、哪些欄位；含身分證時另外標記）。", "Exports are logged (who, when, how many, which columns; sensitive data is flagged).")}</p>
        </>
      )}
    </div>
  );
}
