import type { Row } from "@/lib/useRows";

export type StaffingLine = {
  key: string;
  /** 顯示用：製程或作業單元 id */
  processId: string | null;
  cellId: string | null;
  departmentId: string | null;
  machineCount: number;
  codes: string[];
  operators: number;
  helpers: number;
  total: number;
};

/**
 * 機械建議人力。
 * - 單獨設定的機械：每台占用操作員 = 操作員 ÷ 一人可兼管台數；同部門、同製程加總後進位。幫手直接相加。
 * - 歸入作業單元的機械：人力由作業單元的「人數」統一設定，機械本身的人力不重複計入。
 * 只計入使用中（is_active）且狀態不是「報廢」的機械。
 */
export function staffingLines(equipment: Row[], cells: Row[]): StaffingLine[] {
  const live = equipment.filter((e) => e.is_active && e.status !== "retired");
  const lines: StaffingLine[] = [];
  const solo = new Map<string, { rows: Row[]; load: number }>();
  for (const e of live.filter((x) => !x.cell_id)) {
    const k = `${e.department_id ?? ""}|${e.process_id ?? ""}`;
    const g = solo.get(k) ?? { rows: [], load: 0 };
    g.rows.push(e);
    g.load += (e.operator_count ?? 0) / Math.max(1, e.machines_per_operator ?? 1);
    solo.set(k, g);
  }
  for (const [k, g] of solo) {
    const operators = Math.ceil(Math.round(g.load * 1000) / 1000);
    const helpers = g.rows.reduce((s, e) => s + (e.helper_count ?? 0), 0);
    lines.push({
      key: k,
      processId: g.rows[0].process_id ?? null,
      cellId: null,
      departmentId: g.rows[0].department_id ?? null,
      machineCount: g.rows.length,
      codes: g.rows.map((e) => e.code).sort(),
      operators,
      helpers,
      total: operators + helpers,
    });
  }
  for (const c of cells.filter((x) => x.is_active)) {
    const ms = live.filter((e) => e.cell_id === c.id);
    lines.push({
      key: `cell|${c.id}`,
      processId: null,
      cellId: c.id,
      departmentId: c.department_id ?? null,
      machineCount: ms.length,
      codes: ms.map((e) => e.code).sort(),
      operators: c.people ?? 0,
      helpers: 0,
      total: c.people ?? 0,
    });
  }
  return lines;
}
