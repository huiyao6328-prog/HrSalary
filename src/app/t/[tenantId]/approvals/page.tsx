"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { useI18n } from "@/lib/i18n";
import { versionLabel } from "@/lib/status";
import { useTenant } from "@/lib/tenant";
import { Row, useRows } from "@/lib/useRows";

const ACTIONS: Record<string, [string, string, string]> = {
  submit: ["送審", "Submitted", "warn"],
  approve: ["核准", "Approved", "info"],
  reject: ["退回", "Returned", ""],
  activate: ["啟用", "Activated", "ok"],
  archive: ["封存", "Archived", ""],
};

export default function ApprovalsPage() {
  const tenant = useTenant();
  const { t, nameOf } = useI18n();
  const { rows, error } = useRows("approval_records", tenant.id, [{ column: "created_at", ascending: false }]);
  const grades = useRows("job_grades", tenant.id);
  const kpis = useRows("kpi_definitions", tenant.id);
  const policies = useRows("policy_variables", tenant.id);
  const [me, setMe] = useState<string | null>(null);
  const [filter, setFilter] = useState("");

  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => setMe(data.user?.id ?? null));
  }, []);

  const TABLES: Record<string, { label: string; rows: Row[]; key: string }> = {
    job_grades: { label: t("職級", "Job grade"), rows: grades.rows, key: "code" },
    kpi_definitions: { label: "KPI", rows: kpis.rows, key: "code" },
    policy_variables: { label: t("制度變數", "Policy variable"), rows: policies.rows, key: "key" },
  };

  const entity = (r: Row) => {
    const tb = TABLES[r.entity_table];
    const e = tb?.rows.find((x) => x.id === r.entity_id);
    if (!e) return <span className="muted">{t("（已刪除）", "(deleted)")}</span>;
    return (
      <>
        <code>{e[tb.key]}</code> {e.name ? nameOf(e) : nameOf(e, "description")}
      </>
    );
  };

  const visible = rows.filter((r) => !filter || r.entity_table === filter);

  return (
    <>
      <h1>{t("核准紀錄", "Approval history")}</h1>
      <p className="muted">
        {t(
          "職級、KPI 定義、制度變數的每一次送審、退回、核准、啟用、封存都會自動記錄，不能修改。",
          "Every submit, return, approval, activation and archive of job grades, KPI definitions and policy variables is recorded automatically and can't be changed."
        )}
      </p>
      {error && <p className="error">{error}</p>}
      <div className="toolbar">
        <select value={filter} onChange={(e) => setFilter(e.target.value)} style={{ width: "auto" }}>
          <option value="">{t("全部", "All")}</option>
          {Object.entries(TABLES).map(([k, v]) => (
            <option key={k} value={k}>
              {v.label}
            </option>
          ))}
        </select>
      </div>
      <table>
        <thead>
          <tr>
            <th>{t("時間", "Time")}</th>
            <th>{t("類別", "Type")}</th>
            <th>{t("項目", "Item")}</th>
            <th>{t("版本", "Version")}</th>
            <th>{t("動作", "Action")}</th>
            <th>{t("意見", "Comment")}</th>
            <th>{t("操作者", "By")}</th>
          </tr>
        </thead>
        <tbody>
          {visible.length === 0 && (
            <tr>
              <td colSpan={7} className="muted">
                {t("目前沒有紀錄。", "No records yet.")}
              </td>
            </tr>
          )}
          {visible.map((r) => {
            const a = ACTIONS[r.action] ?? [r.action, r.action, ""];
            return (
              <tr key={r.id}>
                <td>{new Date(r.created_at).toLocaleString(t("zh-TW", "en-US"), { hour12: false })}</td>
                <td>{TABLES[r.entity_table]?.label ?? r.entity_table}</td>
                <td>{entity(r)}</td>
                <td>{r.version ? versionLabel(r.version) : "—"}</td>
                <td>
                  <span className={`badge ${a[2]}`}>{t(a[0], a[1])}</span>
                </td>
                <td>{r.comment ?? "—"}</td>
                <td>{r.actor === me ? t("你", "You") : <code title={r.actor}>{String(r.actor).slice(0, 8)}</code>}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </>
  );
}
