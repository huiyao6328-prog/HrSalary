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
  const [deptId, setDeptId] = useState("");
  const [week, setWeek] = useState(mondayOf(today()));
  const [entries, setEntries] = useState<Row[]>([]);
  const [exportMonth, setExportMonth] = useState(today().slice(0, 7));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const all = [depts, patterns, slots, positions, employees, assignments];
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
  }, [tenant.id, week]);
  useEffect(() => {
    loadEntries();
  }, [loadEntries]);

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
    if (!tenant.canEdit || pSlots.length === 0) return;
    const cur = entryOf(empId, date);
    const order = [null, ...pSlots.map((s) => s.id), REST];
    const curKey = !cur ? null : cur.slot_id ? cur.slot_id : REST;
    const next = order[(order.indexOf(curKey) + 1) % order.length];
    setBusy(true);
    setMsg("");
    const res =
      next === null
        ? await supabase.from("roster_entries").delete().eq("id", cur!.id).eq("tenant_id", tenant.id)
        : await supabase
            .from("roster_entries")
            .upsert({ tenant_id: tenant.id, employee_id: empId, work_date: date, slot_id: next === REST ? null : next }, { onConflict: "tenant_id,employee_id,work_date" });
    if (res.error) setMsg(dbErrorMessage(res.error));
    else await loadEntries();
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
      labels: {
        employee: t("人員", "Employee"),
        off: t("休", "Off"),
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
    return e.slot_id ? slotOf(e.slot_id)?.code ?? "?" : t("休", "Off");
  };
  const cellStyle = (empId: string, date: string) => {
    const e = entryOf(empId, date);
    if (!e) return { background: "#fff" };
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

      {pattern && (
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
            <span style={{ flex: 1 }} />
            <label className="muted">
              {t("匯出月份", "Month")} <input type="month" value={exportMonth} onChange={(e) => setExportMonth(e.target.value)} />
            </label>
            <button disabled={busy || !exportMonth} onClick={exportMonthXlsx}>
              {t("匯出 Excel", "Export Excel")}
            </button>
          </div>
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
                          disabled={!tenant.canEdit || busy}
                          onClick={() => cycle(e.id, d)}
                          aria-label={`${e.full_name} ${d}`}
                          style={{ minWidth: 48, minHeight: 40, fontWeight: 700, ...cellStyle(e.id, d) }}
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
        </>
      )}
    </>
  );
}
