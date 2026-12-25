"use client";

import { useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import { staffingLines } from "@/lib/equipment";
import { useI18n } from "@/lib/i18n";
import { useTenant } from "@/lib/tenant";
import { Row, useRows } from "@/lib/useRows";

const ORDER = ["active", "maintenance", "idle", "retired"] as const;
const COLOR: Record<string, string> = { active: "#1f883d", maintenance: "#c25b00", idle: "#4b6584", retired: "#6e7781" };

export default function EquipmentDashboardPage() {
  const tenant = useTenant();
  const { t, nameOf } = useI18n();
  const equipment = useRows("equipment", tenant.id, [{ column: "code" }]);
  const cells = useRows("work_cells", tenant.id);
  const procs = useRows("processes", tenant.id);
  const depts = useRows("departments", tenant.id, [{ column: "sort_order" }, { column: "code" }]);
  const buildings = useRows("buildings", tenant.id, [{ column: "sort_order" }, { column: "code" }]);
  const floors = useRows("building_floors", tenant.id, [{ column: "sort_order" }, { column: "code" }]);

  const [tab, setTab] = useState<"over" | "floor">("over");
  const [f, setF] = useState({ dept: "", proc: "", st: "" });
  const [sel, setSel] = useState<string | null>(null);
  const [msg, setMsg] = useState("");

  const label: Record<string, string> = {
    active: t("使用中", "In service"),
    maintenance: t("維修中", "Maintenance"),
    idle: t("閒置", "Idle"),
    retired: t("報廢", "Retired"),
  };
  const nm = (rows: Row[], id: string | null) => {
    const r = rows.find((x) => x.id === id);
    return r ? nameOf(r) : "";
  };

  const all = equipment.rows.filter((e) => e.is_active);
  const base = all.filter((e) => (!f.dept || e.department_id === f.dept) && (!f.proc || e.process_id === f.proc));
  const shown = base.filter((e) => !f.st || e.status === f.st);
  const count = (rows: Row[], s: string) => rows.filter((e) => e.status === s).length;
  const selected = all.find((e) => e.id === sel) ?? null;

  const usage = useMemo(() => {
    const live = shown.filter((e) => e.status === "active");
    const kw = live.reduce((s, e) => s + Number(e.power_kw ?? 0), 0);
    const area = live.reduce((s, e) => s + Number(e.area_m2 ?? 0) + Number(e.operating_area_m2 ?? 0), 0);
    const people = staffingLines(live, cells.rows).reduce((s, l) => s + l.total, 0);
    return { kw, area, people };
  }, [shown, cells.rows]);

  async function setStatus(e: Row, status: string) {
    setMsg("");
    const { error } = await supabase.from("equipment").update({ status }).eq("id", e.id).eq("tenant_id", tenant.id);
    if (error) return setMsg(error.message);
    await equipment.reload();
  }

  const loadError = [equipment, cells, procs, depts, buildings, floors].map((x) => x.error).find(Boolean);
  const place = (e: Row) => [nm(buildings.rows, e.building_id), nm(floors.rows, e.floor_id)].filter(Boolean).join(" ");

  const Chip = ({ e }: { e: Row }) => (
    <button
      type="button"
      className={`eqd-chip${sel === e.id ? " sel" : ""}`}
      style={{ borderLeftColor: COLOR[e.status] }}
      onClick={() => setSel(sel === e.id ? null : e.id)}
      aria-label={`${e.code} ${nameOf(e)} ${label[e.status] ?? e.status}`}
    >
      <b>{e.code}</b>
      <span>{nameOf(e)}</span>
      <span style={{ color: COLOR[e.status] }}>{label[e.status] ?? e.status}</span>
    </button>
  );

  // 廠房 → 樓層 → 機械
  const noBld = t("（未設定廠房）", "(no building)");
  const noFloor = t("（未設定樓層）", "(no floor)");
  const siteGroups = useMemo(() => {
    const out: { key: string; name: string; floors: { key: string; name: string; rows: Row[] }[]; rows: Row[] }[] = [];
    const bIds = [...buildings.rows.map((b) => b.id), null];
    for (const bid of bIds) {
      const inB = base.filter((e) => (e.building_id ?? null) === bid);
      if (!inB.length) continue;
      const fIds = [...floors.rows.filter((x) => x.building_id === bid).map((x) => x.id), null];
      out.push({
        key: String(bid),
        name: bid ? nm(buildings.rows, bid) : noBld,
        rows: inB,
        floors: fIds
          .map((fid) => ({ key: String(fid), name: fid ? nm(floors.rows, fid) : noFloor, rows: inB.filter((e) => (e.floor_id ?? null) === fid) }))
          .filter((x) => x.rows.length),
      });
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [base, buildings.rows, floors.rows]);
  // 樓層高的在上面
  const floorsDesc = <T,>(a: T[]) => [...a].reverse();

  return (
    <>
      <h1>{t("設備儀表板", "Equipment dashboard")}</h1>
      <p className="muted">{t("機械狀態一覽。點上方的狀態可篩選；機械的新增與修改在「機械設備」。", "Machine status at a glance. Click a status tile to filter; add or edit machines under Equipment.")}</p>
      {(loadError || msg) && <p className="error">{loadError || msg}</p>}

      <div className="toolbar" style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", margin: "8px 0" }}>
        <div style={{ display: "inline-flex", gap: 6 }} role="tablist">
          <button type="button" className={tab === "over" ? "primary" : ""} aria-pressed={tab === "over"} onClick={() => setTab("over")}>{t("狀態總覽", "Overview")}</button>
          <button type="button" className={tab === "floor" ? "primary" : ""} aria-pressed={tab === "floor"} onClick={() => setTab("floor")}>{t("依廠房、樓層", "By building / floor")}</button>
        </div>
        <span style={{ flex: 1 }} />
        <select style={{ width: "auto" }} value={f.dept} onChange={(e) => setF({ ...f, dept: e.target.value })} aria-label={t("部門", "Department")}>
          <option value="">{t("全部部門", "All departments")}</option>
          {depts.rows.map((d) => <option key={d.id} value={d.id}>{nameOf(d)}</option>)}
        </select>
        <select style={{ width: "auto" }} value={f.proc} onChange={(e) => setF({ ...f, proc: e.target.value })} aria-label={t("類型", "Type")}>
          <option value="">{t("全部類型", "All types")}</option>
          {procs.rows.map((p) => <option key={p.id} value={p.id}>{nameOf(p)}</option>)}
        </select>
      </div>

      <div className="eqd-tiles">
        <button type="button" className={`eqd-tile${!f.st ? " on" : ""}`} onClick={() => setF({ ...f, st: "" })}>
          <strong>{base.length}</strong><span>{t("全部機械", "All machines")}</span>
        </button>
        {ORDER.map((s) => (
          <button key={s} type="button" className={`eqd-tile${f.st === s ? " on" : ""}`} style={{ borderLeftColor: COLOR[s] }} onClick={() => setF({ ...f, st: f.st === s ? "" : s })}>
            <strong>{count(base, s)}</strong>
            <span>{label[s]}</span>
            <small>{base.length ? Math.round((count(base, s) / base.length) * 100) : 0}%</small>
          </button>
        ))}
      </div>

      {tab === "over" && (
        <>
          <div className="eqd-two">
            <section className="eqd-panel">
              <h2>{t("各部門狀態分布", "Status by department")}</h2>
              {depts.rows.map((d) => {
                const rows = base.filter((e) => e.department_id === d.id);
                if (!rows.length) return null;
                return (
                  <div key={d.id} className="eqd-bar">
                    <span>{nameOf(d)}</span>
                    <div>{ORDER.map((s) => (count(rows, s) ? <i key={s} title={`${label[s]} ${count(rows, s)}`} style={{ width: `${(count(rows, s) / rows.length) * 100}%`, background: COLOR[s] }} /> : null))}</div>
                    <em>{rows.length}</em>
                  </div>
                );
              })}
              <p className="muted">{ORDER.map((s) => <span key={s} style={{ marginRight: 12 }}><b style={{ color: COLOR[s] }}>■</b> {label[s]}</span>)}</p>
            </section>
            <section className="eqd-panel">
              <h2>{t("目前篩選範圍的用量", "Usage in current view")}</h2>
              <div className="eqd-stats">
                <div><strong>{usage.kw.toLocaleString()} kW</strong><span>{t("總功率", "Total power")}</span></div>
                <div><strong>{usage.area.toLocaleString()} m²</strong><span>{t("占用面積", "Area")}</span></div>
                <div><strong>{usage.people}</strong><span>{t("建議人力", "Suggested staff")}</span></div>
              </div>
              <p className="muted">{t("只計入使用中的機械。電費請看「電費與面積」。", "Only machines in service are counted. See Power & area for electricity cost.")}</p>
            </section>
          </div>
          <h2>{t(`機械（${shown.length} 台）`, `Machines (${shown.length})`)}</h2>
          <div className="eqd-grid">{shown.map((e) => <Chip key={e.id} e={e} />)}</div>
          {!shown.length && <p className="muted">{t("沒有符合的機械。", "No matching machines.")}</p>}
        </>
      )}

      {tab === "floor" && (
        <>
          {siteGroups.map((b) => (
            <section key={b.key} className="eqd-bld">
              <h2>
                {b.name} <small className="muted">{t(`${b.rows.length} 台`, `${b.rows.length} machines`)} · {ORDER.map((s) => `${label[s]} ${count(b.rows, s)}`).join(" · ")}</small>
              </h2>
              {floorsDesc(b.floors).map((fl) => (
                <div key={fl.key} className="eqd-floor">
                  <div className="eqd-fl">
                    <b>{fl.name}</b>
                    <div className="eqd-mini">{ORDER.map((s) => (count(fl.rows, s) ? <i key={s} style={{ width: `${(count(fl.rows, s) / fl.rows.length) * 100}%`, background: COLOR[s] }} /> : null))}</div>
                    <small className="muted">{t(`${fl.rows.length} 台`, `${fl.rows.length}`)}</small>
                  </div>
                  <div className="eqd-grid">{fl.rows.filter((e) => !f.st || e.status === f.st).map((e) => <Chip key={e.id} e={e} />)}</div>
                </div>
              ))}
            </section>
          ))}
          {!siteGroups.length && <p className="muted">{t("沒有符合的機械。到「廠房與樓層」建立廠房後，再於機械設備指定。", "No machines. Create buildings under Buildings & floors, then assign them on Equipment.")}</p>}
        </>
      )}

      {selected && (
        <section className="eqd-panel eqd-detail" style={{ borderLeft: `6px solid ${COLOR[selected.status]}` }}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
            <h2 style={{ margin: 0 }}>{selected.code} {nameOf(selected)}</h2>
            <button type="button" onClick={() => setSel(null)}>{t("關閉", "Close")}</button>
          </div>
          <dl className="eqd-dl">
            <div><dt>{t("部門", "Department")}</dt><dd>{nm(depts.rows, selected.department_id) || "—"}</dd></div>
            <div><dt>{t("類型", "Type")}</dt><dd>{nm(procs.rows, selected.process_id) || "—"}</dd></div>
            <div><dt>{t("廠牌", "Brand")}</dt><dd>{selected.brand || "—"}</dd></div>
            <div><dt>{t("廠房／樓層", "Location")}</dt><dd>{place(selected) || "—"}</dd></div>
            <div><dt>{t("功率", "Power")}</dt><dd>{selected.power_kw ? `${selected.power_kw} kW` : "—"}</dd></div>
            <div><dt>{t("占用面積", "Area")}</dt><dd>{selected.area_m2 ? `${selected.area_m2} m²` : "—"}</dd></div>
            <div><dt>{t("作業單元", "Work cell")}</dt><dd>{nm(cells.rows, selected.cell_id) || "—"}</dd></div>
          </dl>
          {tenant.canEdit ? (
            <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
              <span className="muted">{t("改狀態：", "Set status:")}</span>
              {ORDER.map((s) => (
                <button key={s} type="button" aria-pressed={selected.status === s} className={selected.status === s ? "primary" : ""} disabled={selected.status === s} onClick={() => setStatus(selected, s)}>{label[s]}</button>
              ))}
            </div>
          ) : (
            <p className="muted">{t("你的角色只能查看。", "Your role is read-only.")}</p>
          )}
        </section>
      )}
    </>
  );
}
