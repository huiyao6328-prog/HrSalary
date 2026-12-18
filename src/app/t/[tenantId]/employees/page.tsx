"use client";

import { useState } from "react";
import CrudTable from "@/components/CrudTable";
import { supabase } from "@/lib/supabase";
import { dbErrorMessage } from "@/lib/errors";
import { useI18n } from "@/lib/i18n";
import { useTenant } from "@/lib/tenant";
import { Row, addDays, codeName, today, useRows } from "@/lib/useRows";

const isCurrent = (a: Row, on = today()) => a.effective_from <= on && (!a.effective_to || a.effective_to >= on);

export default function EmployeesPage() {
  const tenant = useTenant();
  const { t } = useI18n();
  const { rows, error, reload } = useRows("employees", tenant.id, [{ column: "employee_no" }]);
  const assignments = useRows("employee_assignments", tenant.id, [{ column: "effective_from", ascending: false }]);
  const positions = useRows("job_positions", tenant.id, [{ column: "code" }]);

  const positionName = (id: string) => {
    const p = positions.rows.find((x) => x.id === id);
    return p ? codeName(p) : "—";
  };

  return (
    <>
      <h1>{t("員工與任職", "Employees & assignments")}</h1>
      <p className="muted">
        {t(
          "只存最少個資。員工離職請按「離職」，不要刪除；離職前請先結束任職。任職採歷史紀錄：調職是結束舊任職、新增新任職，薪資與績效才能回溯當時的職位。",
          "Only minimal personal data is stored. When someone leaves, use Leave instead of deleting, and end their assignments first. Assignments keep history: a transfer ends the old assignment and adds a new one, so pay and performance can be traced to the position held at the time."
        )}
      </p>
      {(error || assignments.error || positions.error) && (
        <p className="error">{error || assignments.error || positions.error}</p>
      )}
      <CrudTable
        table="employees"
        rows={rows}
        reload={reload}
        addLabel={t("新增員工", "Add employee")}
        activeField={{
          key: "status",
          on: "active",
          off: "inactive",
          labels: {
            on: t("在職", "Employed"),
            off: t("離職", "Left"),
            deactivate: t("離職", "Leave"),
            activate: t("復職", "Rehire"),
          },
        }}
        defaults={{ hire_date: today() }}
        fields={[
          { key: "employee_no", label: t("員工編號", "Employee no."), required: true },
          { key: "full_name", label: t("姓名", "Full name"), required: true },
          { key: "hire_date", label: t("到職日", "Hire date"), type: "date" },
          {
            key: "current_position",
            label: t("目前主要職位", "Current primary position"),
            hideInForm: true,
            format: (r) => {
              const a = assignments.rows.find((x) => x.employee_id === r.id && x.is_primary && isCurrent(x));
              if (a) return positionName(a.position_id);
              const next = assignments.rows
                .filter((x) => x.employee_id === r.id && x.is_primary && x.effective_from > today())
                .sort((x, y) => (x.effective_from < y.effective_from ? -1 : 1))[0];
              return next ? (
                <span className="muted">
                  {t(
                    `尚未生效（${next.effective_from} 起：${positionName(next.position_id)}）`,
                    `Not yet effective (from ${next.effective_from}: ${positionName(next.position_id)})`
                  )}
                </span>
              ) : (
                <span className="muted">{t("未任職", "Unassigned")}</span>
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
  const { t } = useI18n();
  const [form, setForm] = useState<{ position_id: string; is_primary: boolean; effective_from: string; change_reason: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  const posLabel = (id: string) => {
    const p = positions.find((x) => x.id === id);
    return p ? `${codeName(p)}${p.is_active ? "" : t("（已停用）", " (inactive)")}` : "—";
  };
  const on = today();
  const stateOf = (a: Row) =>
    a.effective_from > on ? (
      <span className="badge info">{t("未來生效", "Upcoming")}</span>
    ) : isCurrent(a, on) ? (
      <span className="badge ok">{t("任職中", "Current")}</span>
    ) : (
      <span className="badge">{t("已結束", "Ended")}</span>
    );

  async function endAssignment(a: Row) {
    const date = window.prompt(
      t(`結束「${posLabel(a.position_id)}」的任職。\n最後任職日（YYYY-MM-DD）：`, `End the assignment to ${posLabel(a.position_id)}.\nLast day (YYYY-MM-DD):`),
      on
    );
    if (date === null) return;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return setMsg(t("日期格式應為 YYYY-MM-DD。", "Use the date format YYYY-MM-DD."));
    if (date < a.effective_from) return setMsg(t("結束日不能早於生效日。", "End date cannot be before the effective date."));
    setBusy(true);
    const { data, error } = await supabase
      .from("employee_assignments")
      .update({ effective_to: date })
      .eq("id", a.id)
      .eq("tenant_id", tenant.id)
      .select("id");
    if (error || !data?.length) setMsg(error ? dbErrorMessage(error) : t("沒有權限執行此操作。", "You do not have permission to do this."));
    else setMsg("");
    await reload();
    setBusy(false);
  }

  async function add() {
    if (!form) return;
    if (!form.position_id) return setMsg(t("請選擇職位。", "Select a position."));
    if (!form.effective_from) return setMsg(t("請填寫生效日。", "Enter an effective date."));
    setMsg("");

    // 調職：新的主要任職生效時，自動結束仍在進行中的舊主要任職
    const open = form.is_primary
      ? assignments.find((a) => a.is_primary && !a.effective_to && a.effective_from < form.effective_from)
      : undefined;
    let endedOld = false;
    if (open) {
      const endDate = addDays(form.effective_from, -1);
      if (
        !window.confirm(
          t(
            `這位員工目前的主要任職是「${posLabel(open.position_id)}」。\n要同時結束舊任職（最後任職日 ${endDate}）嗎？`,
            `This employee's current primary assignment is ${posLabel(open.position_id)}.\nEnd it as well (last day ${endDate})?`
          )
        )
      )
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
        return setMsg(r.error ? dbErrorMessage(r.error) : t("沒有權限執行此操作。", "You do not have permission to do this."));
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
        <b>{t(`${employee.full_name} 的任職紀錄`, `Assignments of ${employee.full_name}`)}</b>
        {tenant.canEdit && !form && employee.status === "active" && (
          <button
            className="primary"
            onClick={() => {
              setMsg("");
              setForm({ position_id: "", is_primary: true, effective_from: on, change_reason: "" });
            }}
          >
            ＋ {t("新增任職／調職", "Add assignment / transfer")}
          </button>
        )}
      </div>

      {form && (
        <div className="card form">
          <div className="grid">
            <label>
              <span>
                {t("職位", "Position")}<em className="req">*</em>
              </span>
              <select value={form.position_id} onChange={(e) => setForm({ ...form, position_id: e.target.value })}>
                <option value="">{t("請選擇", "Select…")}</option>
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
                {t("生效日", "Effective from")}<em className="req">*</em>
              </span>
              <input type="date" value={form.effective_from} onChange={(e) => setForm({ ...form, effective_from: e.target.value })} />
            </label>
            <label>
              <span>{t("任職類型", "Type")}</span>
              <select value={form.is_primary ? "1" : "0"} onChange={(e) => setForm({ ...form, is_primary: e.target.value === "1" })}>
                <option value="1">{t("主要任職", "Primary")}</option>
                <option value="0">{t("兼任", "Secondary")}</option>
              </select>
              <small className="muted">{t("同一時間只能有一個主要任職", "Only one primary assignment at a time")}</small>
            </label>
            <label>
              <span>{t("異動原因", "Reason")}</span>
              <input value={form.change_reason} placeholder={t("例如 新進、調職、升遷", "e.g. new hire, transfer, promotion")} onChange={(e) => setForm({ ...form, change_reason: e.target.value })} />
            </label>
          </div>
          <div className="actions">
            <button className="primary" onClick={add} disabled={busy}>
              {busy ? t("儲存中…", "Saving…") : t("儲存", "Save")}
            </button>
            <button onClick={() => setForm(null)} disabled={busy}>
              {t("取消", "Cancel")}
            </button>
          </div>
        </div>
      )}

      {msg && <p className="error">{msg}</p>}

      <table>
        <thead>
          <tr>
            <th>{t("職位", "Position")}</th>
            <th>{t("類型", "Type")}</th>
            <th>{t("生效日", "Effective from")}</th>
            <th>{t("結束日", "Effective to")}</th>
            <th>{t("異動原因", "Reason")}</th>
            <th>{t("狀態", "Status")}</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {assignments.length === 0 && (
            <tr>
              <td colSpan={7} className="muted">
                {t("尚無任職紀錄。", "No assignments yet.")}
              </td>
            </tr>
          )}
          {assignments.map((a) => (
            <tr key={a.id}>
              <td>{posLabel(a.position_id)}</td>
              <td>{a.is_primary ? t("主要", "Primary") : t("兼任", "Secondary")}</td>
              <td>{a.effective_from}</td>
              <td>{a.effective_to ?? "—"}</td>
              <td>{a.change_reason ?? "—"}</td>
              <td>{stateOf(a)}</td>
              <td className="row-actions">
                {tenant.canEdit && !a.effective_to && (
                  <button disabled={busy} onClick={() => endAssignment(a)}>
                    {t("結束任職", "End")}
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
