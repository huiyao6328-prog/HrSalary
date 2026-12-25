"use client";

import { useState } from "react";
import CrudTable from "@/components/CrudTable";
import { useInlineAsk } from "@/components/InlineAsk";
import { supabase } from "@/lib/supabase";
import { dbErrorMessage } from "@/lib/errors";
import { useI18n } from "@/lib/i18n";
import { useTenant } from "@/lib/tenant";
import { Row, codeName, toOptions, today, useRows } from "@/lib/useRows";


const isCurrent = (a: Row, on: string) => a.effective_from <= on && (!a.effective_to || a.effective_to >= on);

export default function ProcessOwnersPage() {
  const tenant = useTenant();
  const { t, nameOf, lang } = useI18n();
  const ROLES = [
    { value: "in_charge", label: t("負責人（In-Charge）", "In-charge") },
    { value: "deputy", label: t("代理人", "Deputy") },
  ];
  const { rows, error, reload } = useRows("process_assignments", tenant.id, [
    { column: "process_id" },
    { column: "effective_from", ascending: false },
  ]);
  const procs = useRows("processes", tenant.id, [{ column: "sequence_no" }, { column: "code" }]);
  const emps = useRows("employees", tenant.id, [{ column: "employee_no" }]);
  const [showEnded, setShowEnded] = useState(false);
  const [msg, setMsg] = useState("");
  const on = today();
  const { ask, panel } = useInlineAsk();

  const visible = rows.filter((r) => showEnded || !r.effective_to || r.effective_to >= on);
  const missing = procs.rows.filter(
    (p) => p.is_active && !rows.some((a) => a.process_id === p.id && a.role === "in_charge" && isCurrent(a, on))
  );

  async function end(a: Row) {
    const date = await ask(a.id, t("最後負責日：", "Last day:"), { input: true, inputType: "date", defaultValue: on });
    if (date === null) return;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return setMsg(t("日期格式應為 YYYY-MM-DD。", "Use the date format YYYY-MM-DD."));
    if (date < a.effective_from) return setMsg(t("結束日不能早於生效日。", "End date cannot be before the effective date."));
    const { data, error } = await supabase
      .from("process_assignments")
      .update({ effective_to: date })
      .eq("id", a.id)
      .eq("tenant_id", tenant.id)
      .select("id");
    setMsg(error ? dbErrorMessage(error) : data?.length ? "" : t("沒有權限執行此操作。", "You do not have permission to do this."));
    await reload();
  }

  return (
    <>
      <h1>{t("製程負責人", "Process owners")}</h1>
      <p className="muted">
        {t(
          "每個製程應有一位負責人，可另設代理人。人員異動時請「結束」舊紀錄再新增，保留歷史。",
          "Each process should have an in-charge person, optionally a deputy. When people change, end the old record and add a new one to keep history."
        )}
      </p>
      {(error || procs.error || emps.error) && <p className="error">{error || procs.error || emps.error}</p>}
      {missing.length > 0 && (
        <p className="notice">
          {t("目前沒有負責人的製程：", "Processes without an in-charge person: ")}
          {missing.map((p) => nameOf(p)).join(lang === "en" ? ", " : "、")}
        </p>
      )}
      {msg && <p className="error">{msg}</p>}
      <label className="muted">
        <input type="checkbox" checked={showEnded} onChange={(e) => setShowEnded(e.target.checked)} /> {t("顯示已結束的紀錄", "Show ended records")}
      </label>
      <CrudTable
        table="process_assignments"
        rows={visible}
        reload={reload}
        activeField={null}
        addLabel={t("指派負責人", "Assign owner")}
        defaults={{ role: "in_charge", effective_from: on }}
        validate={(p) =>
          p.effective_to && p.effective_from && (p.effective_to as string) < (p.effective_from as string)
            ? t("結束日不能早於生效日。", "End date cannot be before the effective date.")
            : null
        }
        fields={[
          { key: "process_id", label: t("製程", "Process"), type: "select", required: true, options: toOptions(procs.rows, codeName) },
          { key: "role", label: t("角色", "Role"), type: "select", required: true, options: ROLES },
          {
            key: "employee_id",
            label: t("員工", "Employee"),
            type: "select",
            required: true,
            options: toOptions(emps.rows, (e) => `${e.employee_no} ${e.full_name}`, (e) => e.status === "active"),
          },
          { key: "effective_from", label: t("生效日", "Effective from"), type: "date", required: true },
          { key: "effective_to", label: t("結束日", "Effective to"), type: "date" },
          { key: "change_reason", label: t("異動原因", "Reason") },
        ]}
        rowPanel={(r) => panel(r.id)}
        rowActions={(r) =>
          tenant.canEdit && !r.effective_to ? <button onClick={() => end(r)}>{t("結束", "End")}</button> : null
        }
      />
    </>
  );
}
