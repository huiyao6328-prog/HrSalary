"use client";

import { useState } from "react";
import CrudTable from "@/components/CrudTable";
import { supabase } from "@/lib/supabase";
import { dbErrorMessage } from "@/lib/errors";
import { useTenant } from "@/lib/tenant";
import { Row, addDays, codeName, today, useRows } from "@/lib/useRows";

const isCurrent = (a: Row, on = today()) => a.effective_from <= on && (!a.effective_to || a.effective_to >= on);

export default function EmployeesPage() {
  const tenant = useTenant();
  const { rows, error, reload } = useRows("employees", tenant.id, [{ column: "employee_no" }]);
  const assignments = useRows("employee_assignments", tenant.id, [{ column: "effective_from", ascending: false }]);
  const positions = useRows("job_positions", tenant.id, [{ column: "code" }]);

  const positionName = (id: string) => {
    const p = positions.rows.find((x) => x.id === id);
    return p ? codeName(p) : "—";
  };

  return (
    <>
      <h1>員工與任職</h1>
      <p className="muted">
        只存最少個資。員工離職請按「離職」，不要刪除；離職前請先結束任職。任職採歷史紀錄：調職是結束舊任職、新增新任職，薪資與績效才能回溯當時的職位。
      </p>
      {(error || assignments.error || positions.error) && (
        <p className="error">{error || assignments.error || positions.error}</p>
      )}
      <CrudTable
        table="employees"
        rows={rows}
        reload={reload}
        addLabel="新增員工"
        activeField={{
          key: "status",
          on: "active",
          off: "inactive",
          labels: { on: "在職", off: "離職", deactivate: "離職", activate: "復職" },
        }}
        defaults={{ hire_date: today() }}
        fields={[
          { key: "employee_no", label: "員工編號", required: true },
          { key: "full_name", label: "姓名", required: true },
          { key: "hire_date", label: "到職日", type: "date" },
          {
            key: "current_position",
            label: "目前主要職位",
            hideInForm: true,
            format: (r) => {
              const a = assignments.rows.find((x) => x.employee_id === r.id && x.is_primary && isCurrent(x));
              if (a) return positionName(a.position_id);
              const next = assignments.rows
                .filter((x) => x.employee_id === r.id && x.is_primary && x.effective_from > today())
                .sort((x, y) => (x.effective_from < y.effective_from ? -1 : 1))[0];
              return next ? (
                <span className="muted">
                  尚未生效（{next.effective_from} 起：{positionName(next.position_id)}）
                </span>
              ) : (
                <span className="muted">未任職</span>
              );
            },
          },
        ]}
        expandRow={(r) => (
          <AssignmentPanel
            employee={r}
            assignments={assignments.rows.filter((a) => a.employee_id === r.id)}
            positions={positions.rows}
            reload={assignments.reload}
          />
        )}
      />
    </>
  );
}

