import { tr } from "@/lib/i18n";
import type { Row } from "@/lib/useRows";

/** jsonb 值 → 表單字串 */
export function valueToText(row: Row): string {
  const v = row.value;
  if (v === null || v === undefined) return "";
  if (row.value_type === "json") return JSON.stringify(v, null, 2);
  return String(v);
}

/** 表單字串 → jsonb 值（依類型檢查） */
export function textToValue(raw: string, type: string): unknown | { error: string } {
  const s = raw.trim();
  if (!s) return { error: tr("請填寫「值」。", 'Please fill in "Value".') };
  switch (type) {
    case "number":
      return Number.isFinite(Number(s)) ? Number(s) : { error: tr("值必須是數字。", "Value must be a number.") };
    case "boolean":
      return s === "true" ? true : s === "false" ? false : { error: tr("值必須是「是」或「否」。", "Value must be Yes or No.") };
    case "json":
      try {
        return JSON.parse(s);
      } catch {
        return { error: tr("值不是正確的 JSON 格式。", "Value is not valid JSON.") };
      }
    default:
      return s;
  }
}

export function formatPolicyValue(row: Row): string {
  const v = row.value;
  if (row.value_type === "boolean") return v ? tr("是", "Yes") : tr("否", "No");
  if (row.value_type === "json") return JSON.stringify(v);
  return String(v);
}
