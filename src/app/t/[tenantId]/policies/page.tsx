"use client";

import { useState } from "react";
import { supabase } from "@/lib/supabase";
import { useVersionWorkflow } from "@/components/VersionWorkflow";
import { useI18n } from "@/lib/i18n";
import { statusInfo, versionLabel } from "@/lib/status";
import { useTenant } from "@/lib/tenant";
import { Row, useRows } from "@/lib/useRows";

type Form = { mode: "edit" | "version"; id: string; base: Row; value: string; effective_from: string; change_reason: string };

const showValue = (r: Row) => (r.value_type === "json" ? JSON.stringify(r.value) : String(r.value));

/** 把表單文字轉成要存的 JSON 值；格式不對回傳 undefined */
function parseValue(type: string, raw: string): unknown {
  const v = raw.trim();
  if (type === "boolean") return v === "true" ? true : v === "false" ? false : undefined;
  if (type === "number") return v !== "" && Number.isFinite(Number(v)) ? Number(v) : undefined;
  if (type === "string") return v === "" ? undefined : v;
  try {
    return JSON.parse(v);
  } catch {
    return undefined;
  }
}

export default function PoliciesPage() {
  const tenant = useTenant();
  const { t, nameOf } = useI18n();
  const { rows, error, reload } = useRows("policy_variables", tenant.id, [{ column: "key" }, { column: "version", ascending: false }]);
  const [form, setForm] = useState<Form | null>(null);
  const [showArchived, setShowArchived] = useState(false);

  const wf = useVersionWorkflow({
    table: "policy_variables",
    keyCol: "key",
    rows,
    reload,
    label: (r) => r.key,
    onEdit: (r) => open("edit", r),
    onNewVersion: (r) => open("version", r),
  });

  function open(mode: Form["mode"], r: Row) {
    wf.setMsg("");
    setForm({
      mode,
      id: r.id,
      base: r,
      value: r.value_type === "json" ? JSON.stringify(r.value) : String(r.value),
      effective_from: mode === "version" ? "" : r.effective_from ?? "",
      change_reason: mode === "version" ? "" : r.change_reason ?? "",
    });
  }

  async function save() {
    if (!form) return;
    const value = parseValue(form.base.value_type, form.value);
    if (value === undefined)
      return wf.setMsg(
        form.base.value_type === "json"
          ? t("內容不是正確的 JSON。", "The value is not valid JSON.")
          : form.base.value_type === "number"
            ? t("請輸入數字。", "Enter a number.")
            : form.base.value_type === "boolean"
              ? t("請選擇「是」或「否」。", "Choose Yes or No.")
              : t("請輸入內容。", "Enter a value.")
      );
    if (form.mode === "version" && !form.change_reason.trim()) return wf.setMsg(t("建立新版本必須填寫變更原因。", "A new version needs a reason for change."));
    const ok = await wf.run(() =>
      form.mode === "edit"
        ? supabase
            .from("policy_variables")
            .update({ value, effective_from: form.effective_from || null, change_reason: form.change_reason.trim() || null })
            .eq("id", form.id)
            .eq("tenant_id", tenant.id)
            .select("id")
        : supabase.rpc("create_policy_variable_version", {
            p_id: form.id,
            p_value: value,
            p_effective_from: form.effective_from || null,
            p_reason: form.change_reason.trim(),
          }),
      form.mode === "edit"
    );
    if (ok) setForm(null);
  }

  const visible = rows.filter((r) => showArchived || r.status !== "archived");
  const archivedCount = rows.length - rows.filter((r) => r.status !== "archived").length;
  const draftCount = rows.filter((r) => r.status === "draft" && r.version === 1 && !r.effective_from).length;

  return (
    <>
      <h1>{t("制度變數", "Policy variables")}</h1>
      <p className="muted">
        {t(
          "公司的管理規則（權重、頻率、職級範圍等）存成變數，而不是寫死在程式裡。變更要走：草稿 → 送審 → 核准 → 啟用，並留下紀錄。已生效的變數要改，請「建立新版本」。",
          "Company rules (weights, frequencies, grade range…) are stored as variables instead of hard-coded. Changes go through Draft → Submit → Approve → Activate and are logged. To change an active variable, create a new version."
        )}
      </p>
      {draftCount > 0 && (
        <p className="notice">
          {t(
            `有 ${draftCount} 個變數還是初始草稿，尚未生效。到每一列設定「生效日」後送審、核准、啟用，治理檢查才會採用它們。`,
            `${draftCount} variables are still initial drafts and not in effect. Set an effective date on each, then submit, approve and activate so the governance check uses them.`
          )}
        </p>
      )}
      {error && <p className="error">{error}</p>}
      {wf.msg && <p className="error">{wf.msg}</p>}

      <div className="toolbar">
        {archivedCount > 0 && (
          <label className="muted">
            <input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} /> {t("顯示已封存", "Show archived")} ({archivedCount})
          </label>
        )}
      </div>

      {form && (
        <div className="card form">
          <h3>
            {form.mode === "edit" ? t(`編輯草稿：${form.base.key}`, `Edit draft: ${form.base.key}`) : t(`建立「${form.base.key}」的新版本`, `New version of ${form.base.key}`)}
          </h3>
          <p className="muted">{nameOf(form.base, "description")}</p>
          <div className="grid">
            <label>
              <span>{t("值", "Value")}（{form.base.value_type}）<em className="req">*</em></span>
              {form.base.value_type === "boolean" ? (
                <select value={form.value} onChange={(e) => setForm({ ...form, value: e.target.value })}>
                  <option value="true">{t("是", "Yes")}</option>
                  <option value="false">{t("否", "No")}</option>
                </select>
              ) : form.base.value_type === "json" ? (
                <textarea rows={3} value={form.value} onChange={(e) => setForm({ ...form, value: e.target.value })} />
              ) : (
                <input type={form.base.value_type === "number" ? "number" : "text"} step="any" value={form.value} onChange={(e) => setForm({ ...form, value: e.target.value })} />
              )}
            </label>
            <label>
              <span>{t("生效日", "Effective from")}</span>
              <input type="date" value={form.effective_from} onChange={(e) => setForm({ ...form, effective_from: e.target.value })} />
              <small className="muted">{t("送審前必填", "Required before submitting")}</small>
            </label>
            <label>
              <span>{t("變更原因", "Reason for change")}{form.mode === "version" && <em className="req">*</em>}</span>
              <input value={form.change_reason} onChange={(e) => setForm({ ...form, change_reason: e.target.value })} />
            </label>
          </div>
          <div className="actions">
            <button className="primary" onClick={save} disabled={wf.busy}>{wf.busy ? t("儲存中…", "Saving…") : t("儲存", "Save")}</button>
            <button onClick={() => setForm(null)} disabled={wf.busy}>{t("取消", "Cancel")}</button>
          </div>
        </div>
      )}

      <table>
        <thead>
          <tr>
            <th>{t("變數", "Variable")}</th>
            <th>{t("值", "Value")}</th>
            <th>{t("版本", "Version")}</th>
            <th>{t("狀態", "Status")}</th>
            <th>{t("生效日", "Effective from")}</th>
            <th>{t("結束日", "Effective to")}</th>
            <th>{t("變更原因", "Reason")}</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {visible.length === 0 && (
            <tr>
              <td colSpan={8} className="muted">{t("目前沒有制度變數。", "No policy variables yet.")}</td>
            </tr>
          )}
          {visible.map((r) => {
            const s = statusInfo(r.status);
            return (
              <tr key={r.id} className={r.status === "archived" ? "inactive" : ""}>
                <td>
                  <b>{r.key}</b>
                  <div className="muted">{nameOf(r, "description")}</div>
                </td>
                <td>{showValue(r)}</td>
                <td>{versionLabel(r.version)}</td>
                <td><span className={`badge ${s.cls}`}>{s.label}</span></td>
                <td>{r.effective_from ?? <span className="muted">{t("未設定", "Not set")}</span>}</td>
                <td>{r.effective_to ?? "—"}</td>
                <td>{r.change_reason ?? "—"}</td>
                <td className="row-actions">{wf.actions(r)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </>
  );
}
