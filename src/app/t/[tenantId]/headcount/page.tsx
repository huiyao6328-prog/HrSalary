"use client";

import { ReactNode, useState } from "react";
import { holdersByPosition } from "@/lib/assign";
import { staffingLines } from "@/lib/equipment";
import { ZoomBox } from "@/components/ZoomBox";
import { useI18n } from "@/lib/i18n";
import { useTenant } from "@/lib/tenant";
import { Row, today, useRows } from "@/lib/useRows";

type TreeNode = { id: string; title: string; sub: string; level: 1 | 2 | 3; lines: ReactNode[]; kids: TreeNode[] };

/** 「編制 N／現有 M」，現有不足或超過時標出缺額 */
function Hc({ label, budget, actual }: { label: string; budget: number; actual: number }) {
  const { t } = useI18n();
  return (
    <>
      {label} {t("編制", "Budget")} <b className="hc-num">{budget}</b>／{t("現有", "Actual")} <b className="hc-num">{actual}</b>
      {actual < budget && <span className="hc-warn">{t(`缺 ${budget - actual}`, `short ${budget - actual}`)}</span>}
      {actual > budget && <span className="hc-warn">{t(`超編 ${actual - budget}`, `over ${actual - budget}`)}</span>}
    </>
  );
}

export default function HeadcountPage() {
  const tenant = useTenant();
  const { t, nameOf } = useI18n();
  const [on, setOn] = useState(today());
  const [dir, setDir] = useState<"v" | "h">("v");

  const depts = useRows("departments", tenant.id, [{ column: "sort_order" }, { column: "code" }]);
  const positions = useRows("job_positions", tenant.id, [{ column: "code" }]);
  const titles = useRows("job_titles", tenant.id);
  const procs = useRows("processes", tenant.id);
  const assignments = useRows("employee_assignments", tenant.id);
  const employees = useRows("employees", tenant.id);
  const equipment = useRows("equipment", tenant.id);
  const cells = useRows("work_cells", tenant.id);
  const all = [depts, positions, titles, procs, assignments, employees, equipment, cells];
  const loadError = all.map((x) => x.error).find(Boolean);
  if (all.some((x) => x.loading)) return <p className="muted">{t("載入中…", "Loading…")}</p>;

  const holders = holdersByPosition(assignments.rows, employees.rows, on);
  const filled = (p: Row) => holders.get(p.id)?.filter((h) => h.primary).length ?? 0;
  const activePos = positions.rows.filter((p) => p.is_active);
  const lines = staffingLines(equipment.rows, cells.rows);
  const nameOfId = (rows: Row[], id: string | null) => {
    const r = rows.find((x) => x.id === id);
    return r ? nameOf(r) : "—";
  };

  const deptNode = (deptId: string | null, title: string, sub: string): TreeNode => {
    const ps = activePos.filter((p) => (p.department_id ?? null) === deptId);
    const byTitle = new Map<string, Row[]>();
    for (const p of ps) byTitle.set(p.job_title_id ?? "", [...(byTitle.get(p.job_title_id ?? "") ?? []), p]);
    const titleNodes: TreeNode[] = [...byTitle.entries()].map(([tid, rows]) => {
      const b = rows.reduce((s, p) => s + (p.headcount ?? 0), 0);
      const a = rows.reduce((s, p) => s + filled(p), 0);
      return {
        id: `${deptId}-${tid}`,
        title: tid ? nameOfId(titles.rows, tid) : t("未設職稱", "No job title"),
        sub: t(`${rows.length} 個職位`, `${rows.length} positions`),
        level: 3,
        lines: [<Hc key="hc" label={t("人數", "People")} budget={b} actual={a} />],
        kids: [],
      };
    });
    const machineNodes: TreeNode[] = lines
      .filter((l) => (l.departmentId ?? null) === deptId)
      .map((l) => ({
        id: `m-${l.key}`,
        title: l.cellId ? nameOfId(cells.rows, l.cellId) : l.processId ? nameOfId(procs.rows, l.processId) : t("未分類機械", "Unclassified"),
        sub: l.cellId ? t("作業單元", "Work cell") : t("機械", "Machines"),
        level: 3 as const,
        lines: [
          <span key="c">
            {t("共", "")} <b className="hc-num">{l.machineCount}</b> {t("台：", "machines: ")}
            {l.codes.join(t("、", ", "))}
          </span>,
          <span key="o">
            {t("操作員", "Operators")} <b className="hc-num">{l.operators}</b>
            {t(" 人・幫手 ", " · helpers ")}
            <b className="hc-num">{l.helpers}</b>
            {t(" 人", "")}
          </span>,
          <span key="s">
            {t("建議編制", "Suggested")} <b className="hc-num">{l.total}</b> {t("人", "")}
          </span>,
        ],
        kids: [],
      }));
    const b = ps.reduce((s, p) => s + (p.headcount ?? 0), 0);
    const a = ps.reduce((s, p) => s + filled(p), 0);
    const machineTotal = lines.filter((l) => (l.departmentId ?? null) === deptId).reduce((s, l) => s + l.total, 0);
    const dl: ReactNode[] = [<Hc key="hc" label={t("部門合計", "Department")} budget={b} actual={a} />];
    if (machineNodes.length > 0)
      dl.push(
        <span key="m">
          {t("機械建議人力", "Machine staffing")} <b className="hc-num">{machineTotal}</b> {t("人", "")}
        </span>
      );
    return { id: `d-${deptId}`, title, sub, level: 2, lines: dl, kids: [...titleNodes, ...machineNodes] };
  };

  // 已停用的部門若仍有在用的職位或機械，也要列出，避免人數與機械在圖上消失
  const deptNodes = depts.rows
    .map((d) => deptNode(d.id, nameOf(d), d.is_active ? d.code : `${d.code}${t("（已停用）", " (inactive)")}`))
    .filter((n) => n.kids.length > 0);
  if (activePos.some((p) => !p.department_id) || lines.some((l) => !l.departmentId))
    deptNodes.push(deptNode(null, t("未指定部門", "No department"), "—"));
  const totalB = activePos.reduce((s, p) => s + (p.headcount ?? 0), 0);
  const totalA = activePos.reduce((s, p) => s + filled(p), 0);
  const root: TreeNode = {
    id: "root",
    title: tenant.name,
    sub: t("公司", "Company"),
    level: 1,
    lines: [<Hc key="hc" label={t("全公司", "Company")} budget={totalB} actual={totalA} />],
    kids: deptNodes,
  };

  function Card({ n }: { n: TreeNode }) {
    return (
      <div className="hc-card">
        <div className={`hc-head lvl-${n.level}`}>
          <div className="hc-title">{n.title}</div>
          <div className="hc-sub">{n.sub}</div>
        </div>
        <div className="hc-body">
          {n.lines.map((l, i) => (
            <div key={i}>{l}</div>
          ))}
        </div>
      </div>
    );
  }
  function Branch({ n, top }: { n: TreeNode; top?: boolean }) {
    return (
      <div className={`hc-branch ${top ? "top" : ""}`}>
        {!top && <span className="hc-conn" />}
        <Card n={n} />
        {n.kids.length > 0 && <span className="hc-stub" />}
        {n.kids.length > 0 && (
          <div className="hc-kids">
            {n.kids.map((k) => (
              <Branch key={k.id} n={k} />
            ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <>
      <h1>{t("部門人數圖", "Headcount chart")}</h1>
      <p className="muted">
        {t(
          "只看部門、職稱和人數。每個節點同時顯示「編制」（職位頁設定的編制數）與「現有」（基準日在職的主要任職人數），現有少於編制時標出缺額。部門下有機械的，同類型機械合併成一個節點，顯示台數、機台代碼與建議人力（建議編制，不計入編制合計）。",
          "Departments, job titles and headcount only. Each node shows budget (from Positions) and actual (primary assignments on the date) and flags shortfalls. Machines are grouped by type under their department with a suggested staffing figure (not included in the budget totals)."
        )}
      </p>
      {loadError && <p className="error">{loadError}</p>}
      <div className="toolbar">
        <label className="muted">
          {t("基準日", "As of")} <input type="date" value={on} onChange={(e) => e.target.value && setOn(e.target.value)} />
        </label>
        <div className="seg" role="group" aria-label={t("排列方向", "Layout")}>
          <button aria-pressed={dir === "v"} className={dir === "v" ? "primary" : ""} onClick={() => setDir("v")}>
            {t("垂直排列", "Vertical")}
          </button>
          <button aria-pressed={dir === "h"} className={dir === "h" ? "primary" : ""} onClick={() => setDir("h")}>
            {t("水平排列", "Horizontal")}
          </button>
        </div>
      </div>
      <ZoomBox>
        <div className={`hc ${dir}`}>
          <Branch n={root} top />
        </div>
      </ZoomBox>
    </>
  );
}
