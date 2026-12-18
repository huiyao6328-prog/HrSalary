"use client";

import Link from "next/link";
import { ReactNode, useEffect, useState } from "react";
import { holdersByPosition } from "@/lib/assign";
import { supabase } from "@/lib/supabase";
import { dbErrorMessage } from "@/lib/errors";
import { useI18n } from "@/lib/i18n";
import { versionLabel } from "@/lib/status";
import { useTenant } from "@/lib/tenant";
import { Row, addDays, codeName, today, useRows } from "@/lib/useRows";

const VERSIONED = [
  { table: "job_grades", href: "/job-grades", zh: "職級", en: "Job grade" },
  { table: "kpi_definitions", href: "/kpis", zh: "KPI", en: "KPI" },
  { table: "policy_variables", href: "/policies", zh: "制度變數", en: "Policy" },
] as const;

const WINDOW_DAYS = 30;

/** 總覽頁的儀表板：人數、待核准、制度檢查摘要、近期異動 */
export default function Dashboard() {
  const tenant = useTenant();
  const { t, lang, nameOf } = useI18n();
  const on = today();
  const until = addDays(on, WINDOW_DAYS);
  const base = `/t/${tenant.id}`;

  const employees = useRows("employees", tenant.id);
  const positions = useRows("job_positions", tenant.id);
  const assignments = useRows("employee_assignments", tenant.id);
  const procs = useRows("processes", tenant.id);
  const procAssign = useRows("process_assignments", tenant.id);
  const comps = useRows("competencies", tenant.id);
  const empComp = useRows("employee_competencies", tenant.id);
  const [pending, setPending] = useState<{ kind: (typeof VERSIONED)[number]; row: Row }[] | null>(null);
  const [drafts, setDrafts] = useState(0);
  const [checks, setChecks] = useState<Row[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const res = await Promise.all(
        VERSIONED.map((v) => supabase.from(v.table).select("*").eq("tenant_id", tenant.id).in("status", ["pending", "draft"]).order("updated_at", { ascending: false }))
      );
      const gc = await supabase.rpc("governance_check", { p_tenant: tenant.id, p_on: on });
      if (cancelled) return;
      const failed = res.find((r) => r.error)?.error ?? gc.error;
      if (failed) setError(dbErrorMessage(failed));
      const rows = res.flatMap((r, i) => ((r.data ?? []) as Row[]).map((row) => ({ kind: VERSIONED[i], row })));
      setPending(rows.filter((x) => x.row.status === "pending"));
      setDrafts(rows.filter((x) => x.row.status === "draft").length);
      setChecks((gc.data ?? []) as Row[]);
    })();
    return () => {
      cancelled = true;
    };
  }, [tenant.id, on]);

  const loadError = error || [employees, positions, assignments, procs, procAssign, comps, empComp].map((x) => x.error).find(Boolean);
  const activeEmployees = employees.rows.filter((e) => e.status === "active");
  const activePositions = positions.rows.filter((p) => p.is_active);
  const holders = holdersByPosition(assignments.rows, employees.rows, on);
  const headcount = activePositions.reduce((s, p) => s + (p.headcount ?? 0), 0);
  const filled = activePositions.reduce((s, p) => s + (holders.get(p.id)?.filter((h) => h.primary).length ?? 0), 0);
  const errors = checks?.filter((c) => c.severity === "error") ?? [];
  const warnings = checks?.filter((c) => c.severity === "warning") ?? [];

  const name = (rows: Row[], id: string) => {
    const r = rows.find((x) => x.id === id);
    return r ? codeName(r) : "—";
  };
  const empName = (id: string) => employees.rows.find((e) => e.id === id)?.full_name ?? "—";
  const empLink = (id: string) => <Link href={`${base}/employees/${id}`}>{empName(id)}</Link>;
  const inWindow = (d: string | null) => !!d && d >= on && d <= until;

  // 近期異動：任職開始／結束、製程負責人開始／結束、能力評定到期
  const events: { date: string; node: ReactNode; key: string }[] = [];
  for (const a of assignments.rows) {
    const type = a.is_primary ? t("主要任職", "primary assignment") : t("兼任", "secondary assignment");
    if (inWindow(a.effective_from))
      events.push({ key: `af${a.id}`, date: a.effective_from, node: <>{empLink(a.employee_id)} {t(`開始${type}`, `starts ${type}`)}{t("：", ": ")}{name(positions.rows, a.position_id)}</> });
    if (inWindow(a.effective_to))
      events.push({ key: `at${a.id}`, date: a.effective_to, node: <>{empLink(a.employee_id)} {t(`${type}最後一天`, `last day of ${type}`)}{t("：", ": ")}{name(positions.rows, a.position_id)}</> });
  }
  for (const a of procAssign.rows) {
    const role = a.role === "in_charge" ? t("製程負責人", "process in-charge") : t("製程代理人", "process deputy");
    if (inWindow(a.effective_from))
      events.push({ key: `pf${a.id}`, date: a.effective_from, node: <>{empLink(a.employee_id)} {t(`開始擔任${role}`, `becomes ${role}`)}{t("：", ": ")}{name(procs.rows, a.process_id)}</> });
    if (inWindow(a.effective_to))
      events.push({ key: `pt${a.id}`, date: a.effective_to, node: <>{empLink(a.employee_id)} {t(`${role}最後一天`, `last day as ${role}`)}{t("：", ": ")}{name(procs.rows, a.process_id)}</> });
  }
  for (const c of empComp.rows)
    if (inWindow(c.valid_until))
      events.push({ key: `cv${c.id}`, date: c.valid_until, node: <>{empLink(c.employee_id)} {t("的能力評定到期", "competency assessment expires")}{t("：", ": ")}{name(comps.rows, c.competency_id)}</> });
  events.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));

  const msgOf = (c: Row) => (lang === "en" ? c.message_en || c.message : c.message);

  return (
    <>
      {loadError && <p className="error">{loadError}</p>}
      <div className="stats">
        <Stat href={`${base}/employees`} label={t("在職員工", "Employees")} value={employees.loading ? "…" : activeEmployees.length} />
        <Stat href={`${base}/org`} label={t("在職／編制", "Filled / headcount")} value={assignments.loading ? "…" : `${filled}/${headcount}`} />
        <Stat href={`${base}/approvals`} label={t("待核准", "Awaiting approval")} value={pending ? pending.length : "…"} warn={!!pending?.length} />
        <Stat href={`${base}/governance`} label={t("制度檢查：錯誤", "Checks: errors")} value={checks ? errors.length : "…"} bad={errors.length > 0} />
        <Stat href={`${base}/governance`} label={t("制度檢查：警告", "Checks: warnings")} value={checks ? warnings.length : "…"} warn={warnings.length > 0} />
      </div>

      <div className="dash">
        <section className="card">
          <h3>
            {t("待核准", "Awaiting approval")}
            <span className="muted">{tenant.canApprove ? t("你可以核准", "You can approve") : t("需由擁有者、管理員或核准者處理", "Owners, admins or approvers")}</span>
          </h3>
          {pending === null ? (
            <p className="muted">{t("載入中…", "Loading…")}</p>
          ) : pending.length === 0 ? (
            <p className="muted">{t("沒有待核准的項目。", "Nothing awaiting approval.")}</p>
          ) : (
            <ul>
              {pending.slice(0, 8).map(({ kind, row }) => (
                <li key={row.id}>
                  <span className="badge">{t(kind.zh, kind.en)}</span>{" "}
                  <Link href={base + kind.href}>
                    {row.code ?? row.key} {row.name ? nameOf(row) : ""}
                  </Link>{" "}
                  <span className="muted">
                    {versionLabel(row.version)}
                    {row.effective_from ? t(`・${row.effective_from} 生效`, ` · effective ${row.effective_from}`) : ""}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {drafts > 0 && <p className="muted">{t(`另有 ${drafts} 筆草稿尚未送審。`, `${drafts} more drafts not yet submitted.`)}</p>}
        </section>

        <section className="card">
          <h3>
            {t("制度檢查", "Governance checks")}
            <Link href={`${base}/governance`} className="muted">
              {t("查看全部", "View all")}
            </Link>
          </h3>
          {checks === null ? (
            <p className="muted">{t("檢查中…", "Checking…")}</p>
          ) : errors.length + warnings.length === 0 ? (
            <p className="muted">{t("沒有錯誤或警告。", "No errors or warnings.")}</p>
          ) : (
            <ul>
              {[...errors, ...warnings].slice(0, 6).map((c, i) => (
                <li key={`${c.rule_code}-${c.entity_id}-${i}`}>
                  <span className={`badge ${c.severity === "error" ? "bad" : "warn"}`}>{c.severity === "error" ? t("錯誤", "Error") : t("警告", "Warning")}</span> {msgOf(c)}
                </li>
              ))}
              {errors.length + warnings.length > 6 && (
                <li className="muted">{t(`還有 ${errors.length + warnings.length - 6} 項…`, `${errors.length + warnings.length - 6} more…`)}</li>
              )}
            </ul>
          )}
        </section>

        <section className="card">
          <h3>
            {t(`未來 ${WINDOW_DAYS} 天異動`, `Next ${WINDOW_DAYS} days`)}
            <span className="muted">
              {on}{t(" ～ ", " – ")}{until}
            </span>
          </h3>
          {events.length === 0 ? (
            <p className="muted">{t("沒有即將發生的任職、負責人異動或評定到期。", "No upcoming assignment changes, ownership changes or expiring assessments.")}</p>
          ) : (
            <ul>
              {events.slice(0, 10).map((ev) => (
                <li key={ev.key}>
                  <span className="muted">{ev.date}</span> {ev.node}
                </li>
              ))}
              {events.length > 10 && <li className="muted">{t(`還有 ${events.length - 10} 項…`, `${events.length - 10} more…`)}</li>}
            </ul>
          )}
        </section>
      </div>
    </>
  );
}

function Stat({ href, label, value, warn, bad }: { href: string; label: string; value: ReactNode; warn?: boolean; bad?: boolean }) {
  return (
    <Link href={href} className="stat">
      <span className="muted">{label}</span>
      <b style={{ color: bad ? "#cf222e" : warn ? "#9a6700" : undefined }}>{value}</b>
    </Link>
  );
}
