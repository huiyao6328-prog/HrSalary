"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { GridTable, GridTh, useGrid } from "@/components/DataGrid";
import { useI18n } from "@/lib/i18n";
import { patternHours } from "@/lib/shifts";
import { supabase } from "@/lib/supabase";
import { useTenant } from "@/lib/tenant";
import { Row, today, useRows } from "@/lib/useRows";

const KEYS = ["electricity_rate", "power_load_factor", "power_working_days"] as const;
const FALLBACK_HOURS = 8;
const n0 = (x: number) => Math.round(x).toLocaleString("en-US");
const n1 = (x: number) => (Math.round(x * 10) / 10).toLocaleString("en-US");

export default function PowerPage() {
  const tenant = useTenant();
  const { t, nameOf } = useI18n();
  const equipment = useRows("equipment", tenant.id, [{ column: "code" }]);
  const buildings = useRows("buildings", tenant.id);
  const floors = useRows("building_floors", tenant.id);
  const depts = useRows("departments", tenant.id, [{ column: "sort_order" }, { column: "code" }]);
  const patterns = useRows("shift_patterns", tenant.id);
  const slots = useRows("shift_slots", tenant.id);
  const [vals, setVals] = useState<Record<string, number | null> | null>(null);
  const grid = useGrid();
  const all = [equipment, depts, patterns, slots];
  const loadError = all.map((x) => x.error).find(Boolean);

  useEffect(() => {
    (async () => {
      const out: Record<string, number | null> = {};
      for (const k of KEYS) {
        const { data } = await supabase.rpc("get_policy_value", { p_tenant: tenant.id, p_key: k, p_on: today() });
        out[k] = typeof data === "number" ? data : null;
      }
      setVals(out);
    })();
  }, [tenant.id]);

  const rate = vals?.electricity_rate ?? null;
  const load = vals?.power_load_factor ?? null;
  const days = vals?.power_working_days ?? null;
  const ready = rate !== null && load !== null && days !== null;

  const hoursOf = (deptId: string | null) => {
    const p = patterns.rows.find((x) => x.is_active && x.department_id === deptId);
    if (!p) return { h: FALLBACK_HOURS, fromShift: false };
    return { h: patternHours(slots.rows.filter((s) => s.pattern_id === p.id)), fromShift: true };
  };
  const nameIn = (rows: Row[], id: string | null) => {
    const r = rows.find((x) => x.id === id);
    return r ? nameOf(r) : "—";
  };

  const lines = useMemo(
    () =>
      equipment.rows
        .filter((e) => e.is_active && e.status !== "retired")
        .map((e): Row => {
          const { h, fromShift } = hoursOf(e.department_id);
          const running = e.status === "active";
          const kwh = ready && running ? Number(e.power_kw ?? 0) * (load! / 100) * h * days! : 0;
          return {
            ...e,
            dept: nameIn(depts.rows, e.department_id),
            place: [buildings.rows.find((x) => x.id === e.building_id), floors.rows.find((x) => x.id === e.floor_id)].filter(Boolean).map((r) => nameOf(r!)).join(" ") || "—",
            hours: h,
            fromShift,
            running,
            kwh,
            cost: ready ? kwh * rate! : 0,
            totalArea: Number(e.area_m2 ?? 0) + Number(e.operating_area_m2 ?? 0),
          };
        }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [equipment.rows, depts.rows, patterns.rows, slots.rows, vals]
  );
  const sorted = grid.sortRows(lines, {
    code: (l) => l.code,
    dept: (l) => l.dept,
    place: (l) => l.place,
    kw: (l) => Number(l.power_kw ?? 0),
    area: (l) => l.totalArea,
    hours: (l) => l.hours,
    kwh: (l) => l.kwh,
    cost: (l) => l.cost,
  });

  const totKw = lines.reduce((s, l) => s + Number(l.power_kw ?? 0), 0);
  const totKwh = lines.reduce((s, l) => s + l.kwh, 0);
  const totCost = lines.reduce((s, l) => s + l.cost, 0);
  const totArea = lines.reduce((s, l) => s + l.totalArea, 0);
  const noShiftDepts = [...new Set(lines.filter((l) => !l.fromShift).map((l) => l.dept))];

  const group = (keyOf: (l: (typeof lines)[number]) => string) => {
    const m = new Map<string, { n: number; kw: number; kwh: number; cost: number; area: number }>();
    for (const l of lines) {
      const k = keyOf(l);
      const g = m.get(k) ?? { n: 0, kw: 0, kwh: 0, cost: 0, area: 0 };
      g.n += 1;
      g.kw += Number(l.power_kw ?? 0);
      g.kwh += l.kwh;
      g.cost += l.cost;
      g.area += l.totalArea;
      m.set(k, g);
    }
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  };
  const byDept = group((l) => l.dept);
  const byPlace = group((l) => l.place);

  if (all.some((x) => x.loading) || vals === null) return <p className="muted">{t("載入中…", "Loading…")}</p>;

  return (
    <>
      <h1>{t("電費與占用面積", "Electricity & floor area")}</h1>
      <p className="muted">
        {t(
          "每月耗電 = 功率（kW）× 負載率 × 每日運轉小時 × 每月工作天數；電費 = 耗電 × 電價。每日運轉小時取自該部門班制（所有班別工時加總），沒有班制的部門暫以 8 小時估算。只計狀態為「使用中」的機械。這是估算，不是實際電費。",
          "Monthly kWh = power (kW) × load factor × daily run hours × working days; cost = kWh × rate. Daily hours come from the department's shift pattern (sum of all shifts); departments without one use 8 hours. Only machines in service are counted. This is an estimate, not an actual bill."
        )}
      </p>
      {loadError && <p className="error">{loadError}</p>}
      <div className="card">
        <b>{t("目前生效的參數（制度變數）", "Current parameters (policy variables)")}</b>
        <p>
          {t("電價", "Rate")}：<b>{rate ?? "—"}</b> {t("元／度", "per kWh")}　・　{t("負載率", "Load factor")}：<b>{load ?? "—"}</b>%　・　{t("每月工作天數", "Working days")}：<b>{days ?? "—"}</b>
        </p>
        {!ready && (
          <p className="notice">
            {t("還有參數沒有生效，所以沒有計算電費。請到", "Some parameters are not in effect, so costs are not calculated. Go to ")}
            <Link href={`/t/${tenant.id}/policies`}>{t("制度變數", "Policies")}</Link>
            {t("頁按「補齊範例制度變數」，再送審、核准、啟用 electricity_rate、power_load_factor、power_working_days。", " and add the example variables, then submit, approve and activate electricity_rate, power_load_factor and power_working_days.")}
          </p>
        )}
        {ready && (
          <p className="muted">
            {t("要調整請到", "To change them, go to ")}
            <Link href={`/t/${tenant.id}/policies`}>{t("制度變數", "Policies")}</Link>
            {t("建立新版本（需核准）。", " and create a new version (needs approval).")}
          </p>
        )}
        {noShiftDepts.length > 0 && (
          <p className="muted">
            {t(`這些部門還沒有班制，運轉小時暫以 ${FALLBACK_HOURS} 小時估算：${noShiftDepts.join("、")}。`, `No shift pattern yet, using ${FALLBACK_HOURS} h/day: ${noShiftDepts.join(", ")}.`)}
          </p>
        )}
      </div>

      <div className="stats">
        <div className="stat">
          <b>{n1(totKw)}</b> <span className="muted">{t("機械總功率 kW", "Total kW")}</span>
        </div>
        <div className="stat">
          <b>{n0(totArea)}</b> <span className="muted">{t("占用面積 m²（機械＋操作空間）", "Area m² (machine + operating)")}</span>
        </div>
        <div className="stat">
          <b>{ready ? n0(totKwh) : "—"}</b> <span className="muted">{t("每月耗電（度）", "kWh / month")}</span>
        </div>
        <div className="stat">
          <b>{ready ? n0(totCost) : "—"}</b> <span className="muted">{t("每月電費（元）", "Cost / month")}</span>
        </div>
      </div>

      <h2>{t("依部門", "By department")}</h2>
      <SummaryTable rows={byDept} ready={ready} firstLabel={t("部門", "Department")} />
      <h2 style={{ marginTop: 24 }}>{t("依廠房樓層（面積）", "By building / floor (area)")}</h2>
      <SummaryTable rows={byPlace} ready={ready} firstLabel={t("廠房樓層", "Building / floor")} />

      <h2 style={{ marginTop: 24 }}>{t("每台機械", "Per machine")}</h2>
      <GridTable grid={grid}>
        <thead>
          <tr>
            <GridTh grid={grid} id="code">{t("機械", "Machine")}</GridTh>
            <GridTh grid={grid} id="dept">{t("部門", "Department")}</GridTh>
            <GridTh grid={grid} id="place">{t("廠房樓層", "Place")}</GridTh>
            <GridTh grid={grid} id="kw">kW</GridTh>
            <GridTh grid={grid} id="area">{t("面積 m²", "Area m²")}</GridTh>
            <GridTh grid={grid} id="hours">{t("每日小時", "h/day")}</GridTh>
            <GridTh grid={grid} id="kwh">{t("月耗電（度）", "kWh/month")}</GridTh>
            <GridTh grid={grid} id="cost">{t("月電費（元）", "Cost/month")}</GridTh>
          </tr>
        </thead>
        <tbody>
          {sorted.length === 0 && (
            <tr>
              <td colSpan={8} className="muted">
                {t("還沒有機械。", "No machines yet.")}
              </td>
            </tr>
          )}
          {sorted.map((l) => (
            <tr key={l.id} className={l.running ? "" : "inactive"}>
              <td>
                <code>{l.code}</code> {nameOf(l)}
                {!l.running && <span className="badge">{t("非使用中，不計電費", "not in service")}</span>}
              </td>
              <td>{l.dept}</td>
              <td>{l.place}</td>
              <td>{l.power_kw ?? "—"}</td>
              <td>{n1(l.totalArea)}</td>
              <td>
                {l.hours}
                {!l.fromShift && <span className="muted">*</span>}
              </td>
              <td>{ready ? n0(l.kwh) : "—"}</td>
              <td>{ready ? n0(l.cost) : "—"}</td>
            </tr>
          ))}
        </tbody>
      </GridTable>
      {noShiftDepts.length > 0 && <p className="muted">{t("* 該部門沒有班制，暫以 8 小時估算。", "* No shift pattern for this department; 8 h/day assumed.")}</p>}
    </>
  );
}

function SummaryTable({ rows, ready, firstLabel }: { rows: [string, { n: number; kw: number; kwh: number; cost: number; area: number }][]; ready: boolean; firstLabel: string }) {
  const { t } = useI18n();
  return (
    <table>
      <thead>
        <tr>
          <th>{firstLabel}</th>
          <th>{t("台數", "Machines")}</th>
          <th>kW</th>
          <th>{t("面積 m²", "Area m²")}</th>
          <th>{t("月耗電（度）", "kWh/month")}</th>
          <th>{t("月電費（元）", "Cost/month")}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(([k, g]) => (
          <tr key={k}>
            <td>{k}</td>
            <td>{g.n}</td>
            <td>{n1(g.kw)}</td>
            <td>{n1(g.area)}</td>
            <td>{ready ? n0(g.kwh) : "—"}</td>
            <td>{ready ? n0(g.cost) : "—"}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
