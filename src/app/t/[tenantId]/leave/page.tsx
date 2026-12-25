"use client";

import { useEffect, useState } from "react";
import CrudTable from "@/components/CrudTable";
import { dbErrorMessage } from "@/lib/errors";
import { useI18n } from "@/lib/i18n";
import { supabase } from "@/lib/supabase";
import { useTenant } from "@/lib/tenant";
import { Row, addDays, today, useRows } from "@/lib/useRows";

const dayDiff = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);

export default function LeavePage() {
  const tenant = useTenant();
  const { t, nameOf } = useI18n();
  const employees = useRows("employees", tenant.id, [{ column: "employee_no" }]);
  const types = useRows("leave_types", tenant.id, [{ column: "sort_order" }, { column: "code" }]);
  const leaves = useRows("leave_requests", tenant.id, [{ column: "created_at", ascending: false }]);
  const swaps = useRows("shift_swaps", tenant.id, [{ column: "created_at", ascending: false }]);
  const slots = useRows("shift_slots", tenant.id);
  const equipment = useRows("equipment", tenant.id);
  const [msg, setMsg] = useState("");
  const [okMsg, setOkMsg] = useState("");
  const [busy, setBusy] = useState(false);

  const active = employees.rows.filter((e) => e.status === "active");
  const me = employees.rows.find((e) => e.user_id === tenant.userId && e.status === "active");
  const [lf, setLf] = useState({ emp: "", type: "", start: today(), end: today(), hours: "8", reason: "" });
  const [sf, setSf] = useState({ emp: "", partner: "", date: addDays(today(), 1), reason: "" });
  const [preview, setPreview] = useState<Row[]>([]);
  const lEmp = lf.emp || me?.id || "";
  const sEmp = sf.emp || me?.id || "";
  const empName = (id: string) => {
    const e = employees.rows.find((x) => x.id === id);
    return e ? `${e.employee_no} ${e.full_name}` : "—";
  };
  const typeName = (id: string) => {
    const x = types.rows.find((r) => r.id === id);
    return x ? nameOf(x) : "—";
  };
  const shiftText = (slot: string | null, eq: string | null) => {
    if (!slot) return t("休／未排", "Off");
    const s = slots.rows.find((x) => x.id === slot);
    const m = equipment.rows.find((x) => x.id === eq);
    return `${s?.code ?? "?"}${m ? " " + m.code : ""}`;
  };

  // 換班預覽：兩人當天各自的班
  useEffect(() => {
    if (!sEmp || !sf.partner || !sf.date) return setPreview([]);
    let live = true;
    supabase
      .from("roster_entries")
      .select("*")
      .eq("tenant_id", tenant.id)
      .eq("work_date", sf.date)
      .in("employee_id", [sEmp, sf.partner])
      .then(({ data }) => live && setPreview((data ?? []) as Row[]));
    return () => {
      live = false;
    };
  }, [sEmp, sf.partner, sf.date, tenant.id]);

  async function run(fn: () => PromiseLike<{ error: { message: string } | null }>, done: string, after?: () => void) {
    setBusy(true);
    setMsg("");
    setOkMsg("");
    const { error } = await fn();
    setBusy(false);
    if (error) return setMsg(dbErrorMessage(error));
    setOkMsg(done);
    after?.();
    await Promise.all([leaves.reload(), swaps.reload()]);
  }

  const submitLeave = () =>
    run(
      () => supabase.rpc("request_leave", { p_tenant: tenant.id, p_employee: lEmp, p_type: lf.type, p_start: lf.start, p_end: lf.end, p_hours: Number(lf.hours), p_reason: lf.reason }),
      t("請假單已送出，等主管核准。", "Leave request submitted for approval."),
      () => setLf({ ...lf, reason: "" })
    );
  const submitSwap = () =>
    run(
      () => supabase.rpc("request_swap", { p_tenant: tenant.id, p_requester: sEmp, p_partner: sf.partner, p_date: sf.date, p_reason: sf.reason }),
      t("換班申請已送出，等對方同意。", "Swap request sent; waiting for the other person."),
      () => setSf({ ...sf, reason: "" })
    );

  const LS: Record<string, string> = { pending: t("待核准", "Pending"), approved: t("已核准", "Approved"), rejected: t("已退回", "Rejected"), cancelled: t("已取消", "Cancelled") };
  const SS: Record<string, string> = { pending_partner: t("等對方同意", "Waiting for partner"), pending_manager: t("等主管核准", "Waiting for manager"), approved: t("已核准", "Approved"), rejected: t("已退回", "Rejected"), cancelled: t("已取消", "Cancelled") };
  const badge = (s: string) => (s === "approved" ? "" : s === "pending" || s.startsWith("pending") ? "info" : "warn");

  const canDecide = (empId: string) => empId !== me?.id || tenant.canEdit;
  const pendingLeaves = leaves.rows.filter((l) => l.status === "pending" && canDecide(l.employee_id));
  const swapsForMe = swaps.rows.filter((s) => s.status === "pending_partner" && s.partner_id === me?.id);
  const swapsForManager = swaps.rows.filter((s) => s.status === "pending_manager" && (tenant.canEdit || (s.requester_id !== me?.id && s.partner_id !== me?.id)));
  const loading = [employees, types, leaves, swaps, slots, equipment].some((x) => x.loading);
  const loadError = [employees, types, leaves, swaps].map((x) => x.error).find(Boolean);

  const [note, setNote] = useState("");
  if (loading) return <p className="muted">{t("載入中…", "Loading…")}</p>;

  return (
    <>
      <h1>{t("請假與換班", "Leave & shift swaps")}</h1>
      <p className="muted">
        {t(
          "請假由本人申請，主管核准後，班表上該期間自動變成「休（請假）」。換班是同一天兩個人互換整個班（含負責機械與加班）：對方先同意，再由主管核准，核准後班表才會改。部門主管只核准自己部門的人。",
          "Leave is requested by the employee; once the manager approves, the roster shows those days as leave. A swap exchanges two people's whole shifts on the same day: the other person agrees first, then a manager approves, and only then is the roster changed."
        )}
      </p>
      {(loadError || msg) && <p className="error">{loadError || msg}</p>}
      {okMsg && <p className="muted">{okMsg}</p>}
      {!me && !tenant.canEdit && (
        <p className="notice">{t("你的帳號還沒有對應到員工，不能自己申請。請擁有者或管理員到「設定 → 成員」對應。", "Your account is not linked to an employee, so you cannot request. Ask an owner or admin to link it under Settings → Members.")}</p>
      )}

      {(pendingLeaves.length > 0 || swapsForMe.length > 0 || swapsForManager.length > 0) && (
        <div className="card">
          <h3>{t("待我處理", "Waiting for me")}</h3>
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder={t("核准／退回備註（選填）", "Note for approve/reject (optional)")} aria-label={t("備註", "Note")} style={{ maxWidth: 360 }} />
          <table>
            <tbody>
              {swapsForMe.map((s) => (
                <tr key={s.id}>
                  <td><span className="badge info">{t("換班：請你同意", "Swap: your answer")}</span></td>
                  <td>{s.work_date}　{empName(s.requester_id)}（{shiftText(s.requester_slot_id, s.requester_equipment_id)}）⇄ {t("你", "you")}（{shiftText(s.partner_slot_id, s.partner_equipment_id)}）{s.reason ? `　${s.reason}` : ""}</td>
                  <td className="row-actions">
                    <button className="primary" disabled={busy} onClick={() => run(() => supabase.rpc("respond_swap", { p_id: s.id, p_accept: true }), t("已同意，等主管核准。", "Accepted; waiting for a manager."))}>{t("同意", "Accept")}</button>
                    <button disabled={busy} onClick={() => run(() => supabase.rpc("respond_swap", { p_id: s.id, p_accept: false }), t("已拒絕。", "Declined."))}>{t("拒絕", "Decline")}</button>
                  </td>
                </tr>
              ))}
              {swapsForManager.map((s) => (
                <tr key={s.id}>
                  <td><span className="badge info">{t("換班：待核准", "Swap: approval")}</span></td>
                  <td>{s.work_date}　{empName(s.requester_id)}（{shiftText(s.requester_slot_id, s.requester_equipment_id)}）⇄ {empName(s.partner_id)}（{shiftText(s.partner_slot_id, s.partner_equipment_id)}）{s.reason ? `　${s.reason}` : ""}</td>
                  <td className="row-actions">
                    <button className="primary" disabled={busy} onClick={() => run(() => supabase.rpc("decide_swap", { p_id: s.id, p_approve: true, p_note: note }), t("已核准，班表已互換。", "Approved; the roster was updated."), () => setNote(""))}>{t("核准", "Approve")}</button>
                    <button disabled={busy} onClick={() => run(() => supabase.rpc("decide_swap", { p_id: s.id, p_approve: false, p_note: note }), t("已退回。", "Rejected."), () => setNote(""))}>{t("退回", "Reject")}</button>
                  </td>
                </tr>
              ))}
              {pendingLeaves.map((l) => (
                <tr key={l.id}>
                  <td><span className="badge info">{t("請假：待核准", "Leave: approval")}</span></td>
                  <td>{empName(l.employee_id)}　{typeName(l.leave_type_id)}　{l.start_date}～{l.end_date}（{l.hours} h）{l.reason ? `　${l.reason}` : ""}</td>
                  <td className="row-actions">
                    <button className="primary" disabled={busy} onClick={() => run(() => supabase.rpc("decide_leave", { p_id: l.id, p_approve: true, p_note: note }), t("已核准，班表已標示請假。", "Approved; the roster shows leave."), () => setNote(""))}>{t("核准", "Approve")}</button>
                    <button disabled={busy} onClick={() => run(() => supabase.rpc("decide_leave", { p_id: l.id, p_approve: false, p_note: note }), t("已退回。", "Rejected."), () => setNote(""))}>{t("退回", "Reject")}</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="card" style={{ marginTop: 12 }}>
        <h3>{t("申請請假", "Request leave")}</h3>
        <div className="actions" style={{ alignItems: "end", flexWrap: "wrap" }}>
          {(tenant.canEdit || active.length > 1) && (
            <label className="muted">{t("員工", "Employee")}<br />
              <select style={{ width: "auto" }} value={lEmp} onChange={(e) => setLf({ ...lf, emp: e.target.value })}>
                {!lEmp && <option value="">—</option>}
                {(tenant.canEdit ? active : active.filter((e) => e.id === me?.id || true)).map((e) => <option key={e.id} value={e.id}>{e.employee_no} {e.full_name}</option>)}
              </select>
            </label>
          )}
          <label className="muted">{t("假別", "Type")}<br />
            <select style={{ width: "auto" }} value={lf.type} onChange={(e) => setLf({ ...lf, type: e.target.value })}>
              <option value="">—</option>
              {types.rows.filter((x) => x.is_active).map((x) => <option key={x.id} value={x.id}>{nameOf(x)}{x.is_paid ? "" : t("（無薪）", " (unpaid)")}</option>)}
            </select>
          </label>
          <label className="muted">{t("開始日", "From")}<br /><input type="date" value={lf.start} onChange={(e) => setLf({ ...lf, start: e.target.value, end: lf.end < e.target.value ? e.target.value : lf.end, hours: String(8 * (dayDiff(e.target.value, lf.end < e.target.value ? e.target.value : lf.end) + 1)) })} /></label>
          <label className="muted">{t("結束日", "To")}<br /><input type="date" value={lf.end} min={lf.start} onChange={(e) => setLf({ ...lf, end: e.target.value, hours: String(8 * (dayDiff(lf.start, e.target.value) + 1)) })} /></label>
          <label className="muted">{t("時數", "Hours")}<br /><input type="number" min={0.5} step={0.5} style={{ width: 80 }} value={lf.hours} onChange={(e) => setLf({ ...lf, hours: e.target.value })} /></label>
          <label className="muted" style={{ flex: 1, minWidth: 160 }}>{t("原因", "Reason")}<br /><input value={lf.reason} onChange={(e) => setLf({ ...lf, reason: e.target.value })} /></label>
          <button className="primary" disabled={busy || !lEmp || !lf.type || !(Number(lf.hours) > 0)} onClick={submitLeave}>{t("送出", "Submit")}</button>
        </div>
      </div>

      <div className="card" style={{ marginTop: 12 }}>
        <h3>{t("申請換班", "Request a swap")}</h3>
        <div className="actions" style={{ alignItems: "end", flexWrap: "wrap" }}>
          {tenant.canEdit && (
            <label className="muted">{t("申請人", "Requester")}<br />
              <select style={{ width: "auto" }} value={sEmp} onChange={(e) => setSf({ ...sf, emp: e.target.value })}>
                {!sEmp && <option value="">—</option>}
                {active.map((e) => <option key={e.id} value={e.id}>{e.employee_no} {e.full_name}</option>)}
              </select>
            </label>
          )}
          <label className="muted">{t("日期", "Date")}<br /><input type="date" value={sf.date} min={today()} onChange={(e) => setSf({ ...sf, date: e.target.value })} /></label>
          <label className="muted">{t("和誰換", "Swap with")}<br />
            <select style={{ width: "auto" }} value={sf.partner} onChange={(e) => setSf({ ...sf, partner: e.target.value })}>
              <option value="">—</option>
              {active.filter((e) => e.id !== sEmp).map((e) => <option key={e.id} value={e.id}>{e.employee_no} {e.full_name}</option>)}
            </select>
          </label>
          <label className="muted" style={{ flex: 1, minWidth: 160 }}>{t("原因", "Reason")}<br /><input value={sf.reason} onChange={(e) => setSf({ ...sf, reason: e.target.value })} /></label>
          <button className="primary" disabled={busy || !sEmp || !sf.partner} onClick={submitSwap}>{t("送出", "Submit")}</button>
        </div>
        {sEmp && sf.partner && (
          <p className="muted">
            {t("當天的班：", "Shifts that day: ")}
            {[sEmp, sf.partner].map((id) => {
              const e = preview.find((x) => x.employee_id === id);
              return <span key={id} style={{ marginRight: 16 }}>{empName(id)} → <b>{e ? (e.leave_request_id ? t("請假", "Leave") : shiftText(e.slot_id, e.equipment_id)) : t("尚未排班", "not rostered")}</b></span>;
            })}
          </p>
        )}
      </div>

      <h3 style={{ marginTop: 20 }}>{t("請假紀錄", "Leave requests")}</h3>
      <div style={{ overflowX: "auto" }}>
        <table>
          <thead><tr><th>{t("員工", "Employee")}</th><th>{t("假別", "Type")}</th><th>{t("期間", "Period")}</th><th>{t("時數", "Hours")}</th><th>{t("原因", "Reason")}</th><th>{t("狀態", "Status")}</th><th /></tr></thead>
          <tbody>
            {leaves.rows.length === 0 && <tr><td colSpan={7} className="muted">{t("沒有紀錄。", "No records.")}</td></tr>}
            {leaves.rows.map((l) => (
              <tr key={l.id}>
                <td>{empName(l.employee_id)}</td>
                <td>{typeName(l.leave_type_id)}</td>
                <td>{l.start_date}{l.end_date !== l.start_date ? `～${l.end_date}` : ""}</td>
                <td>{l.hours}</td>
                <td>{l.reason ?? ""}{l.decision_note ? <span className="muted">　（{l.decision_note}）</span> : null}</td>
                <td><span className={`badge ${badge(l.status)}`}>{LS[l.status]}</span></td>
                <td className="row-actions">
                  {(l.status === "pending" || (l.status === "approved" && canDecide(l.employee_id))) && (l.employee_id === me?.id || canDecide(l.employee_id)) && (
                    <button disabled={busy} onClick={() => run(() => supabase.rpc("cancel_leave", { p_id: l.id }), t("已取消。", "Cancelled."))}>{t("取消", "Cancel")}</button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h3 style={{ marginTop: 20 }}>{t("換班紀錄", "Shift swaps")}</h3>
      <div style={{ overflowX: "auto" }}>
        <table>
          <thead><tr><th>{t("日期", "Date")}</th><th>{t("申請人", "Requester")}</th><th>{t("對象", "Partner")}</th><th>{t("原因", "Reason")}</th><th>{t("狀態", "Status")}</th><th /></tr></thead>
          <tbody>
            {swaps.rows.length === 0 && <tr><td colSpan={6} className="muted">{t("沒有紀錄。", "No records.")}</td></tr>}
            {swaps.rows.map((s) => (
              <tr key={s.id}>
                <td>{s.work_date}</td>
                <td>{empName(s.requester_id)}（{shiftText(s.requester_slot_id, s.requester_equipment_id)}）</td>
                <td>{empName(s.partner_id)}（{shiftText(s.partner_slot_id, s.partner_equipment_id)}）</td>
                <td>{s.reason ?? ""}{s.decision_note ? <span className="muted">　（{s.decision_note}）</span> : null}</td>
                <td><span className={`badge ${badge(s.status)}`}>{SS[s.status]}</span></td>
                <td className="row-actions">
                  {s.status.startsWith("pending") && (s.requester_id === me?.id || tenant.canEdit) && (
                    <button disabled={busy} onClick={() => run(() => supabase.rpc("cancel_swap", { p_id: s.id }), t("已取消。", "Cancelled."))}>{t("取消", "Cancel")}</button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {tenant.canEdit && (
        <>
          <h3 style={{ marginTop: 28 }}>{t("假別設定", "Leave types")}</h3>
          <p className="muted">{t("預設有特休、事假、病假、公假、婚假、喪假、產假，可自行新增或停用。「有薪」之後給薪資用。已被使用的假別請用「停用」。", "Defaults can be edited. Paid/unpaid will be used by payroll later. Deactivate types already in use.")}</p>
          <CrudTable
            table="leave_types"
            rows={types.rows}
            reload={types.reload}
            addLabel={t("新增假別", "Add leave type")}
            defaults={{ sort_order: "10", is_paid: "true" }}
            fields={[
              { key: "code", label: t("代碼", "Code"), required: true },
              { key: "name", label: t("名稱", "Name"), required: true, bilingual: true },
              { key: "is_paid", label: t("有薪", "Paid"), type: "select", options: [{ value: "true", label: t("有薪", "Paid") }, { value: "false", label: t("無薪", "Unpaid") }], format: (r) => (r.is_paid ? t("有薪", "Paid") : t("無薪", "Unpaid")) },
              { key: "sort_order", label: t("排序", "Sort"), type: "number" },
            ]}
          />
        </>
      )}
    </>
  );
}
