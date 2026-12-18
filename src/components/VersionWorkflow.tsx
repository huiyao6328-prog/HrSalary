"use client";

import { ReactNode, useState } from "react";
import { supabase } from "@/lib/supabase";
import { dbErrorMessage } from "@/lib/errors";
import { useI18n } from "@/lib/i18n";
import { useTenant } from "@/lib/tenant";
import { Row, addDays } from "@/lib/useRows";

type Action = "submit" | "approve" | "reject" | "activate" | "archive";

/**
 * 版本化設定（制度變數、KPI 定義）共用的審核流程：
 * 草稿 → 送審 → 核准 → 啟用 → 封存，全部走資料庫的 transition_config。
 * 職級頁面（job-grades）有自己的一份寫法，這裡給新頁面共用。
 */
export function useVersionWorkflow(opts: {
  table: "policy_variables" | "kpi_definitions";
  /** 同一個設定的各版本共用的欄位：制度變數是 key，KPI 是 code */
  keyCol: "key" | "code";
  rows: Row[];
  reload: () => Promise<void> | void;
  label: (r: Row) => string;
  onEdit: (r: Row) => void;
  onNewVersion: (r: Row) => void;
  /** 建立新版本前要求的欄位提示（例如制度變數需要變更原因） */
  needsReason?: boolean;
}) {
  const { table, keyCol, rows, reload, label, onEdit, onNewVersion } = opts;
  const tenant = useTenant();
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  const sameKey = (r: Row) => rows.filter((x) => x[keyCol] === r[keyCol]);
  const hasOpenVersion = (r: Row) =>
    sameKey(r).some((x) => x.version > r.version && ["draft", "pending", "approved"].includes(x.status));

  async function run(action: () => PromiseLike<{ error: any; data?: any }>, expectRows = false) {
    setBusy(true);
    setMsg("");
    const { error, data } = await action();
    if (error || (expectRows && !data?.length)) {
      setBusy(false);
      setMsg(error ? dbErrorMessage(error) : t("沒有權限執行此操作，或資料已不存在。", "No permission, or the record no longer exists."));
      return false;
    }
    await reload();
    setBusy(false);
    return true;
  }

  const transition = (r: Row, action: Action, comment: string | null = null) =>
    run(() => supabase.rpc("transition_config", { p_table: table, p_id: r.id, p_action: action, p_comment: comment }));

  async function submit(r: Row) {
    if (!r.effective_from)
      return setMsg(
        t(
          `「${label(r)}」第 ${r.version} 版還沒有生效日。生效日要在草稿階段設定，請先編輯。`,
          `${label(r)} v${r.version} has no effective date. Set it while in draft (Edit), then submit.`
        )
      );
    if (r.version > 1 && !r.change_reason) return setMsg(t("新版本請先填寫變更原因再送審。", "Enter a reason for change before submitting a new version."));
    await transition(r, "submit");
  }

  async function approve(r: Row) {
    const c = window.prompt(t(`核准「${label(r)}」第 ${r.version} 版。\n核准意見（可留空）：`, `Approve ${label(r)} v${r.version}.\nComment (optional):`), "");
    if (c === null) return;
    await transition(r, "approve", c.trim() || null);
  }

  async function reject(r: Row) {
    const c = window.prompt(t(`退回「${label(r)}」第 ${r.version} 版為草稿。\n退回原因：`, `Return ${label(r)} v${r.version} to draft.\nReason:`), "");
    if (c === null) return;
    if (!c.trim()) return setMsg(t("請填寫退回原因。", "Please enter a reason."));
    await transition(r, "reject", c.trim());
  }

  async function activate(r: Row) {
    const current = sameKey(r).find((x) => x.status === "active" && x.id !== r.id);
    if (current && current.effective_from && r.effective_from <= current.effective_from)
      return setMsg(t(`新版本的生效日必須晚於目前生效版本（${current.effective_from}）。`, `The new version must take effect after the current active version (${current.effective_from}).`));
    const note = current
      ? t(
          `\n\n目前生效的第 ${current.version} 版會自動封存，結束日設為 ${addDays(r.effective_from, -1)}。`,
          `\n\nThe current active v${current.version} will be archived automatically, ending ${addDays(r.effective_from, -1)}.`
        )
      : "";
    if (!window.confirm(t(`確定啟用「${label(r)}」第 ${r.version} 版？生效日 ${r.effective_from}。${note}`, `Activate ${label(r)} v${r.version}, effective ${r.effective_from}?${note}`))) return;
    await transition(r, "activate");
  }

  async function archive(r: Row) {
    if (!window.confirm(t(`確定封存「${label(r)}」第 ${r.version} 版？封存後不能再啟用。`, `Archive ${label(r)} v${r.version}? It can't be reactivated.`))) return;
    await transition(r, "archive");
  }

  async function remove(r: Row) {
    if (!window.confirm(t(`確定刪除草稿「${label(r)}」第 ${r.version} 版？`, `Delete draft ${label(r)} v${r.version}?`))) return;
    await run(() => supabase.from(table).delete().eq("id", r.id).eq("tenant_id", tenant.id).select("id"), true);
  }

  function actions(r: Row): ReactNode {
    return (
      <>
        {r.status === "draft" && tenant.canEdit && (
          <>
            <button disabled={busy} onClick={() => onEdit(r)}>{t("編輯", "Edit")}</button>
            <button disabled={busy} onClick={() => submit(r)}>{t("送審", "Submit")}</button>
            {/* 制度變數的第 1 版由系統建立，不開放刪除 */}
            {(table !== "policy_variables" || r.version > 1) && (
              <button className="danger" disabled={busy} onClick={() => remove(r)}>{t("刪除", "Delete")}</button>
            )}
          </>
        )}
        {r.status === "pending" &&
          (tenant.canApprove ? (
            <>
              <button disabled={busy} onClick={() => reject(r)}>{t("退回", "Return")}</button>
              <button className="primary" disabled={busy} onClick={() => approve(r)}>{t("核准", "Approve")}</button>
            </>
          ) : (
            <span className="muted">{t("等待核准", "Awaiting approval")}</span>
          ))}
        {r.status === "approved" && tenant.canApprove && (
          <>
            <button className="primary" disabled={busy} onClick={() => activate(r)}>{t("啟用", "Activate")}</button>
            <button disabled={busy} onClick={() => archive(r)}>{t("封存", "Archive")}</button>
          </>
        )}
        {r.status === "active" && (
          <>
            {tenant.canEdit && (
              <button
                disabled={busy || hasOpenVersion(r)}
                title={hasOpenVersion(r) ? t("已經有尚未啟用的新版本", "A newer version is already in progress") : ""}
                onClick={() => onNewVersion(r)}
              >
                {t("建立新版本", "New version")}
              </button>
            )}
            {tenant.canApprove && (
              <button disabled={busy} onClick={() => archive(r)}>{t("封存", "Archive")}</button>
            )}
          </>
        )}
      </>
    );
  }

  return { busy, msg, setMsg, run, actions };
}
