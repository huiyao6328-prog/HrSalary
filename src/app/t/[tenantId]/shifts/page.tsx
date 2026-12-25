"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import CrudTable from "@/components/CrudTable";
import { currentPrimary } from "@/lib/assign";
import { dbErrorMessage } from "@/lib/errors";
import { useI18n } from "@/lib/i18n";
import { exportRosterXlsx, monthDays } from "@/lib/rosterXlsx";
import { addDaysIso, hhmm, mondayOf, patternHours, slotHours, weekDates } from "@/lib/shifts";
import { supabase } from "@/lib/supabase";
import { useTenant } from "@/lib/tenant";
import { Row, codeName, today, useRows } from "@/lib/useRows";

const REST = "__rest__";

export default function ShiftsPage() {
  const tenant = useTenant();
  const { t, nameOf } = useI18n();
  const depts = useRows("departments", tenant.id, [{ column: "sort_order" }, { column: "code" }]);
  const patterns = useRows("shift_patterns", tenant.id, [{ column: "code" }]);
  const slots = useRows("shift_slots", tenant.id, [{ column: "sort_order" }]);
  const positions = useRows("job_positions", tenant.id);
  const employees = useRows("employees", tenant.id, [{ column: "employee_no" }]);
  const assignments = useRows("employee_assignments", tenant.id);
  const equipment = useRows("equipment", tenant.id, [{ column: "code" }]);
  const managed = useRows("department_managers", tenant.id);
  const [overrides, setOverrides] = useState<Row[]>([]);
  const [sel, setSel] = useState<{ emp: string; date: string } | null>(null);
  const publications = useRows("roster_publications", tenant.id);
  const [view, setView] = useState<"week" | "month">("week");
  const [dayView, setDayView] = useState<string | null>(null);
  const [month, setMonth] = useState(today().slice(0, 7));
  const [monthEntries, setMonthEntries] = useState<Row[]>([]);
  const [monthOverrides, setMonthOverrides] = useState<Row[]>([]);
  const [machineFilter, setMachineFilter] = useState("");
  const [deptId, setDeptId] = useState("");
  const [week, setWeek] = useState(mondayOf(today()));
  const [entries, setEntries] = useState<Row[]>([]);
  const [exportMonth, setExportMonth] = useState(today().slice(0, 7));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const all = [depts, patterns, slots, positions, employees, assignments, equipment, managed, publications];
  const loadError = all.map((x) => x.error).find(Boolean);

  const days = weekDates(week);
  const loadEntries = useCallback(async () => {
    const { data, error } = await supabase
      .from("roster_entries")
      .select("*")
      .eq("tenant_id", tenant.id)
      .gte("work_date", week)
      .lte("work_date", addDaysIso(week, 6));
    if (error) setMsg(dbErrorMessage(error));
    else setEntries((data ?? []) as Row[]);
    const o = await supabase
      .from("equipment_run_overrides")
      .select("*")
      .eq("tenant_id", tenant.id)
      .gte("run_date", week)
      .lte("run_date", addDaysIso(week, 6));
    if (!o.error) setOverrides((o.data ?? []) as Row[]);
  }, [tenant.id, week]);
  useEffect(() => {
    loadEntries();
  }, [loadEntries]);
  useEffect(() => {
    if (view !== "month") return;
    let live = true;
    const md = monthDays(month);
    Promise.all([
      supabase.from("roster_entries").select("*").eq("tenant_id", tenant.id).gte("work_date", md[0]).lte("work_date", md[md.length - 1]),
      supabase.from("equipment_run_overrides").select("*").eq("tenant_id", tenant.id).gte("run_date", md[0]).lte("run_date", md[md.length - 1]),
    ]).then(([a, o]) => {
      if (!live) return;
      if (a.error) setMsg(dbErrorMessage(a.error));
      else setMonthEntries((a.data ?? []) as Row[]);
      if (!o.error) setMonthOverrides((o.data ?? []) as Row[]);
    });
    return () => {
      live = false;
    };
  }, [view, month, tenant.id]);

  const dept = depts.rows.find((d) => d.id === (deptId || depts.rows.find((x) => x.is_active)?.id));
  const pattern = patterns.rows.find((p) => p.is_active && p.department_id === dept?.id);
  const pSlots = useMemo(() => slots.rows.filter((s) => s.pattern_id === pattern?.id).sort((a, b) => a.sort_order - b.sort_order), [slots.rows, pattern?.id]);

  // 這個部門本週一有主要任職的在職員工
  const deptPositions = new Set(positions.rows.filter((p) => p.department_id === dept?.id).map((p) => p.id));
  const people = employees.rows.filter((e) => {
    if (e.status !== "active") return false;
    const a = currentPrimary(assignments.rows, e.id, week);
    return !!a && deptPositions.has(a.position_id);
  });
  // 能排這個部門班表的人：擁有者／管理員／人資，或被指定管這個部門的部門主管
  const canRoster = tenant.canEdit || managed.rows.some((m) => m.user_id === tenant.userId && m.department_id === dept?.id);
  const published = !!dept && publications.rows.some((x) => x.department_id === dept.id && x.week_start === week);
  const lockMsg = t("這週班表已發布。要修改請先按「取消發布」。", "This week is published. Unpublish it before editing.");
  const machines = equipment.rows.filter((m) => m.department_id === dept?.id && m.is_active && m.status !== "retired");
  const machinePattern = (m: Row) => patterns.rows.find((p) => p.id === m.shift_pattern_id);
  /** 機械某天（整天基準）是否開機：先看當天整天例外，再看每週開機日 */
  const baseRun = (m: Row, date: string, ovs: Row[] = overrides) => {
    const o = ovs.find((x) => x.equipment_id === m.id && x.run_date === date && !x.slot_id);
    if (o) return o.is_running as boolean;
    return ((m.run_weekdays as number[]) ?? []).includes(new Date(date + "T00:00:00").getDay());
  };
  /** 某班是否開機：單一班別的例外優先，其次整天例外，最後每週開機日 */
  const runsSlot = (m: Row, date: string, slotId: string, ovs: Row[] = overrides) => {
    const o = ovs.find((x) => x.equipment_id === m.id && x.run_date === date && x.slot_id === slotId);
    return o ? (o.is_running as boolean) : baseRun(m, date, ovs);
  };
  const machineSlots = (m: Row) => slots.rows.filter((x) => x.pattern_id === m.shift_pattern_id).sort((a, b) => a.sort_order - b.sort_order);
  /** 當天有沒有任何一班開機 */
  const runs = (m: Row, date: string, ovs: Row[] = overrides) => {
    const ms = machineSlots(m);
    return ms.length ? ms.some((x) => runsSlot(m, date, x.id, ovs)) : baseRun(m, date, ovs);
  };
  const entryOf = (empId: string, date: string) => entries.find((e) => e.employee_id === empId && e.work_date === date);
  const slotOf = (id: string | null) => pSlots.find((s) => s.id === id);

  async function create(n: 2 | 3) {
    if (!dept) return;
    setBusy(true);
    setMsg("");
    const { error } = await supabase.rpc("create_shift_pattern", { p_tenant: tenant.id, p_department: dept.id, p_shifts: n });
    setBusy(false);
    if (error) setMsg(dbErrorMessage(error));
    else {
      await patterns.reload();
      await slots.reload();
    }
  }

  async function cycle(empId: string, date: string) {
    if (!canRoster || pSlots.length === 0) return;
    if (published) return setMsg(lockMsg);
    if (entryOf(empId, date)?.leave_request_id) {
      setMsg(t("這天是已核准的請假。要改請到「請假與換班」取消請假。", "This day is approved leave. Cancel the leave under Leave & swaps to change it."));
      return;
    }
    setMsg("");
    setSel({ emp: empId, date });
  }

  /** 儲存選取格：班別（"" 未排、REST 休、其他為班別 id）、負責機械、加班 */
  async function saveCell(empId: string, date: string, patch: { slot?: string; equipment?: string; ot?: number }) {
    const cur = entryOf(empId, date);
    let slot_id: string | null = cur?.slot_id ?? null;
    let equipment_id: string | null = cur?.equipment_id ?? null;
    let overtime_hours = Number(cur?.overtime_hours ?? 0);
    let overtime_source: string = cur?.overtime_source ?? "manual";
    const key = patch.slot !== undefined ? patch.slot : !cur ? "" : cur.slot_id ? cur.slot_id : REST;
    if (patch.slot !== undefined) {
      slot_id = patch.slot === "" || patch.slot === REST ? null : patch.slot;
      if (!slot_id) {
        equipment_id = null;
        overtime_hours = 0;
        overtime_source = "manual";
      }
    }
    if (patch.equipment !== undefined) {
      equipment_id = patch.equipment || null;
      const m = machines.find((x) => x.id === equipment_id);
      if (m) {
        overtime_hours = Number(m.fixed_overtime_hours ?? 0); // 加班跟機械走
        overtime_source = "machine";
      }
    }
    if (patch.ot !== undefined) {
      overtime_hours = patch.ot;
      overtime_source = "manual";
    }
    setBusy(true);
    setMsg("");
    const res =
      key === "" && patch.slot !== undefined
        ? cur
          ? await supabase.from("roster_entries").delete().eq("id", cur.id).eq("tenant_id", tenant.id)
          : { error: null }
        : await supabase
            .from("roster_entries")
            .upsert({ tenant_id: tenant.id, employee_id: empId, work_date: date, slot_id, equipment_id, overtime_hours, overtime_source }, { onConflict: "tenant_id,employee_id,work_date" });
    if (res.error) setMsg(dbErrorMessage(res.error));
    else await loadEntries();
    setBusy(false);
  }

  /** 開機計畫：點某機械某天，在「照計畫／全天停機／全天加開」之間切換 */
  async function toggleRun(m: Row, date: string) {
    if (!canRoster) return;
    if (published) return setMsg(lockMsg);
    const o = overrides.find((x) => x.equipment_id === m.id && x.run_date === date && !x.slot_id);
    const planned = ((m.run_weekdays as number[]) ?? []).includes(new Date(date + "T00:00:00").getDay());
    setBusy(true);
    setMsg("");
    // 這天有單一班別的例外：整天按鈕先把它們全部清掉（回到計畫）；整天的設定不和單班例外並存
    const hadSlotOverrides = overrides.some((x) => x.equipment_id === m.id && x.run_date === date && x.slot_id);
    if (hadSlotOverrides) {
      const clr = await supabase.from("equipment_run_overrides").delete().eq("tenant_id", tenant.id).eq("equipment_id", m.id).eq("run_date", date).not("slot_id", "is", null);
      if (clr.error) setMsg(dbErrorMessage(clr.error));
      else await loadEntries();
      setBusy(false);
      return;
    }
    let res;
    if (!o) res = await supabase.from("equipment_run_overrides").insert({ tenant_id: tenant.id, equipment_id: m.id, run_date: date, is_running: !planned });
    else res = await supabase.from("equipment_run_overrides").delete().eq("id", o.id).eq("tenant_id", tenant.id);
    if (res.error) setMsg(dbErrorMessage(res.error));
    else await loadEntries();
    setBusy(false);
  }

  /** 只停（或只加開）某一班：點一次建立例外，再點一次取消例外 */
  async function toggleSlotRun(m: Row, date: string, slotId: string) {
    if (!canRoster) return;
    if (published) return setMsg(lockMsg);
    const o = overrides.find((x) => x.equipment_id === m.id && x.run_date === date && x.slot_id === slotId);
    setBusy(true);
    setMsg("");
    const res = o
      ? await supabase.from("equipment_run_overrides").delete().eq("id", o.id).eq("tenant_id", tenant.id)
      : await supabase.from("equipment_run_overrides").insert({ tenant_id: tenant.id, equipment_id: m.id, run_date: date, slot_id: slotId, is_running: !baseRun(m, date) });
    if (res.error) setMsg(dbErrorMessage(res.error));
    else await loadEntries();
    setBusy(false);
  }

  async function togglePublish() {
    if (!dept) return;
    setBusy(true);
    setMsg("");
    const res = published
      ? await supabase.from("roster_publications").delete().eq("tenant_id", tenant.id).eq("department_id", dept.id).eq("week_start", week)
      : await supabase.from("roster_publications").insert({ tenant_id: tenant.id, department_id: dept.id, week_start: week });
    if (res.error) setMsg(dbErrorMessage(res.error));
    else await publications.reload();
    setBusy(false);
  }

  async function saveMachine(m: Row, patch: Record<string, unknown>) {
    setBusy(true);
    setMsg("");
    const { error } = await supabase.from("equipment").update(patch).eq("id", m.id).eq("tenant_id", tenant.id);
    if (error) setMsg(dbErrorMessage(error));
    else await equipment.reload();
    setBusy(false);
  }

  async function exportMonthXlsx() {
    if (!dept || !pattern) return;
    setBusy(true);
    setMsg("");
    const md = monthDays(exportMonth);
    const { data, error } = await supabase
      .from("roster_entries")
      .select("*")
      .eq("tenant_id", tenant.id)
      .gte("work_date", md[0])
      .lte("work_date", md[md.length - 1]);
    if (error) {
      setBusy(false);
      return setMsg(dbErrorMessage(error));
    }
    // 匯出的人員：該月初或月底在這個部門有主要任職的在職員工
    const first = md[0];
    const last = md[md.length - 1];
    const monthPeople = employees.rows.filter((e) => {
      if (e.status !== "active") return false;
      return [first, last].some((d) => {
        const a = currentPrimary(assignments.rows, e.id, d);
        return !!a && deptPositions.has(a.position_id);
      });
    });
    const monthEntries = ((data ?? []) as Row[]).filter((e) => monthPeople.some((p) => p.id === e.employee_id));
    const [y, m] = exportMonth.split("-");
    await exportRosterXlsx({
      title: t(`${nameOf(dept)}　${y} 年 ${Number(m)} 月班表`, `${nameOf(dept)} roster ${y}-${m}`),
      month: exportMonth,
      people: monthPeople.map((p) => ({ id: p.id, no: p.employee_no, name: p.full_name })),
      slots: pSlots,
      entries: monthEntries,
      machines: Object.fromEntries(equipment.rows.map((m) => [m.id, m.code as string])),
      labels: {
        employee: t("人員", "Employee"),
        off: t("休", "Off"),
        leave: t("假", "Leave"),
        days: t("上班天數", "Work days"),
        offDays: t("休息天數", "Off days"),
        hours: t("工時", "Hours"),
        shiftCol: t("班別", "Shift"),
        filled: t("每天每班 已排／需求", "Filled / required per shift"),
        legend: t("班別說明", "Shift legend"),
      },
      fileName: `roster_${dept.code}_${exportMonth}.xlsx`,
    });
    setBusy(false);
  }

  const cellText = (empId: string, date: string) => {
    const e = entryOf(empId, date);
    if (!e) return "";
    if (e.leave_request_id) return t("假", "Leave");
    if (!e.slot_id) return t("休", "Off");
    const m = machines.find((x) => x.id === e.equipment_id);
    const ot = Number(e.overtime_hours ?? 0);
    return `${slotOf(e.slot_id)?.code ?? "?"}${m ? " " + m.code : ""}${ot ? ` +${ot}${e.overtime_source === "manual" && m && ot !== Number(m.fixed_overtime_hours ?? 0) ? "*" : ""}` : ""}`;
  };
  const cellStyle = (empId: string, date: string) => {
    const e = entryOf(empId, date);
    if (!e) return { background: "#fff" };
    if (e.leave_request_id) return { background: "#f9d7e3" };
    if (!e.slot_id) return { background: "#e4e7eb" };
    const i = pSlots.findIndex((s) => s.id === e.slot_id);
    return { background: ["#fff1c2", "#ffd9b8", "#cfe3ff"][Math.max(0, i) % 3] };
  };
  const dayName = (d: string) => ["日", "一", "二", "三", "四", "五", "六"][new Date(d + "T00:00:00").getDay()];

  if (all.some((x) => x.loading)) return <p className="muted">{t("載入中…", "Loading…")}</p>;

  return (
    <>
      <h1>{t("班制與班表", "Shifts & roster")}</h1>
      <p className="muted">
        {t(
          "班制設在部門：每個部門同時只有一個使用中的班制（二班制或三班制），每個班別有時段與每班需求人數。班表以週為單位，點格子切換：未排 → 各班別 → 休。人力檢查會標出每天每班不足的人數。",
          "Shift patterns are set per department (two- or three-shift), each shift with its hours and required headcount. The roster is weekly: click a cell to cycle blank → shifts → off. The check below flags shortfalls per shift per day."
        )}
      </p>
      {(loadError || msg) && <p className="error">{loadError || msg}</p>}
      <div className="toolbar">
        <label className="muted">
          {t("部門", "Department")}{" "}
          <select value={dept?.id ?? ""} onChange={(e) => setDeptId(e.target.value)}>
            {depts.rows
              .filter((d) => d.is_active)
              .map((d) => (
                <option key={d.id} value={d.id}>
                  {codeName(d)}
                </option>
              ))}
          </select>
        </label>
      </div>

      {pattern && (
        <div className="actions">
          <button className={view === "week" ? "primary" : ""} onClick={() => setView("week")}>{t("週班表", "Week")}</button>
          <button className={view === "month" ? "primary" : ""} onClick={() => setView("month")}>{t("月班表", "Month")}</button>
        </div>
      )}

      {!pattern && dept && (
        <div className="card">
          <p>{t(`「${nameOf(dept)}」還沒有班制。`, `"${nameOf(dept)}" has no shift pattern yet.`)}</p>
          {tenant.canEdit ? (
            <div className="actions">
              <button className="primary" disabled={busy} onClick={() => create(2)}>
                {t("建立二班制", "Create two-shift")}
              </button>
              <button className="primary" disabled={busy} onClick={() => create(3)}>
                {t("建立三班制", "Create three-shift")}
              </button>
            </div>
          ) : (
            <p className="muted">{t("需要人資或管理員來建立。", "An HR user or admin can create it.")}</p>
          )}
        </div>
      )}

      {pattern && view === "month" && (() => {
        const md = monthDays(month);
        const first = md[0];
        const last = md[md.length - 1];
        const mPeople = employees.rows.filter((e) => {
          if (e.status !== "active") return false;
          return [first, last].some((d) => {
            const a = currentPrimary(assignments.rows, e.id, d);
            return !!a && deptPositions.has(a.position_id);
          });
        });
        const mEntries = monthEntries.filter((e) => mPeople.some((p) => p.id === e.employee_id));
        const filterM = machines.find((m) => m.id === machineFilter);
        const shown = filterM ? mPeople.filter((p) => mEntries.some((e) => e.employee_id === p.id && e.equipment_id === filterM.id)) : mPeople;
        const eOf = (emp: string, d: string) => mEntries.find((e) => e.employee_id === emp && e.work_date === d);

        const text = (e: Row | undefined) => {
          if (!e) return "";
          if (e.leave_request_id) return t("假", "Leave");
          if (!e.slot_id) return t("休", "Off");
          const sl = pSlots.find((x) => x.id === e.slot_id);
          const ot = Number(e.overtime_hours ?? 0);
          return `${sl?.code ?? "?"}${ot ? "+" + ot : ""}`;
        };
        const bg = (e: Row | undefined) => {
          if (!e) return undefined;
          if (e.leave_request_id) return "#f9d7e3";
          if (!e.slot_id) return "#e4e7eb";
          return ["#fff1c2", "#ffd9b8", "#cfe3ff"][Math.max(0, pSlots.findIndex((x) => x.id === e.slot_id)) % 3];
        };
        const [yy, mm] = month.split("-").map(Number);
        const shiftMonth = (n: number) => {
          const d = new Date(yy, mm - 1 + n, 1);
          setMonth(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`);
        };
        return (
          <>
            <h2>{nameOf(pattern)}　<span className="muted">{t("月班表（唯讀，要改請回週班表）", "Month view (read-only; edit in the week view)")}</span></h2>
            <div className="toolbar">
              <button onClick={() => shiftMonth(-1)}>{t("上個月", "Previous")}</button>
              <input type="month" style={{ width: "auto" }} value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} aria-label={t("月份", "Month")} />
              <button onClick={() => shiftMonth(1)}>{t("下個月", "Next")}</button>
              <label className="muted">
                {t("機械", "Machine")}{" "}
                <select style={{ width: "auto" }} value={machineFilter} onChange={(e) => setMachineFilter(e.target.value)}>
                  <option value="">{t("全部", "All")}</option>
                  {machines.map((m) => <option key={m.id} value={m.id}>{m.code} {nameOf(m)}</option>)}
                </select>
              </label>
            </div>
            <div style={{ overflowX: "auto" }}>
              <table style={{ fontSize: 12 }}>
                <thead>
                  <tr>
                    <th>{t("人員", "Employee")}</th>
                    {md.map((d) => (
                      <th key={d} style={{ textAlign: "center", padding: "4px 2px", minWidth: 34 }}>
                        <div>{Number(d.slice(8))}</div>
                        <div className="muted">{dayName(d)}</div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {shown.length === 0 && <tr><td colSpan={md.length + 1} className="muted">{t("沒有符合的人員。", "No matching employees.")}</td></tr>}
                  {shown.map((p) => (
                    <tr key={p.id}>
                      <td style={{ whiteSpace: "nowrap" }}>{p.employee_no} {p.full_name}</td>
                      {md.map((d) => {
                        const e = eOf(p.id, d);
                        const hit = filterM && e?.equipment_id === filterM.id;
                        return <td key={d} style={{ textAlign: "center", padding: "4px 2px", background: bg(e), fontWeight: hit ? 700 : 400, outline: hit ? "2px solid var(--primary)" : undefined }}>{text(e)}</td>;
                      })}
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  {filterM ? (
                    <>
                      {(slots.rows.filter((x) => x.pattern_id === filterM.shift_pattern_id).sort((a, b) => a.sort_order - b.sort_order)).map((sl) => (
                        <tr key={sl.id}>
                          <td><b>{filterM.code} {sl.code}</b> {t("已排／需求", "filled / required")}</td>
                          {md.map((d) => {
                            if (!runsSlot(filterM, d, sl.id, monthOverrides)) return <td key={d} className="muted" style={{ textAlign: "center" }}>—</td>;
                            const n = mEntries.filter((e) => e.work_date === d && e.equipment_id === filterM.id && e.slot_id === sl.id).length;
                            const need = Number(filterM.operator_count ?? 1);
                            return <td key={d} style={{ textAlign: "center", padding: "4px 2px", background: n < need ? "#fff3cd" : undefined, color: n < need ? "#8a4b00" : "#0b6b3a", fontWeight: 700 }}>{n}/{need}</td>;
                          })}
                        </tr>
                      ))}
                    </>
                  ) : (
                    pSlots.map((sl) => (
                      <tr key={sl.id}>
                        <td><b>{sl.code}</b> {t("已排／需求", "filled / required")}</td>
                        {md.map((d) => {
                          const n = mEntries.filter((e) => e.work_date === d && e.slot_id === sl.id).length;
                          const short = n < sl.required_people;
                          return <td key={d} style={{ textAlign: "center", padding: "4px 2px", background: short ? "#fff3cd" : undefined, color: short ? "#8a4b00" : "#0b6b3a", fontWeight: 700 }}>{n}/{sl.required_people}</td>;
                        })}
                      </tr>
                    ))
                  )}
                </tfoot>
              </table>
            </div>
          </>
        );
      })()}

      {pattern && view === "week" && (
        <>
          <h2>
            {nameOf(pattern)}　<span className="muted">{t(`每天運轉 ${patternHours(pSlots)} 小時`, `${patternHours(pSlots)} h/day`)}</span>
          </h2>
          <CrudTable
            table="shift_slots"
            rows={pSlots}
            reload={slots.reload}
            activeField={null}
            fixed={{ pattern_id: pattern.id }}
            addLabel={t("新增班別", "Add shift")}
            defaults={{ required_people: "1", sort_order: String(pSlots.length + 1), start_time: "08:00", end_time: "16:00" }}
            allowDelete={() => t("確定刪除這個班別？已排進班表的紀錄會讓刪除失敗。", "Delete this shift? It fails if the roster uses it.")}
            fields={[
              { key: "code", label: t("代碼", "Code"), required: true, placeholder: t("早、中、晚", "e.g. Day") },
              { key: "name", label: t("名稱", "Name"), required: true, bilingual: true },
              { key: "start_time", label: t("開始", "Start"), required: true, placeholder: "08:00", format: (r) => hhmm(r.start_time) },
              {
                key: "end_time",
                label: t("結束", "End"),
                required: true,
                placeholder: "16:00",
                hint: t("00:00 代表午夜；結束比開始早代表跨日", "00:00 = midnight; an earlier end means next day"),
                format: (r) => hhmm(r.end_time),
              },
              { key: "required_people", label: t("每班需求人數", "Required per shift"), type: "number", required: true },
              { key: "sort_order", label: t("順序", "Order"), type: "number", hideInList: true },
              { key: "hours", label: t("工時", "Hours"), hideInForm: true, format: (r) => `${slotHours(r)} h`, sortValue: (r) => slotHours(r) },
            ]}
          />

          <h2 style={{ marginTop: 28 }}>{t("週班表", "Weekly roster")}</h2>
          <div className="toolbar">
            <button onClick={() => setWeek(addDaysIso(week, -7))}>{t("上一週", "Previous")}</button>
            <b>
              {days[0]} ～ {days[6]}
            </b>
            <button onClick={() => setWeek(addDaysIso(week, 7))}>{t("下一週", "Next")}</button>
            <button onClick={() => setWeek(mondayOf(today()))}>{t("本週", "This week")}</button>
            {published ? <span className="badge info">{t("已發布", "Published")}</span> : <span className="badge warn">{t("草稿", "Draft")}</span>}
            {canRoster && (
              <button disabled={busy} onClick={togglePublish}>{published ? t("取消發布", "Unpublish") : t("發布這週", "Publish week")}</button>
            )}
            <span style={{ flex: 1 }} />
            <label className="muted">
              {t("匯出月份", "Month")} <input type="month" value={exportMonth} onChange={(e) => setExportMonth(e.target.value)} />
            </label>
            <button disabled={busy || !exportMonth} onClick={exportMonthXlsx}>
              {t("匯出 Excel", "Export Excel")}
            </button>
          </div>
          {!canRoster && !published && <p className="notice">{t("這週的班表還沒有發布，發布後才看得到。", "This week's roster has not been published yet.")}</p>}
          <div style={{ overflowX: "auto" }}>
            <table>
              <thead>
                <tr>
                  <th>{t("人員", "Employee")}</th>
                  {days.map((d) => (
                    <th key={d} style={{ textAlign: "center" }}>
                      {d.slice(5)}（{dayName(d)}）
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {people.length === 0 && (
                  <tr>
                    <td colSpan={8} className="muted">
                      {t("這個部門這週沒有在職的主要任職員工。", "No employees with a current primary assignment in this department this week.")}
                    </td>
                  </tr>
                )}
                {people.map((e) => (
                  <tr key={e.id}>
                    <td style={{ whiteSpace: "nowrap" }}>
                      {e.employee_no} {e.full_name}
                    </td>
                    {days.map((d) => (
                      <td key={d} style={{ textAlign: "center", padding: 4 }}>
                        <button
                          disabled={!canRoster || busy}
                          onClick={() => cycle(e.id, d)}
                          aria-label={`${e.full_name} ${d}`}
                          style={{ minWidth: 48, minHeight: 40, fontWeight: 700, ...cellStyle(e.id, d), outline: sel?.emp === e.id && sel?.date === d ? "3px solid var(--primary)" : undefined }}
                        >
                          {cellText(e.id, d) || "·"}
                        </button>
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {sel && canRoster && (() => {
            const emp = employees.rows.find((x) => x.id === sel.emp);
            const cur = entryOf(sel.emp, sel.date);
            const slotKey = !cur ? "" : cur.slot_id ? cur.slot_id : REST;
            const slot = slotOf(cur?.slot_id ?? null);
            const m = machines.find((x) => x.id === cur?.equipment_id);
            const sid = cur?.slot_id ?? null;
            const choices = machines.filter((x) => (sid && machineSlots(x).some((sl) => sl.id === sid) ? runsSlot(x, sel.date, sid) : runs(x, sel.date)));
            return (
              <div className="card" style={{ margin: "8px 0" }}>
                <b>{emp?.employee_no} {emp?.full_name}　{sel.date}（{dayName(sel.date)}）</b>
                <div className="actions" style={{ marginTop: 6, alignItems: "center" }}>
                  <label className="muted">
                    {t("班別", "Shift")}{" "}
                    <select style={{ width: "auto" }} value={slotKey} disabled={busy} onChange={(ev) => saveCell(sel.emp, sel.date, { slot: ev.target.value })}>
                      <option value="">{t("未排", "Unscheduled")}</option>
                      {pSlots.map((x) => (
                        <option key={x.id} value={x.id}>{x.code} {hhmm(x.start_time)}–{hhmm(x.end_time)}</option>
                      ))}
                      <option value={REST}>{t("休", "Off")}</option>
                    </select>
                  </label>
                  {slot && (
                    <>
                      <label className="muted">
                        {t("負責機械", "Machine")}{" "}
                        <select style={{ width: "auto" }} value={cur?.equipment_id ?? ""} disabled={busy} onChange={(ev) => saveCell(sel.emp, sel.date, { equipment: ev.target.value })}>
                          <option value="">{t("（不指定）", "(none)")}</option>
                          {choices.map((x) => (
                            <option key={x.id} value={x.id}>{x.code} {nameOf(x)}</option>
                          ))}
                          {m && !choices.includes(m) && <option value={m.id}>{m.code}（{t("當天不開機", "not running")}）</option>}
                        </select>
                      </label>
                      <label className="muted">
                        {t("加班（小時）", "Overtime (h)")}{" "}
                        <input
                          type="number" min={0} max={12} step={0.5} style={{ width: 70 }} disabled={busy}
                          defaultValue={Number(cur?.overtime_hours ?? 0)}
                          key={`${sel.emp}${sel.date}${cur?.overtime_hours}${cur?.equipment_id}`}
                          onBlur={(ev) => {
                            const v = Number(ev.target.value || 0);
                            if (v !== Number(cur?.overtime_hours ?? 0)) saveCell(sel.emp, sel.date, { ot: v });
                          }}
                        />
                      </label>
                      {m && Number(m.fixed_overtime_hours) > 0 && (
                        <span className="muted">{t(`機械 ${m.code} 固定加班 ${m.fixed_overtime_hours} 小時；手動改過的會標 *`, `${m.code} fixed overtime ${m.fixed_overtime_hours} h; manual changes are marked *`)}</span>
                      )}
                    </>
                  )}
                  <button onClick={() => setSel(null)}>{t("關閉", "Close")}</button>
                </div>
              </div>
            );
          })()}

          <h3 style={{ marginTop: 20 }}>{t("機械班制與開機計畫", "Machine shifts & run plan")}</h3>
          <p className="muted">
            {t(
              "每台機械各自選班制、每週開機日、每班固定加班（跟機械走，指定這台機械的人會自動帶入）。下表點某天可切換「照計畫／當天例外」：計畫開機的日子點一下變停機，不開機的日子點一下變加開。",
              "Each machine has its own shift pattern, weekly run days and fixed overtime per shift (follows the machine). Click a day below to toggle an exception to the plan."
            )}
          </p>
          {machines.length === 0 ? (
            <p className="muted">{t("這個部門沒有機械。", "This department has no machines.")}</p>
          ) : (
            <div style={{ overflowX: "auto" }}>
              <table>
                <thead>
                  <tr>
                    <th>{t("機械", "Machine")}</th>
                    <th>{t("班制", "Pattern")}</th>
                    <th>{t("每班固定加班（小時）", "Fixed OT / shift (h)")}</th>
                    {days.map((d) => (
                      <th key={d} style={{ textAlign: "center" }}>
                        <button onClick={() => setDayView(dayView === d ? null : d)} aria-label={`${d} ${t("上班人員", "who works")}`} style={{ fontWeight: dayView === d ? 700 : 400, textDecoration: "underline" }}>
                          {d.slice(5)}（{dayName(d)}）
                        </button>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {machines.map((m) => {
                    const mp = machinePattern(m);
                    const mSlots = slots.rows.filter((x) => x.pattern_id === mp?.id).sort((a, b) => a.sort_order - b.sort_order);
                    return (
                      <tr key={m.id}>
                        <td style={{ whiteSpace: "nowrap" }}>{m.code} {nameOf(m)}</td>
                        <td>
                          <select
                            aria-label={t("班制", "Pattern")}
                            value={m.shift_pattern_id ?? ""}
                            disabled={!tenant.canEdit || busy}
                            onChange={(ev) => saveMachine(m, { shift_pattern_id: ev.target.value || null })}
                          >
                            <option value="">{t("（未設定）", "(not set)")}</option>
                            {patterns.rows.filter((x) => x.is_active).map((x) => (
                              <option key={x.id} value={x.id}>{nameOf(x)}</option>
                            ))}
                          </select>
                        </td>
                        <td>
                          <input
                            type="number" min={0} max={12} step={0.5} style={{ width: 70 }} disabled={!tenant.canEdit || busy}
                            aria-label={t("固定加班", "Fixed overtime")}
                            defaultValue={Number(m.fixed_overtime_hours ?? 0)}
                            key={`ot${m.id}${m.fixed_overtime_hours}`}
                            onBlur={(ev) => {
                              const v = Number(ev.target.value || 0);
                              if (v !== Number(m.fixed_overtime_hours ?? 0)) saveMachine(m, { fixed_overtime_hours: v });
                            }}
                          />
                        </td>
                        {days.map((d) => {
                          const on = runs(m, d);
                          const exc = overrides.some((x) => x.equipment_id === m.id && x.run_date === d);
                          return (
                            <td key={d} style={{ textAlign: "center", padding: 4 }}>
                              <button
                                disabled={!canRoster || busy}
                                onClick={() => toggleRun(m, d)}
                                aria-label={`${m.code} ${d}`}
                                title={t("整天：照計畫／停機／加開", "Whole day: plan / stop / extra run")}
                                style={{ minWidth: 56, background: on ? (exc ? "#ffe3a3" : "#d6f0dc") : "#e4e7eb", fontWeight: 700 }}
                              >
                                {on ? (mSlots.length ? mSlots.filter((x) => runsSlot(m, d, x.id)).map((x) => x.code).join("") : t("開", "Run")) : t("停", "Off")}
                                {exc ? "*" : ""}
                              </button>
                              {mSlots.length > 0 && (
                                <div style={{ display: "flex", gap: 2, justifyContent: "center", marginTop: 2 }}>
                                  {mSlots.map((x) => {
                                    const r = runsSlot(m, d, x.id);
                                    const so = overrides.some((o) => o.equipment_id === m.id && o.run_date === d && o.slot_id === x.id);
                                    return (
                                      <button
                                        key={x.id}
                                        disabled={!canRoster || busy}
                                        onClick={() => toggleSlotRun(m, d, x.id)}
                                        aria-label={`${m.code} ${d} ${x.code}`}
                                        title={t(`只${r ? "停" : "開"} ${x.code} 班`, `Only ${r ? "stop" : "run"} ${x.code}`)}
                                        style={{ padding: "0 6px", fontSize: 11, background: r ? (so ? "#ffe3a3" : "#d6f0dc") : "#e4e7eb", textDecoration: r ? undefined : "line-through" }}
                                      >
                                        {x.code}{so ? "*" : ""}
                                      </button>
                                    );
                                  })}
                                </div>
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {dayView && (
                <div className="card" style={{ margin: "8px 0" }}>
                  <b>{dayView}（{dayName(dayView)}）{t("上班人員", "Who works")}</b>
                  {pSlots.map((sl) => {
                    const list = entries.filter((e) => e.work_date === dayView && e.slot_id === sl.id && people.some((p) => p.id === e.employee_id));
                    return (
                      <p key={sl.id} style={{ margin: "4px 0" }}>
                        <b>{sl.code}</b> {hhmm(sl.start_time)}–{hhmm(sl.end_time)}　
                        {list.length === 0
                          ? <span className="muted">{t("沒有人", "nobody")}</span>
                          : list.map((e) => {
                              const emp = employees.rows.find((x) => x.id === e.employee_id);
                              const m = machines.find((x) => x.id === e.equipment_id);
                              const ot = Number(e.overtime_hours ?? 0);
                              return <span key={e.id} style={{ marginRight: 14 }}>{emp?.full_name}{m ? `（${m.code}）` : ""}{ot ? ` +${ot}h` : ""}</span>;
                            })}
                      </p>
                    );
                  })}
                  {entries.some((e) => e.work_date === dayView && !e.slot_id && people.some((p) => p.id === e.employee_id)) && (
                    <p className="muted" style={{ margin: "4px 0" }}>
                      {t("休／請假：", "Off / leave: ")}
                      {entries.filter((e) => e.work_date === dayView && !e.slot_id && people.some((p) => p.id === e.employee_id)).map((e) => employees.rows.find((x) => x.id === e.employee_id)?.full_name).join("、")}
                    </p>
                  )}
                </div>
              )}
              <p className="muted">
                {t("每週開機日：", "Run weekdays: ")}
                {machines.map((m) => (
                  <span key={m.id} style={{ marginRight: 14 }}>
                    <b>{m.code}</b>{" "}
                    {[1, 2, 3, 4, 5, 6, 0].map((w) => (
                      <label key={w} style={{ marginRight: 4 }}>
                        <input
                          type="checkbox"
                          disabled={!tenant.canEdit || busy}
                          checked={((m.run_weekdays as number[]) ?? []).includes(w)}
                          onChange={(ev) => {
                            const cur = new Set((m.run_weekdays as number[]) ?? []);
                            if (ev.target.checked) cur.add(w);
                            else cur.delete(w);
                            saveMachine(m, { run_weekdays: [...cur].sort() });
                          }}
                        />
                        {["日", "一", "二", "三", "四", "五", "六"][w]}
                      </label>
                    ))}
                  </span>
                ))}
              </p>
            </div>
          )}

          <h3 style={{ marginTop: 20 }}>{t("人力檢查", "Coverage check")}</h3>
          <div style={{ overflowX: "auto" }}>
            <table>
              <thead>
                <tr>
                  <th>{t("班別", "Shift")}</th>
                  {days.map((d) => (
                    <th key={d} style={{ textAlign: "center" }}>
                      {d.slice(5)}（{dayName(d)}）
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {pSlots.map((s) => (
                  <tr key={s.id}>
                    <td>
                      <b>{s.code}</b> {hhmm(s.start_time)}–{hhmm(s.end_time)}
                    </td>
                    {days.map((d) => {
                      const n = entries.filter((e) => e.slot_id === s.id && e.work_date === d && people.some((p) => p.id === e.employee_id)).length;
                      const short = n < s.required_people;
                      return (
                        <td key={d} style={{ textAlign: "center", fontWeight: 700, background: short ? "#fff3cd" : undefined, color: short ? "#8a4b00" : "#0b6b3a" }}>
                          {n} ／ {s.required_people}
                          {short && <span>　{t(`缺 ${s.required_people - n}`, `short ${s.required_people - n}`)}</span>}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {machines.some((m) => m.shift_pattern_id) && (
            <>
              <h3 style={{ marginTop: 20 }}>{t("機械人力檢查", "Machine staffing check")}</h3>
              <p className="muted">{t("開機的班別，已指定這台機械的人數／機械需要的操作員數。", "For each running shift: people assigned to the machine / operators required.")}</p>
              <div style={{ overflowX: "auto" }}>
                <table>
                  <thead>
                    <tr>
                      <th>{t("機械", "Machine")}</th>
                      {days.map((d) => (
                        <th key={d} style={{ textAlign: "center" }}>{d.slice(5)}（{dayName(d)}）</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {machines.filter((m) => m.shift_pattern_id).map((m) => {
                      const mSlots = slots.rows.filter((x) => x.pattern_id === m.shift_pattern_id).sort((a, b) => a.sort_order - b.sort_order);
                      return (
                        <tr key={m.id}>
                          <td style={{ whiteSpace: "nowrap" }}>{m.code}</td>
                          {days.map((d) => {
                            if (!runs(m, d)) return <td key={d} className="muted" style={{ textAlign: "center" }}>—</td>;
                            const need = Number(m.operator_count ?? 1);
                            const parts = mSlots.filter((x) => runsSlot(m, d, x.id)).map((x) => {
                              const n = entries.filter((e) => e.equipment_id === m.id && e.work_date === d && e.slot_id === x.id).length;
                              return { code: x.code, n, short: n < need };
                            });
                            return (
                              <td key={d} style={{ textAlign: "center", background: parts.some((x) => x.short) ? "#fff3cd" : undefined, whiteSpace: "nowrap" }}>
                                {parts.map((x) => `${x.code}${x.n}/${need}`).join(" ")}
                              </td>
                            );
                          })}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </>
      )}
    </>
  );
}
