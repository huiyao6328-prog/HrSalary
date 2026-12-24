import { tr } from "@/lib/i18n";
import type { Row } from "@/lib/useRows";

export const FREQUENCIES = () => [
  { value: "per_use", label: tr("每次使用時", "Each use") },
  { value: "per_job", label: tr("每張工單", "Per job") },
  { value: "per_shift", label: tr("每班", "Per shift") },
  { value: "daily", label: tr("每天", "Daily") },
  { value: "weekly", label: tr("每週", "Weekly") },
  { value: "monthly", label: tr("每月", "Monthly") },
];
export const frequencyLabel = (v: string | null) => FREQUENCIES().find((f) => f.value === v)?.label ?? v ?? "—";

export const ITEM_TYPES = () => [
  { value: "check", label: tr("勾選", "Checkbox") },
  { value: "number", label: tr("數字", "Number") },
  { value: "text", label: tr("文字", "Text") },
  { value: "select", label: tr("選單", "Dropdown") },
];
export const itemTypeLabel = (v: string) => ITEM_TYPES().find((f) => f.value === v)?.label ?? v;

/** 某個表格代碼目前使用中的版本；沒有的話退而求其次用最新一版 */
export function currentFormByCode(forms: Row[], code: string): Row | undefined {
  const same = forms.filter((f) => f.code === code);
  return same.find((f) => f.status === "active") ?? [...same].sort((a, b) => b.version - a.version)[0];
}

/** 把填寫值顯示成文字 */
export function answerText(item: Row, value: unknown): string {
  if (value === undefined || value === null || value === "") return "—";
  if (item.item_type === "check") return value ? tr("✔ 是", "✔ Yes") : tr("✘ 否", "✘ No");
  if (item.item_type === "number") return `${value}${item.unit ? " " + item.unit : ""}`;
  return String(value);
}
