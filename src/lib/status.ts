import { tr } from "@/lib/i18n";

export type ConfigStatus = "draft" | "pending" | "approved" | "active" | "archived";

const STATUS: Record<ConfigStatus, { zh: string; en: string; cls: string }> = {
  draft: { zh: "草稿", en: "Draft", cls: "" },
  pending: { zh: "待核准", en: "Pending", cls: "warn" },
  approved: { zh: "已核准", en: "Approved", cls: "info" },
  active: { zh: "生效中", en: "Active", cls: "ok" },
  archived: { zh: "已封存", en: "Archived", cls: "" },
};

/** 版本化設定的狀態文字（依目前語言）與徽章樣式 */
export function statusInfo(status: string) {
  const s = STATUS[status as ConfigStatus];
  return s ? { label: tr(s.zh, s.en), cls: s.cls } : { label: status, cls: "" };
}

/** 「第 2 版」／「v2」 */
export const versionLabel = (v: number) => tr(`第 ${v} 版`, `v${v}`);
