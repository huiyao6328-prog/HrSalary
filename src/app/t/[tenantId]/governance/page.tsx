"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { dbErrorMessage } from "@/lib/errors";
import { useI18n } from "@/lib/i18n";
import { useTenant } from "@/lib/tenant";
import { Row, today } from "@/lib/useRows";

/** 問題所在的資料表 → 對應的畫面 */
const PAGE: Record<string, string> = {
  departments: "/departments",
  processes: "/process-owners",
  job_titles: "/job-titles",
  job_grades: "/job-grades",
  job_positions: "/positions",
  employees: "/employees",
  employee_assignments: "/employees",
  process_assignments: "/process-owners",
  competencies: "/competencies",
  position_competencies: "/competencies",
  employee_competencies: "/competencies",
  responsibilities: "/responsibilities",
  position_responsibilities: "/responsibilities",
  kpi_definitions: "/kpis",
  position_kpis: "/kpis",
  policy_variables: "/policies",
};

/** 少數規則要連到別的畫面才好修正 */
const RULE_PAGE: Record<string, string> = {
  COMPETENCY_GAP: "/competencies",
  KPI_WEIGHT_SUM: "/kpis",
  RESP_NO_ACCOUNTABLE: "/responsibilities",
  RESP_NO_RESPONSIBLE: "/responsibilities",
  INCHARGE_GRADE_LOW: "/process-owners",
  POLICY_WEIGHT_SUM: "/policies",
};

export default function GovernancePage() {
  const tenant = useTenant();
  const { t, lang } = useI18n();
  const [on, setOn] = useState(today());
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState("");

  const run = useCallback(async () => {
    setRows(null);
    const { data, error } = await supabase.rpc("governance_check", { p_tenant: tenant.id, p_on: on });
    if (error) {
      setError(dbErrorMessage(error));
      setRows([]);
    } else {
      setError("");
      setRows((data ?? []) as Row[]);
    }
  }, [tenant.id, on]);

  useEffect(() => {
    run();
  }, [run]);

  const SEV = [
    { key: "error", label: t("錯誤", "Errors"), cls: "bad", hint: t("必須修正", "Must fix") },
    { key: "warning", label: t("警告", "Warnings"), cls: "warn", hint: t("建議修正", "Should fix") },
    { key: "info", label: t("提醒", "Notes"), cls: "info", hint: t("參考", "For reference") },
  ];
  const base = `/t/${tenant.id}`;

  return (
    <>
      <h1>{t("制度檢查", "Governance checks")}</h1>
      <p className="muted">
        {t(
          "依指定日期檢查組織、職級、能力、職責、KPI 與制度變數是否一致。點「前往」到對應畫面修正。",
          "Checks that the organization, grades, competencies, responsibilities, KPIs and policy variables are consistent on a given date. Click Go to fix it on the related page."
        )}
      </p>
      <div className="toolbar">
        <label>
          {t("檢查日期", "Check date")} <input type="date" value={on} onChange={(e) => e.target.value && setOn(e.target.value)} />
        </label>
        <button onClick={run} disabled={rows === null}>
          {rows === null ? t("檢查中…", "Checking…") : t("重新檢查", "Re-run")}
        </button>
      </div>
      {error && <p className="error">{error}</p>}
      {rows && (
        <div className="stats">
          {SEV.map((s) => (
            <div className="stat" key={s.key}>
              <b>{rows.filter((r) => r.severity === s.key).length}</b>
              <span className={`badge ${s.cls}`}>{s.label}</span> <span className="muted">{s.hint}</span>
            </div>
          ))}
        </div>
      )}
      {rows && rows.length === 0 && !error && <p className="notice">{t("沒有發現問題。", "No issues found.")}</p>}
      {rows &&
        SEV.map((s) => {
          const list = rows.filter((r) => r.severity === s.key);
          if (!list.length) return null;
          return (
            <section key={s.key}>
              <h3>
                <span className={`badge ${s.cls}`}>{s.label}</span> {list.length}
              </h3>
              <table>
                <tbody>
                  {list.map((r, i) => (
                    <tr key={`${r.rule_code}-${r.entity_id}-${i}`}>
                      <td>{lang === "en" ? r.message_en || r.message : r.message}</td>
                      <td className="muted">{r.rule_code}</td>
                      <td className="row-actions">
                        {(RULE_PAGE[r.rule_code] ?? PAGE[r.entity_table]) && (
                          <Link href={base + (RULE_PAGE[r.rule_code] ?? PAGE[r.entity_table])}>{t("前往", "Go")}</Link>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          );
        })}
    </>
  );
}
