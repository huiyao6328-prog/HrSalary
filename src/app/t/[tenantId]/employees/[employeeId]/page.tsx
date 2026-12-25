"use client";

import { GridTable, GridTh, useGrid } from "@/components/DataGrid";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ReactNode, useState } from "react";
import { isCurrent } from "@/lib/assign";
import { gapState, resolveGrade } from "@/lib/competency";
import { useI18n } from "@/lib/i18n";
import { versionLabel } from "@/lib/status";
import { useTenant } from "@/lib/tenant";
import { Row, codeName, today, useRows } from "@/lib/useRows";

/** 員工個人頁：唯讀彙整，修改請到各自的畫面 */
export default function EmployeeProfilePage() {
  const tenant = useTenant();
  const { t, nameOf } = useI18n();
  const { employeeId } = useParams<{ employeeId: string }>();
  const [on, setOn] = useState(today());

  const employees = useRows("employees", tenant.id);
  const assignments = useRows("employee_assignments", tenant.id, [{ column: "effective_from", ascending: false }]);
  const positions = useRows("job_positions", tenant.id);
  const depts = useRows("departments", tenant.id);
  const procs = useRows("processes", tenant.id);
  const grades = useRows("job_grades", tenant.id, [{ column: "version", ascending: false }]);
  const procAssign = useRows("process_assignments", tenant.id, [{ column: "effective_from", ascending: false }]);
  const comps = useRows("competencies", tenant.id);
  const posReq = useRows("position_competencies", tenant.id);
  const empComp = useRows("employee_competencies", tenant.id, [{ column: "assessed_on", ascending: false }]);
  const kpiDefs = useRows("kpi_definitions", tenant.id);
  const posKpis = useRows("position_kpis", tenant.id);
  const resp = useRows("responsibilities", tenant.id, [{ column: "code" }]);
  const posResp = useRows("position_responsibilities", tenant.id);

  const all = [employees, assignments, positions, depts, procs, grades, procAssign, comps, posReq, empComp, kpiDefs, posKpis, resp, posResp];
  const loading = all.some((x) => x.loading);
  const loadError = all.map((x) => x.error).find(Boolean);
  const g1 = useGrid();
  const g2 = useGrid();
  const g3 = useGrid();
  const base = `/t/${tenant.id}`;

  const e = employees.rows.find((x) => x.id === employeeId);
  if (loading) return <p className="muted">{t("載入中…", "Loading…")}</p>;
  if (!e)
    return (
      <>
        {loadError && <p className="error">{loadError}</p>}
        <p className="error">{t("找不到這位員工，可能已被刪除或不屬於本公司。", "Employee not found. It may have been removed or belong to another company.")}</p>
        <Link href={`${base}/employees`}>{t("← 回到員工列表", "← Back to employees")}</Link>
      </>
    );

  const byId = (rows: Row[], id: string | null) => rows.find((x) => x.id === id);
  const label = (rows: Row[], id: string | null) => {
    const r = byId(rows, id);
    return r ? codeName(r) : "—";
  };
  const mine = assignments.rows.filter((a) => a.employee_id === e.id);
  const current = mine.filter((a) => isCurrent(a, on));
  const primary = current.find((a) => a.is_primary);
  const primaryPos = primary && byId(positions.rows, primary.position_id);
  const currentPosIds = current.map((a) => a.position_id);
  const grade = primaryPos && resolveGrade(grades.rows, primaryPos.job_grade_id, on);

  const stateBadge = (a: Row) =>
    a.effective_from > on ? (
      <span className="badge info">{t("未來生效", "Upcoming")}</span>
    ) : isCurrent(a, on) ? (
      <span className="badge ok">{t("任職中", "Current")}</span>
    ) : (
      <span className="badge">{t("已結束", "Ended")}</span>
    );

  // 能力：目前主要職位的要求
  const reqs = primary ? posReq.rows.filter((q) => q.position_id === primary.position_id) : [];
  const gaps = reqs.map((q) => ({ q, ...gapState(empComp.rows, e.id, q.competency_id, q.required_level, on) }));
  const history = empComp.rows.filter((c) => c.employee_id === e.id);

  // KPI 與職責：所有目前任職的職位
  const kpis = posKpis.rows.filter((k) => currentPosIds.includes(k.position_id) && isCurrent(k, on));
  const raci = posResp.rows.filter((r) => currentPosIds.includes(r.position_id));
  const RACI_LABEL: Record<string, string> = {
    R: t("R 執行", "R Responsible"),
    A: t("A 當責", "A Accountable"),
    C: t("C 諮詢", "C Consulted"),
    I: t("I 告知", "I Informed"),
  };
  const ROLE_LABEL: Record<string, string> = { in_charge: t("負責人（In-Charge）", "In-charge"), deputy: t("代理人", "Deputy") };
  const FREQ: Record<string, string> = { monthly: t("每月", "Monthly"), quarterly: t("每季", "Quarterly"), semiannual: t("每半年", "Semi-annual"), annual: t("每年", "Annual") };

  const gapBadge = (s: string) =>
    s === "ok" ? (
      <span className="badge ok">{t("達標", "Meets")}</span>
    ) : s === "short" ? (
      <span className="badge bad">{t("不足", "Below")}</span>
    ) : s === "expired" ? (
      <span className="badge warn">{t("評定已過期", "Expired")}</span>
    ) : (
      <span className="badge warn">{t("未評定", "Not assessed")}</span>
    );

  return (
    <>
      <p>
        <Link href={`${base}/employees`}>{t("← 回到員工列表", "← Back to employees")}</Link>
      </p>
      <h1>
        {e.employee_no} {e.full_name}{" "}
        {e.status === "active" ? <span className="badge ok">{t("在職", "Employed")}</span> : <span className="badge">{t("離職", "Left")}</span>}
      </h1>
      <p className="muted">
        {t("這頁只供查看；要修改請到「員工與任職」「能力」「職責」「KPI」等畫面。", "This page is read-only; make changes on the Employees, Competencies, Responsibilities and KPI pages.")}
      </p>
      {loadError && <p className="error">{loadError}</p>}
      <div className="toolbar">
        <label>
          {t("基準日", "As of")} <input type="date" value={on} onChange={(x) => x.target.value && setOn(x.target.value)} />
        </label>
        {on !== today() && <button onClick={() => setOn(today())}>{t("回到今天", "Today")}</button>}
      </div>

      <div className="stats">
        <Stat label={t("到職日", "Hire date")} value={e.hire_date ?? "—"} />
        <Stat label={t("主要職位", "Primary position")} value={primaryPos ? codeName(primaryPos) : t("未任職", "Unassigned")} />
        <Stat label={t("部門", "Department")} value={primaryPos ? label(depts.rows, primaryPos.department_id) : "—"} />
        <Stat label={t("製程", "Process")} value={primaryPos ? label(procs.rows, primaryPos.process_id) : "—"} />
        <Stat
          label={t("職級（基準日生效版本）", "Grade (version in effect)")}
          value={
            grade ? (
              `${grade.code} ${nameOf(grade)}・${versionLabel(grade.version)}`
            ) : primaryPos?.job_grade_id ? (
              <span className="badge warn">{t("基準日尚無適用版本", "No version in effect")}</span>
            ) : (
              "—"
            )
          }
        />
      </div>

      <Section title={t("任職歷程", "Assignment history")} link={`${base}/employees`} linkText={t("到員工與任職修改", "Edit in Employees")}>
        <GridTable grid={g1}>
          <thead>
            <tr>
              <GridTh grid={g1} id="position">{t("職位", "Position")}</GridTh>
              <GridTh grid={g1} id="type">{t("類型", "Type")}</GridTh>
              <GridTh grid={g1} id="from">{t("生效日", "From")}</GridTh>
              <GridTh grid={g1} id="to">{t("結束日", "To")}</GridTh>
              <GridTh grid={g1} id="reason" size="auto">{t("原因", "Reason")}</GridTh>
              <GridTh grid={g1} id="state">{t("狀態", "Status")}</GridTh>
            </tr>
          </thead>
          <tbody>
            {mine.length === 0 && <Empty cols={6} text={t("尚無任職紀錄。", "No assignments yet.")} />}
            {g1.sortRows(mine, {
              position: (a) => label(positions.rows, a.position_id),
              type: (a) => (a.is_primary ? 0 : 1),
              from: (a) => a.effective_from,
              to: (a) => a.effective_to,
              reason: (a) => a.change_reason,
              state: (a) => (a.effective_from > on ? 0 : !a.effective_to || a.effective_to >= on ? 1 : 2),
            }).map((a) => (
              <tr key={a.id}>
                <td>{label(positions.rows, a.position_id)}</td>
                <td>{a.is_primary ? t("主要", "Primary") : t("兼任", "Secondary")}</td>
                <td>{a.effective_from}</td>
                <td>{a.effective_to ?? "—"}</td>
                <td>{a.change_reason ?? "—"}</td>
                <td>{stateBadge(a)}</td>
              </tr>
            ))}
          </tbody>
        </GridTable>
      </Section>

      <Section title={t("製程負責人", "Process ownership")} link={`${base}/process-owners`} linkText={t("到製程負責人修改", "Edit in Process owners")}>
        <GridTable grid={g2}>
          <thead>
            <tr>
              <GridTh grid={g2} id="process" size="auto">{t("製程", "Process")}</GridTh>
              <GridTh grid={g2} id="role">{t("角色", "Role")}</GridTh>
              <GridTh grid={g2} id="from">{t("生效日", "From")}</GridTh>
              <GridTh grid={g2} id="to">{t("結束日", "To")}</GridTh>
              <GridTh grid={g2} id="state">{t("狀態", "Status")}</GridTh>
            </tr>
          </thead>
          <tbody>
            {procAssign.rows.filter((x) => x.employee_id === e.id).length === 0 && <Empty cols={5} text={t("沒有擔任製程負責人或代理人。", "Not an owner or deputy of any process.")} />}
            {g2.sortRows(procAssign.rows.filter((x) => x.employee_id === e.id), {
              process: (x) => label(procs.rows, x.process_id),
              role: (x) => ROLE_LABEL[x.role] ?? x.role,
              from: (x) => x.effective_from,
              to: (x) => x.effective_to,
              state: (x) => (x.effective_from > on ? 0 : !x.effective_to || x.effective_to >= on ? 1 : 2),
            }).map((x) => (
                <tr key={x.id}>
                  <td>{label(procs.rows, x.process_id)}</td>
                  <td>{ROLE_LABEL[x.role] ?? x.role}</td>
                  <td>{x.effective_from}</td>
                  <td>{x.effective_to ?? "—"}</td>
                  <td>{stateBadge(x)}</td>
                </tr>
              ))}
          </tbody>
        </GridTable>
      </Section>

      <Section title={t("能力（主要職位要求）", "Competencies (primary position)")} link={`${base}/competencies`} linkText={t("到能力修改", "Edit in Competencies")}>
        <GridTable grid={g3}>
          <thead>
            <tr>
              <GridTh grid={g3} id="comp" size="auto">{t("能力", "Competency")}</GridTh>
              <GridTh grid={g3} id="req">{t("需求", "Required")}</GridTh>
              <GridTh grid={g3} id="cur">{t("目前", "Current")}</GridTh>
              <GridTh grid={g3} id="result">{t("結果", "Result")}</GridTh>
            </tr>
          </thead>
          <tbody>
            {gaps.length === 0 && (
              <Empty cols={4} text={primary ? t("主要職位沒有設定能力需求。", "The primary position has no competency requirements.") : t("基準日沒有主要任職。", "No primary assignment on this date.")} />
            )}
            {g3.sortRows(gaps, {
              comp: (x) => label(comps.rows, x.q.competency_id),
              req: (x) => x.q.required_level,
              cur: (x) => x.latest?.level,
              result: (x) => x.state,
            }).map(({ q, state, latest }) => (
              <tr key={q.id}>
                <td>{label(comps.rows, q.competency_id)}</td>
                <td>{q.required_level}</td>
                <td>{latest ? t(`${latest.level}（${latest.assessed_on}）`, `${latest.level} (${latest.assessed_on})`) : "—"}</td>
                <td>{gapBadge(state)}</td>
              </tr>
            ))}
          </tbody>
        </GridTable>
        {history.length > 0 && (
          <details>
            <summary className="muted">{t(`全部評定紀錄（${history.length}）`, `All assessments (${history.length})`)}</summary>
            <table>
              <thead>
                <tr>
                  <th>{t("能力", "Competency")}</th>
                  <th>{t("等級", "Level")}</th>
                  <th>{t("評定日", "Assessed on")}</th>
                  <th>{t("有效期限", "Valid until")}</th>
                  <th>{t("佐證", "Evidence")}</th>
                </tr>
              </thead>
              <tbody>
                {history.map((c) => (
                  <tr key={c.id}>
                    <td>{label(comps.rows, c.competency_id)}</td>
                    <td>{c.level}</td>
                    <td>{c.assessed_on}</td>
                    <td>{c.valid_until ?? "—"}</td>
                    <td>{c.evidence ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
        )}
      </Section>

      <Section title={t("KPI（目前任職的職位）", "KPIs (current positions)")} link={`${base}/kpis`} linkText={t("到 KPI 修改", "Edit in KPIs")}>
        <table>
          <thead>
            <tr>
              <th>{t("職位", "Position")}</th>
              <th>KPI</th>
              <th>{t("權重", "Weight")}</th>
              <th>{t("目標", "Target")}</th>
              <th>{t("頻率", "Frequency")}</th>
            </tr>
          </thead>
          <tbody>
            {kpis.length === 0 && <Empty cols={5} text={t("基準日沒有生效的職位 KPI。", "No position KPIs in effect on this date.")} />}
            {kpis.map((k) => {
              const d = byId(kpiDefs.rows, k.kpi_definition_id);
              return (
                <tr key={k.id}>
                  <td>{label(positions.rows, k.position_id)}</td>
                  <td>{d ? `${d.code} ${nameOf(d)}` : "—"}</td>
                  <td>{Number(k.weight)}%</td>
                  <td>
                    {k.target_value ?? "—"}
                    {k.target_value !== null && d?.unit ? ` ${d.unit}` : ""}
                    {k.target_note && <div className="muted">{k.target_note}</div>}
                  </td>
                  <td>{d?.frequency ? FREQ[d.frequency] ?? d.frequency : "—"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {currentPosIds.map((pid) => {
          const sum = kpis.filter((k) => k.position_id === pid).reduce((s, k) => s + Number(k.weight), 0);
          return sum > 0 && Math.abs(sum - 100) > 0.001 ? (
            <p key={pid} className="notice">
              {t(`${label(positions.rows, pid)} 的權重合計為 ${sum}%，應為 100%。`, `${label(positions.rows, pid)}: weights total ${sum}%, should be 100%.`)}
            </p>
          ) : null;
        })}
      </Section>

      <Section title={t("職責（RACI）", "Responsibilities (RACI)")} link={`${base}/responsibilities`} linkText={t("到職責修改", "Edit in Responsibilities")}>
        <table>
          <thead>
            <tr>
              <th>{t("職責", "Responsibility")}</th>
              <th>{t("角色", "Role")}</th>
              <th>{t("透過職位", "Via position")}</th>
            </tr>
          </thead>
          <tbody>
            {raci.length === 0 && <Empty cols={3} text={t("目前任職的職位沒有設定職責。", "No responsibilities are set for the current positions.")} />}
            {raci
              .slice()
              .sort((a, b) => "ARCI".indexOf(a.raci) - "ARCI".indexOf(b.raci))
              .map((r) => (
                <tr key={r.id}>
                  <td>{label(resp.rows, r.responsibility_id)}</td>
                  <td>{RACI_LABEL[r.raci] ?? r.raci}</td>
                  <td>{label(positions.rows, r.position_id)}</td>
                </tr>
              ))}
          </tbody>
        </table>
      </Section>
    </>
  );
}

function Stat({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="stat">
      <span className="muted">{label}</span>
      <div>{value}</div>
    </div>
  );
}

function Section({ title, link, linkText, children }: { title: string; link: string; linkText: string; children: ReactNode }) {
  return (
    <section className="card">
      <h3>
        {title} <Link href={link} className="muted" style={{ fontWeight: "normal", fontSize: 13 }}>{linkText}</Link>
      </h3>
      {children}
    </section>
  );
}

function Empty({ cols, text }: { cols: number; text: string }) {
  return (
    <tr>
      <td colSpan={cols} className="muted">
        {text}
      </td>
    </tr>
  );
}
