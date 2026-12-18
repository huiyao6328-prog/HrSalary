"use client";

import Link from "next/link";
import { useState } from "react";
import { holdersByPosition } from "@/lib/assign";
import { resolveGrade } from "@/lib/competency";
import { useI18n } from "@/lib/i18n";
import { useTenant } from "@/lib/tenant";
import { Row, codeName, today, useRows } from "@/lib/useRows";

export default function OrgChartPage() {
  const tenant = useTenant();
  const { t, nameOf } = useI18n();
  const [on, setOn] = useState(today());
  const [dept, setDept] = useState("");
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());

  const positions = useRows("job_positions", tenant.id, [{ column: "code" }]);
  const depts = useRows("departments", tenant.id, [{ column: "sort_order" }, { column: "code" }]);
  const procs = useRows("processes", tenant.id);
  const grades = useRows("job_grades", tenant.id, [{ column: "version", ascending: false }]);
  const assignments = useRows("employee_assignments", tenant.id);
  const employees = useRows("employees", tenant.id);
  const all = [positions, depts, procs, grades, assignments, employees];
  const loadError = all.map((x) => x.error).find(Boolean);
  const base = `/t/${tenant.id}`;

  if (all.some((x) => x.loading)) return <p className="muted">{t("載入中…", "Loading…")}</p>;

  const active = positions.rows.filter((p) => p.is_active);
  const holders = holdersByPosition(assignments.rows, employees.rows, on);
  const byId = new Map(active.map((p) => [p.id, p]));
  // 上級不存在或已停用的職位視為最上層
  const children = new Map<string, Row[]>();
  const roots: Row[] = [];
  for (const p of active) {
    const parent = p.reports_to_position_id && byId.get(p.reports_to_position_id);
    if (parent) children.set(parent.id, [...(children.get(parent.id) ?? []), p]);
    else roots.push(p);
  }

  // 部門篩選：保留該部門的職位，以及通往它們的上級鏈
  const keep = new Set<string>();
  if (dept) {
    for (const p of active.filter((x) => x.department_id === dept)) {
      let cur: Row | undefined = p;
      const seen = new Set<string>();
      while (cur && !seen.has(cur.id)) {
        keep.add(cur.id);
        seen.add(cur.id);
        cur = cur.reports_to_position_id ? byId.get(cur.reports_to_position_id) : undefined;
      }
    }
  }
  const visible = (p: Row) => !dept || keep.has(p.id);

  const totalHeadcount = active.reduce((s, p) => s + (p.headcount ?? 0), 0);
  const filled = active.reduce((s, p) => s + (holders.get(p.id)?.filter((h) => h.primary).length ?? 0), 0);
  const vacantPositions = active.filter((p) => (holders.get(p.id)?.filter((h) => h.primary).length ?? 0) < (p.headcount ?? 0)).length;
  const label = (rows: Row[], id: string | null) => {
    const r = rows.find((x) => x.id === id);
    return r ? nameOf(r) : null;
  };

  function toggle(id: string) {
    setCollapsed((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  }

  function Node({ p, path }: { p: Row; path: Set<string> }) {
    const hs = holders.get(p.id) ?? [];
    const primaryCount = hs.filter((h) => h.primary).length;
    const hc = p.headcount ?? 0;
    const state = primaryCount > hc ? "over" : primaryCount < hc ? "vacant" : "";
    const grade = resolveGrade(grades.rows, p.job_grade_id, on);
    const kids = (children.get(p.id) ?? []).filter((c) => visible(c) && !path.has(c.id));
    const isCollapsed = collapsed.has(p.id);
    const where = [label(depts.rows, p.department_id), label(procs.rows, p.process_id)].filter(Boolean).join(" ・ ");
    return (
      <li>
        <div className={`org-node ${state}`}>
          <div className="head">
            <b>
              {p.code} {nameOf(p)}
            </b>
            <span
              className={`badge ${state === "over" ? "bad" : state === "vacant" ? "warn" : "ok"}`}
              title={t("在職（主要任職）／編制", "Filled (primary) / headcount")}
            >
              {primaryCount}/{hc}
            </span>
          </div>
          <div className="muted">
            {where || t("未指定部門", "No department")}
            {" ・ "}
            {grade ? (
              grade.code
            ) : p.job_grade_id ? (
              <span title={t("基準日沒有生效的職級版本", "No grade version in effect")}>{t("職級未生效", "Grade not in effect")}</span>
            ) : (
              t("未設職級", "No grade")
            )}
          </div>
          <div className="holders">
            {hs.length === 0 ? (
              <span className="muted">{t("（出缺）", "(vacant)")}</span>
            ) : (
              hs.map(({ employee, primary }, i) => (
                <span key={employee.id + String(primary)}>
                  {i > 0 && t("、", ", ")}
                  <Link href={`${base}/employees/${employee.id}`}>{employee.full_name}</Link>
                  {!primary && <span className="muted">{t("（兼）", " (secondary)")}</span>}
                </span>
              ))
            )}
          </div>
          {kids.length > 0 && (
            <button className="toggle" onClick={() => toggle(p.id)}>
              {isCollapsed ? t(`展開 ${kids.length} 個下屬職位`, `Show ${kids.length} reports`) : t("收合", "Collapse")}
            </button>
          )}
        </div>
        {kids.length > 0 && !isCollapsed && (
          <ul>
            {kids.map((c) => (
              <Node key={c.id} p={c} path={new Set([...path, p.id])} />
            ))}
          </ul>
        )}
      </li>
    );
  }

  return (
    <>
      <h1>{t("組織圖", "Org chart")}</h1>
      <p className="muted">
        {t(
          "依職位的「直屬上級」畫出匯報關係，顯示基準日的在職者。數字為「主要任職人數／編制」：黃色出缺、紅色超編。修改請到「職位」與「員工與任職」。",
          "Built from each position's reporting line, showing who holds it on the selected date. Numbers are primary holders / headcount: yellow means vacant, red means over headcount. Edit on the Positions and Employees pages."
        )}
      </p>
      {loadError && <p className="error">{loadError}</p>}
      <div className="toolbar">
        <label>
          {t("基準日", "As of")} <input type="date" value={on} onChange={(e) => e.target.value && setOn(e.target.value)} />
        </label>
        <label>
          {t("部門", "Department")}{" "}
          <select value={dept} onChange={(e) => setDept(e.target.value)}>
            <option value="">{t("全部", "All")}</option>
            {depts.rows
              .filter((d) => d.is_active)
              .map((d) => (
                <option key={d.id} value={d.id}>
                  {codeName(d)}
                </option>
              ))}
          </select>
        </label>
        {collapsed.size > 0 && <button onClick={() => setCollapsed(new Set())}>{t("全部展開", "Expand all")}</button>}
      </div>
      <div className="stats">
        <div className="stat">
          <span className="muted">{t("使用中的職位", "Active positions")}</span>
          <b>{active.length}</b>
        </div>
        <div className="stat">
          <span className="muted">{t("在職／編制", "Filled / headcount")}</span>
          <b>
            {filled}/{totalHeadcount}
          </b>
        </div>
        <div className="stat">
          <span className="muted">{t("有出缺的職位", "Positions with vacancies")}</span>
          <b>{vacantPositions}</b>
        </div>
      </div>
      {active.length === 0 ? (
        <p className="muted">
          {t("還沒有使用中的職位。", "No active positions yet.")} <Link href={`${base}/positions`}>{t("到職位新增", "Add positions")}</Link>
        </p>
      ) : dept && keep.size === 0 ? (
        <p className="muted">{t("這個部門沒有使用中的職位。", "This department has no active positions.")}</p>
      ) : (
        <ul className="org" style={{ marginTop: 16 }}>
          {roots.filter(visible).map((p) => (
            <Node key={p.id} p={p} path={new Set()} />
          ))}
        </ul>
      )}
    </>
  );
}
