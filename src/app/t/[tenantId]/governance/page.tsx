"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { dbErrorMessage } from "@/lib/errors";
import { useI18n } from "@/lib/i18n";
import { useTenant } from "@/lib/tenant";
import { today } from "@/lib/useRows";

type Finding = { severity: string; rule_code: string; message: string; message_en: string | null; entity_table: string; entity_id: string };

const SEVERITY: Record<string, { zh: string; en: string; cls: string; order: number }> = {
  error: { zh: "錯誤", en: "Error", cls: "danger", order: 0 },
  warning: { zh: "警告", en: "Warning", cls: "warn", order: 1 },
  info: { zh: "提示", en: "Info", cls: "info", order: 2 },
};

/** 檢查結果該去哪一頁處理 */
const PAGE: Record<string, string> = {
  departments: "departments",
  processes: "processes",
  job_grades: "job-grades",
  job_positions: "positions",
  employees: "employees",
  process_assignments: "process-owners",
  policy_variables: "policies",
  competencies: "competencies",
  responsibilities: "responsibilities",
  kpi_definitions: "kpis",
};

export default function GovernancePage() {
  const tenant = useTenant();
  const { t, lang } = useI18n();
  const [on, setOn] = useState(today());
  const [rows, setRows] = useState<Finding[] | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const run = useCallback(
    async (date: string) => {
      setLoading(true);
      const { data, error } = await supabase.rpc("governance_check", { p_tenant: tenant.id, p_on: date });
      setLoading(false);
      if (error) {
        setError(dbErrorMessage(error));
        setRows(null);
      } else {
        setError("");
        setRows(
          ((data ?? []) as Finding[]).sort(
            (a, b) => (SEVERITY[a.severity]?.order ?? 9) - (SEVERITY[b.severity]?.order ?? 9) || a.rule_code.localeCompare(b.rule_code)
          )
        );
      }
    },
    [tenant.id]
  );

  useEffect(() => {
    run(today());
  }, [run]);

  const count = (sev: string) => rows?.filter((r) => r.severity === sev).length ?? 0;
  const text = (r: Finding) => (lang === "en" && r.message_en ? r.message_en : r.message);

  return (
    <>
      <h1>{t("治理檢查", "Governance check")}</h1>
      <p className="muted">
        {t(
          "依據目前的組織、職位、責任、KPI 與制度變數，自動找出不合理或不完整的地方（例如沒有負責人的製程、KPI 權重加總不是 100、員工能力低於職位需求）。這是依規則檢查，不是 AI 判斷。",
          "Automatically finds gaps and inconsistencies across organization, positions, responsibilities, KPIs and policies (e.g. a process with no In-Charge, KPI weights not adding to 100, an employee below a position's required level). It is rule-based, not AI."
        )}
      </p>

      <div className="toolbar">
        <label className="muted">
          {t("檢查日期", "Check date")}{" "}
          <input type="date" value={on} onChange={(e) => setOn(e.target.value)} style={{ width: "auto" }} />
        </label>
        <button className="primary" onClick={() => run(on || today())} disabled={loading}>
          {loading ? t("檢查中…", "Checking…") : t("重新檢查", "Run check")}
        </button>
      </div>

      {error && <p className="error">{error}</p>}

      {rows && (
        <>
          <p>
            <span className="badge danger">{t("錯誤", "Errors")} {count("error")}</span>{" "}
            <span className="badge warn">{t("警告", "Warnings")} {count("warning")}</span>{" "}
            <span className="badge info">{t("提示", "Info")} {count("info")}</span>
          </p>
          {rows.length === 0 ? (
            <p className="notice">{t("沒有發現問題。", "No issues found.")}</p>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>{t("等級", "Level")}</th>
                  <th>{t("規則", "Rule")}</th>
                  <th>{t("內容", "Message")}</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => {
                  const s = SEVERITY[r.severity] ?? { zh: r.severity, en: r.severity, cls: "", order: 9 };
                  const page = PAGE[r.entity_table];
                  return (
                    <tr key={`${r.rule_code}-${r.entity_id}-${i}`}>
                      <td><span className={`badge ${s.cls}`}>{lang === "en" ? s.en : s.zh}</span></td>
                      <td className="muted">{r.rule_code}</td>
                      <td>{text(r)}</td>
                      <td className="row-actions">
                        {page && <Link href={`/t/${tenant.id}/${page}`}>{t("前往處理", "Go fix")}</Link>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </>
      )}
    </>
  );
}