function AssignmentPanel({
  employee,
  assignments,
  positions,
  reload,
}: {
  employee: Row;
  assignments: Row[];
  positions: Row[];
  reload: () => Promise<void>;
}) {
  const tenant = useTenant();
  const [form, setForm] = useState<{ position_id: string; is_primary: boolean; effective_from: string; change_reason: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  const posLabel = (id: string) => {
    const p = positions.find((x) => x.id === id);
    return p ? `${codeName(p)}${p.is_active ? "" : "（已停用）"}` : "—";
  };
  const on = today();
  const stateOf = (a: Row) =>
    a.effective_from > on ? (
      <span className="badge info">未來生效</span>
    ) : isCurrent(a, on) ? (
      <span className="badge ok">任職中</span>
    ) : (
      <span className="badge">已結束</span>
    );

  async function endAssignment(a: Row) {
    const date = window.prompt(`結束「${posLabel(a.position_id)}」的任職。\n最後任職日（YYYY-MM-DD）：`, on);
    if (date === null) return;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return setMsg("日期格式應為 YYYY-MM-DD。");
    if (date < a.effective_from) return setMsg("結束日不能早於生效日。");
    setBusy(true);
    const { data, error } = await supabase
      .from("employee_assignments")
      .update({ effective_to: date })
      .eq("id", a.id)
      .eq("tenant_id", tenant.id)
      .select("id");
    if (error || !data?.length) setMsg(error ? dbErrorMessage(error) : "沒有權限執行此操作。");
    else setMsg("");
    await reload();
    setBusy(false);
  }

  async function add() {
    if (!form) return;
    if (!form.position_id) return setMsg("請選擇職位。");
    if (!form.effective_from) return setMsg("請填寫生效日。");
    setMsg("");

    // 調職：新的主要任職生效時，自動結束仍在進行中的舊主要任職
    const open = form.is_primary
      ? assignments.find((a) => a.is_primary && !a.effective_to && a.effective_from < form.effective_from)
      : undefined;
    let endedOld = false;
    if (open) {
      const endDate = addDays(form.effective_from, -1);
      if (!window.confirm(`這位員工目前的主要任職是「${posLabel(open.position_id)}」。\n要同時結束舊任職（最後任職日 ${endDate}）嗎？`))
        return;
      setBusy(true);
      const r = await supabase
        .from("employee_assignments")
        .update({ effective_to: endDate })
        .eq("id", open.id)
        .eq("tenant_id", tenant.id)
        .select("id");
      if (r.error || !r.data?.length) {
        setBusy(false);
        return setMsg(r.error ? dbErrorMessage(r.error) : "沒有權限執行此操作。");
      }
      endedOld = true;
    }

    setBusy(true);
    const { error } = await supabase.from("employee_assignments").insert({
      tenant_id: tenant.id,
      employee_id: employee.id,
      position_id: form.position_id,
      is_primary: form.is_primary,
      effective_from: form.effective_from,
      change_reason: form.change_reason.trim() || null,
    });
    if (error) {
      // 新任職失敗時，把剛結束的舊任職恢復，避免員工變成沒有任職
      if (endedOld && open)
        await supabase.from("employee_assignments").update({ effective_to: null }).eq("id", open.id).eq("tenant_id", tenant.id);
      setMsg(dbErrorMessage(error));
    } else {
      setForm(null);
    }
    await reload();
    setBusy(false);
  }

  return (
    <div>
      <div className="toolbar">
        <b>{employee.full_name} 的任職紀錄</b>
        {tenant.canEdit && !form && employee.status === "active" && (
          <button
            className="primary"
            onClick={() => {
              setMsg("");
              setForm({ position_id: "", is_primary: true, effective_from: on, change_reason: "" });
            }}
          >
            ＋ 新增任職／調職
          </button>
        )}
      </div>

      {form && (
        <div className="card form">
          <div className="grid">
            <label>
              <span>
                職位<em className="req">*</em>
              </span>
              <select value={form.position_id} onChange={(e) => setForm({ ...form, position_id: e.target.value })}>
                <option value="">請選擇</option>
                {positions
                  .filter((p) => p.is_active)
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {codeName(p)}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              <span>
                生效日<em className="req">*</em>
              </span>
              <input type="date" value={form.effective_from} onChange={(e) => setForm({ ...form, effective_from: e.target.value })} />
            </label>
            <label>
              <span>任職類型</span>
              <select value={form.is_primary ? "1" : "0"} onChange={(e) => setForm({ ...form, is_primary: e.target.value === "1" })}>
                <option value="1">主要任職</option>
                <option value="0">兼任</option>
              </select>
              <small className="muted">同一時間只能有一個主要任職</small>
            </label>
            <label>
              <span>異動原因</span>
              <input value={form.change_reason} placeholder="例如 新進、調職、升遷" onChange={(e) => setForm({ ...form, change_reason: e.target.value })} />
            </label>
          </div>
          <div className="actions">
            <button className="primary" onClick={add} disabled={busy}>
              {busy ? "儲存中…" : "儲存"}
            </button>
            <button onClick={() => setForm(null)} disabled={busy}>
              取消
            </button>
          </div>
        </div>
      )}

      {msg && <p className="error">{msg}</p>}

      <table>
        <thead>
          <tr>
            <th>職位</th>
            <th>類型</th>
            <th>生效日</th>
            <th>結束日</th>
            <th>異動原因</th>
            <th>狀態</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {assignments.length === 0 && (
            <tr>
              <td colSpan={7} className="muted">
                尚無任職紀錄。
              </td>
            </tr>
          )}
          {assignments.map((a) => (
            <tr key={a.id}>
              <td>{posLabel(a.position_id)}</td>
              <td>{a.is_primary ? "主要" : "兼任"}</td>
              <td>{a.effective_from}</td>
              <td>{a.effective_to ?? "—"}</td>
              <td>{a.change_reason ?? "—"}</td>
              <td>{stateOf(a)}</td>
              <td className="row-actions">
                {tenant.canEdit && !a.effective_to && (
                  <button disabled={busy} onClick={() => endAssignment(a)}>
                    結束任職
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
