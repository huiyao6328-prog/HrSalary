import type { Row } from "@/lib/useRows";

const toMinutes = (t: string) => {
  const [h, m] = t.split(":");
  return Number(h) * 60 + Number(m || 0);
};

/** 時間字串（HH:MM 或 HH:MM:SS）顯示成 HH:MM */
export const hhmm = (t: string | null | undefined) => (t ? t.slice(0, 5) : "");

/** 一個班別的工時（小時）。結束時間小於或等於開始時間代表跨日（00:00 結束 = 午夜） */
export function slotHours(s: Row): number {
  const a = toMinutes(s.start_time);
  let b = toMinutes(s.end_time);
  if (b <= a) b += 24 * 60;
  return (b - a) / 60;
}

/** 某班制每天的運轉小時（所有班別加總，最多 24） */
export function patternHours(slots: Row[]): number {
  return Math.min(24, slots.reduce((s, x) => s + slotHours(x), 0));
}

const pad = (n: number) => String(n).padStart(2, "0");
export const isoDate = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** 某日所在週的星期一 */
export function mondayOf(date: string): string {
  const d = new Date(date + "T00:00:00");
  const dow = (d.getDay() + 6) % 7;
  d.setDate(d.getDate() - dow);
  return isoDate(d);
}

export function addDaysIso(date: string, n: number): string {
  const d = new Date(date + "T00:00:00");
  d.setDate(d.getDate() + n);
  return isoDate(d);
}

export function weekDates(monday: string): string[] {
  return Array.from({ length: 7 }, (_, i) => addDaysIso(monday, i));
}
