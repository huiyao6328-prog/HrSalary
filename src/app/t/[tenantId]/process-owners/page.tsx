"use client";

import { useState } from "react";
import CrudTable from "@/components/CrudTable";
import { supabase } from "@/lib/supabase";
import { dbErrorMessage } from "@/lib/errors";
import { useTenant } from "@/lib/tenant";
import { Row, codeName, toOptions, today, useRows } from "@/lib/useRows";

const ROLES = [
  { value: "in_charge", label: "負責人（In-Charge）" },
  { value: "deputy", label: "代理人" },
];

const isCurrent = (a: Row, on: string) => a.effective_from <= on && (!a.effective_to || a.effective_to >= on);

export default function ProcessOwnersPage() {
  const tenant = useTenant();
  const { rows, error, reload } = useRows("process_assignments", tenant.id, [
    { column: "process_id" },
    { column: "effective_from", ascending: false },
  ]);
  const procs = useRows("processes", tenant.id, [{ column: "sequence_no" }, { column: "code" }]);
  const emps = useRows("employees", tenant.id, [{ column: "employee_no" }]);
  const [showEnded, setShowEnded] = useState(false);
  const [msg, setMsg] = useState("");
  const on = today();

  const visible = rows.filter((r) => showEnded || !r.effective_to || r.effective_to >= on);
  const missing = procs.rows.filter(
    (p) => p.is_active && !rows.some((a) => a.process_id === p.id && a.role === "in_charge" && isCurrent(a, on))
  );

  async function end(a: Row) {
    const date = window.prompt("最後負責日（YYYY-MM-DD）：", on);
    if (date === null) return;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return setMsg("日期格式應為 YYYY-MM-DD。");
    if (date < a.effective_from) return setMsg("結束日不能早於生效日。");
    const { data, error } = await supabase
      .from("process_assignments")
      .update({ effective_to: date })
      .eq("id", a.id)
      .eq("tenant_id", tenant.id)
      .select("id");
    setMsg(error ? dbErrorMessage(error) : data?.length ? "" : "沒有權限執行此操作。");
    await reload();
  }

  return (
    <>
      <h1>製程負責人</h1>
      <p className="muted">每個製程應有一位負責人，可另設代理人。人員異動時請「結束」舊紀錄再新增，保留歷史。</p>
      {(error || procs.error || emps.error) && <p className="error">{error || procs.error || emps.error}</p>}
      {missing.length > 0 && (
        <p className="notice">目前沒有負責人的製程：{missing.map((p) => p.name).join("、")}</p>
      )}
      {msg && <p className="error">{msg}</p>}
      <label className="muted">
        <input type="checkbox" checked={showEnded} onChange={(e) => setShowEnded(e.target.checked)} /> 顯示已結束的紀錄
      </label>
      <CrudTable
        table="process_assignments"
        rows={visible}
        reload={reload}
        activeField={null}
        addLabel="指派負責人"
        defaults={{ role: "in_charge", effective_from: on }}
        validate={(p) =>
          p.effective_to && p.effective_from && (p.effective_to as string) < (p.effective_from as string)
            ? "結束日不能早於生效日。"
            : null
        }
        fields={[
          { key: "process_id", label: "製程", type: "select", required: true, options: toOptions(procs.rows, codeName) },
          { key: "role", label: "角色", type: "select", required: true, options: ROLES },
          {
            key: "employee_id",
            label: "員工",
            type: "select",
            required: true,
            options: toOptions(emps.rows, (e) => `${e.employee_no} ${e.full_name}`, (e) => e.status === "active"),
          },
          { key: "effective_from", label: "生效日", type: "date", required: true },
          { key: "effective_to", label: "結束日", type: "date" },
          { key: "change_reason", label: "異動原因" },
        ]}
        rowActions={(r) =>
          tenant.canEdit && !r.effective_to ? <button onClick={() => end(r)}>結束</button> : null
        }
      />
    </>
  );
}
