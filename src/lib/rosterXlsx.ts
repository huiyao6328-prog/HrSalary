import type { Row } from "@/lib/useRows";
import { hhmm, slotHours } from "@/lib/shifts";

const WD = ["日", "一", "二", "三", "四", "五", "六"];
const SLOT_FILL = ["FFFFF1C2", "FFFFD9B8", "FFCFE3FF"];
const GREY = "FFE4E7EB";
const border = { style: "thin" as const, color: { argb: "FFD0D7DE" } };
const box = { top: border, left: border, bottom: border, right: border };

export type RosterXlsxInput = {
  title: string; // 例如「印刷課　2027 年 1 月班表」
  month: string; // YYYY-MM
  people: { id: string; no: string; name: string }[];
  slots: Row[]; // 該部門班制的班別（已排序）
  entries: Row[]; // 該月 roster_entries
  /** 機械代碼（equipment_id → code），有的話格子顯示「早 M1 +3」 */
  machines?: Record<string, string>;
  labels: { employee: string; off: string; leave?: string; days: string; hours: string; offDays: string; shiftCol: string; filled: string; legend: string };
  fileName: string;
};

export function monthDays(month: string): string[] {
  const [y, m] = month.split("-").map(Number);
  const n = new Date(y, m, 0).getDate();
  return Array.from({ length: n }, (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`);
}

/** 產生部門月班表的 .xlsx 並觸發下載（動態載入 exceljs，不影響頁面載入大小） */
export async function exportRosterXlsx(inp: RosterXlsxInput) {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(inp.month, {
    views: [{ state: "frozen", xSplit: 2, ySplit: 3 }],
    pageSetup: { orientation: "landscape", paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  });
  const days = monthDays(inp.month);
  const L = inp.labels;
  const nDay = days.length;
  const lastCol = 2 + nDay + 3;

  ws.mergeCells(1, 1, 1, lastCol);
  const title = ws.getCell(1, 1);
  title.value = inp.title;
  title.font = { bold: true, size: 14 };
  title.alignment = { vertical: "middle" };
  ws.getRow(1).height = 24;

  // 表頭：第 2 列日期、第 3 列星期
  const head = (r: number, c: number, v: string | number | null, fill?: string) => {
    const cell = ws.getCell(r, c);
    if (v !== null) cell.value = v;
    cell.font = { bold: true };
    cell.alignment = { horizontal: "center", vertical: "middle" };
    cell.border = box;
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: fill ?? "FFF6F8FA" } };
  };
  ws.mergeCells(2, 1, 3, 1);
  ws.mergeCells(2, 2, 3, 2);
  head(2, 1, "No."); head(3, 1, null);
  head(2, 2, L.employee); head(3, 2, null);
  days.forEach((d, i) => {
    const w = new Date(d + "T00:00:00").getDay();
    const fill = w === 0 || w === 6 ? GREY : undefined;
    head(2, 3 + i, i + 1, fill);
    head(3, 3 + i, WD[w], fill);
  });
  [L.days, L.offDays, L.hours].forEach((v, i) => {
    ws.mergeCells(2, 3 + nDay + i, 3, 3 + nDay + i);
    head(2, 3 + nDay + i, v);
    head(3, 3 + nDay + i, null);
  });

  const slotIdx = new Map(inp.slots.map((s, i) => [s.id as string, i]));
  const byKey = new Map<string, Row>();
  inp.entries.forEach((e) => byKey.set(`${e.employee_id}|${e.work_date}`, e));

  inp.people.forEach((p, ri) => {
    const r = 4 + ri;
    const idCell = ws.getCell(r, 1);
    idCell.value = p.no;
    const nameCell = ws.getCell(r, 2);
    nameCell.value = p.name;
    [idCell, nameCell].forEach((c) => (c.border = box));
    let work = 0, off = 0, hours = 0;
    days.forEach((d, i) => {
      const cell = ws.getCell(r, 3 + i);
      const e = byKey.get(`${p.id}|${d}`);
      cell.border = box;
      cell.alignment = { horizontal: "center", vertical: "middle" };
      const w = new Date(d + "T00:00:00").getDay();
      if (!e) {
        if (w === 0 || w === 6) cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF6F8FA" } };
        return;
      }
      if (!e.slot_id) {
        cell.value = e.leave_request_id ? (L.leave ?? L.off) : L.off;
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: GREY } };
        off++;
        return;
      }
      const s = inp.slots[slotIdx.get(e.slot_id) ?? 0];
      const ot = Number(e.overtime_hours ?? 0);
      const mc = e.equipment_id ? inp.machines?.[e.equipment_id] : undefined;
      cell.value = `${s?.code ?? "?"}${mc ? " " + mc : ""}${ot ? ` +${ot}` : ""}`;
      cell.font = { bold: true };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: SLOT_FILL[(slotIdx.get(e.slot_id) ?? 0) % SLOT_FILL.length] } };
      work++;
      hours += (s ? slotHours(s) : 0) + Number(e.overtime_hours ?? 0);
    });
    [work, off, hours].forEach((v, i) => {
      const c = ws.getCell(r, 3 + nDay + i);
      c.value = v;
      c.alignment = { horizontal: "center" };
      c.border = box;
    });
  });

  // 人力檢查：每天每班 已排／需求
  const base = 4 + inp.people.length + 1;
  ws.mergeCells(base, 1, base, 2);
  ws.getCell(base, 1).value = L.filled;
  ws.getCell(base, 1).font = { bold: true };
  inp.slots.forEach((s, si) => {
    const r = base + 1 + si;
    ws.mergeCells(r, 1, r, 2);
    const lab = ws.getCell(r, 1);
    lab.value = `${s.code} ${hhmm(s.start_time)}–${hhmm(s.end_time)}`;
    lab.border = box;
    days.forEach((d, i) => {
      const n = inp.entries.filter((e) => e.slot_id === s.id && e.work_date === d).length;
      const c = ws.getCell(r, 3 + i);
      c.value = `${n}/${s.required_people}`;
      c.alignment = { horizontal: "center" };
      c.border = box;
      c.font = { size: 9, bold: n < s.required_people, color: { argb: n < s.required_people ? "FFCF222E" : "FF1A6B32" } };
    });
  });

  // 圖例
  const lg = base + inp.slots.length + 2;
  ws.getCell(lg, 1).value = L.legend;
  ws.getCell(lg, 1).font = { bold: true };
  inp.slots.forEach((s, si) => {
    const c = ws.getCell(lg + 1 + si, 2);
    c.value = `${s.code}　${hhmm(s.start_time)}–${hhmm(s.end_time)}（${slotHours(s)} h）`;
    ws.getCell(lg + 1 + si, 1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: SLOT_FILL[si % SLOT_FILL.length] } };
  });

  ws.getColumn(1).width = 9;
  ws.getColumn(2).width = 14;
  for (let i = 0; i < nDay; i++) ws.getColumn(3 + i).width = 4.6;
  for (let i = 0; i < 3; i++) ws.getColumn(3 + nDay + i).width = 8;
  ws.pageSetup.printTitlesRow = "2:3";
  ws.pageSetup.margins = { left: 0.3, right: 0.3, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 };

  const buf = await wb.xlsx.writeBuffer();
  const url = URL.createObjectURL(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = inp.fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

