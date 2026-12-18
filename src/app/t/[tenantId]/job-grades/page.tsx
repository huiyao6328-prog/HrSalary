"use client";

import { useState } from "react";
import { supabase } from "@/lib/supabase";
import { dbErrorMessage } from "@/lib/errors";
import { useEnglishColumns } from "@/components/CrudTable";
import { useI18n } from "@/lib/i18n";
import { statusInfo, versionLabel } from "@/lib/status";
import { useTenant } from "@/lib/tenant";
import { Row, addDays, useRows } from "@/lib/useRows";

type Form = {
  mode: "create" | "edit" | "version";
  id?: string;
  base?: Row;
  code: string;
  name: string;
  level_order: string;
  description: string;
  name_en: string;
  description_en: string;
  effective_from: string;
  change_reason: string;
};

export default function JobGradesPage() {
  const tenant = useTenant();
  const { t, nameOf } = useI18n();
  const { rows, error, reload } = useRows("job_grades", tenant.id, [
    { column: "level_order" },
    { column: "code" },
    { column: "version", ascending: false },
  ]);
  const [form, setForm] = useState<Form | null>(null);
  const enCols = useEnglishColumns("job_grades", ["name", "description"]);
  const [showArchived, setShowArchived] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  const visible = rows.filter((r) => showArchived || r.status !== "archived");
  const archivedCount = rows.length - rows.filter((r) => r.status !== "archived").length;
  const sameCode = (r: Row) => rows.filter((x) => x.code === r.code);
  const hasOpenVersion = (r: Row) =>
    sameCode(r).some((x) => x.version > r.version && ["draft", "pending", "approved"].includes(x.status));

  async function run(action: () => PromiseLike<{ error: any; data?: any }>, opts: { expectRows?: boolean } = {}) {
    setBusy(true);
    setMsg("");
    const { error, data } = await action();
    if (error || (opts.expectRows && !data?.length)) {
      setBusy(false);
      setMsg(error ? dbErrorMessage(error) : t("沒有權限執行此操作，或資料已不存在。", "No permission, or the record no longer exists."));
      return false;
    }
    await reload();
    setBusy(false);
    return true;
  }

  type Action = "submit" | "approve" | "reject" | "activate" | "archive";
  const transition = (r: Row, action: Action, comment: string | null = null) =>
    run(() =>
      supabase.rpc("transition_config", { p_table: "job_grades", p_id: r.id, p_action: action, p_comment: comment })
    );

  async function submit(r: Row) {
    if (!r.effective_from)
      return setMsg(
        t(
          `「${r.code} 第 ${r.version} 版」還沒有生效日。生效日要在草稿階段設定，請先編輯。`,
          `${r.code} v${r.version} has no effective date. Set it while in draft (Edit), then submit.`
        )
      );
    if (r.version > 1 && !r.change_reason) return setMsg(t("新版本請先填寫變更原因再送審。", "Enter a reason for change before submitting a new version."));
    await transition(r, "submit");
  }

  async function approve(r: Row) {
    const comment = window.prompt(
      t(`核准「${r.code} ${nameOf(r)}」第 ${r.version} 版。\n核准意見（可留空）：`, `Approve ${r.code} ${nameOf(r)} v${r.version}.\nComment (optional):`),
      ""
    );
    if (comment === null) return;
    await transition(r, "approve", comment.trim() || null);
  }

  async function reject(r: Row) {
    const comment = window.prompt(
      t(`退回「${r.code} ${nameOf(r)}」第 ${r.version} 版為草稿。\n退回原因：`, `Return ${r.code} ${nameOf(r)} v${r.version} to draft.\nReason:`),
      ""
    );
    if (comment === null) return;
    if (!comment.trim()) return setMsg(t("請填寫退回原因。", "Please enter a reason."));
    await transition(r, "reject", comment.trim());
  }

  async function activate(r: Row) {
    const current = sameCode(r).find((x) => x.status === "active" && x.id !== r.id);
    if (current && current.effective_from && r.effective_from <= current.effective_from)
      return setMsg(t(`新版本的生效日必須晚於目前生效版本（${current.effective_from}）。`, `The new version must take effect after the current active version (${current.effective_from}).`));
    const note = current
      ? t(
          `\n\n目前生效的第 ${current.version} 版會自動封存，結束日設為 ${addDays(r.effective_from, -1)}。`,
          `\n\nThe current active v${current.version} will be archived automatically, ending ${addDays(r.effective_from, -1)}.`
        )
      : "";
    if (
      !window.confirm(
        t(
          `確定啟用「${r.code} ${nameOf(r)}」第 ${r.version} 版？生效日 ${r.effective_from}。${note}`,
          `Activate ${r.code} ${nameOf(r)} v${r.version}, effective ${r.effective_from}?${note}`
        )
      )
    )
      return;
    await transition(r, "activate");
  }

  async function archive(r: Row) {
    if (
      !window.confirm(
        t(`確定封存「${r.code} ${nameOf(r)}」第 ${r.version} 版？封存後不能再啟用。`, `Archive ${r.code} ${nameOf(r)} v${r.version}? It can't be reactivated.`)
      )
    )
      return;
    await transition(r, "archive");
  }

  async function remove(r: Row) {
    if (!window.confirm(t(`確定刪除草稿「${r.code} ${nameOf(r)}」第 ${r.version} 版？`, `Delete draft ${r.code} ${nameOf(r)} v${r.version}?`))) return;
    await run(() => supabase.from("job_grades").delete().eq("id", r.id).eq("tenant_id", tenant.id).select("id"), {
      expectRows: true,
    });
  }

  function openForm(mode: Form["mode"], r?: Row) {
    setMsg("");
    setForm({
      mode,
      id: mode === "edit" ? r?.id : undefined,
      base: r,
      code: r?.code ?? "",
      name: r?.name ?? "",
      level_order: r ? String(r.level_order) : "",
      description: r?.description ?? "",
      name_en: r?.name_en ?? "",
      description_en: r?.description_en ?? "",
      effective_from: mode === "version" ? "" : r?.effective_from ?? "",
      change_reason: mode === "version" ? "" : r?.change_reason ?? "",
    });
  }

  async function save() {
    if (!form) return;
    if (!form.code.trim() || !form.name.trim()) return setMsg(t("請填寫代碼和名稱。", "Enter a code and a name."));
    if (!/^-?\d+$/.test(form.level_order.trim())) return setMsg(t("職級順序必須是整數。", "Level order must be a whole number."));
    if (form.mode === "version" && !form.change_reason.trim()) return setMsg(t("建立新版本必須填寫變更原因。", "A new version needs a reason for change."));
    const payload = {
      name: form.name.trim(),
      level_order: Number(form.level_order),
      description: form.description.trim() || null,
      effective_from: form.effective_from || null,
      change_reason: form.change_reason.trim() || null,
    };
    const en: Record<string, string | null> = {};
    if (enCols.includes("name")) en.name_en = form.name_en.trim() || null;
    if (enCols.includes("description")) en.description_en = form.description_en.trim() || null;
    let ok: boolean;
    if (form.mode === "edit") {
      ok = await run(
        () => supabase.from("job_grades").update({ ...payload, ...en }).eq("id", form.id!).eq("tenant_id", tenant.id).select("id"),
        { expectRows: true }
      );
    } else if (form.mode === "version") {
      ok = await run(async () => {
        const res = await supabase.rpc("create_job_grade_version", {
          p_id: form.base!.id,
          p_name: payload.name,
          p_description: payload.description,
          p_effective_from: payload.effective_from,
          p_reason: payload.change_reason,
        });
        // 建立版本的函式不收英文名稱；新版本是草稿，可以再補寫
        if (!res.error && Object.keys(en).length)
          return supabase.from("job_grades").update(en).eq("id", res.data as string).eq("tenant_id", tenant.id);
        return res;
      });
    } else {
      ok = await run(() =>
        supabase.from("job_grades").insert({ ...payload, ...en, tenant_id: tenant.id, code: form.code.trim(), version: 1, status: "draft" })
      );
    }
    if (ok) setForm(null);
  }

  const title =
    form?.mode === "create"
      ? t("新增職級", "Add job grade")
      : form?.mode === "edit"
        ? t("編輯草稿", "Edit draft")
        : t(`建立「${form?.code}」的新版本`, `New version of ${form?.code}`);

  return (
    <>
      <h1>{t("職級", "Job grades")}</h1>
      <p className="muted">
        {t(
          "職級會影響薪資，所以採版本管理：草稿 → 送審 → 核准 → 啟用。只有草稿可以修改或刪除；生效日要在草稿階段設定。要調整已生效的職級，請「建立新版本」，舊版本會在新版本啟用時自動封存。",
          "Job grades affect pay, so they are versioned: Draft → Submit → Approve → Activate. Only drafts can be edited or deleted, and the effective date must be set while in draft. To change an active grade, create a new version; the old one is archived automatically when the new one is activated."
        )}
      </p>
      {error && <p className="error">{error}</p>}

      <div className="toolbar">
        {tenant.canEdit && !form && (
          <button className="primary" onClick={() => openForm("create")}>
            ＋ {t("新增職級", "Add job grade")}
          </button>
        )}
        {archivedCount > 0 && (
          <label className="muted">
            <input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} />{" "}
            {t("顯示已封存", "Show archived")} ({archivedCount})
          </label>
        )}
      </div>

      {form && (
        <div className="card form">
          <h3>{title}</h3>
          {form.mode === "version" && (
            <p className="muted">
              {t(
                `以第 ${form.base!.version} 版為基礎，新版本為草稿，需送審核准後才會生效。`,
                `Based on v${form.base!.version}. The new version starts as a draft and takes effect only after approval.`
              )}
            </p>
          )}
          <div className="grid">
            <label>
              <span>
                {t("代碼", "Code")}<em className="req">*</em>
              </span>
              <input value={form.code} disabled={form.mode !== "create"} onChange={(e) => setForm({ ...form, code: e.target.value })} placeholder={t("例如 JG11", "e.g. JG11")} />
            </label>
            <label>
              <span>
                {t("名稱", "Name")}<em className="req">*</em>
              </span>
              <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </label>
            {enCols.includes("name") && (
              <label>
                <span>{t("名稱（英文）", "Name (English)")}</span>
                <input value={form.name_en} onChange={(e) => setForm({ ...form, name_en: e.target.value })} />
              </label>
            )}
            <label>
              <span>
                {t("職級順序", "Level order")}<em className="req">*</em>
              </span>
              <input
                type="number"
                value={form.level_order}
                disabled={form.mode === "version"}
                onChange={(e) => setForm({ ...form, level_order: e.target.value })}
              />
              <small className="muted">
                {form.mode === "version"
                  ? t("沿用原版本；建立後可在草稿中修改", "Copied from the base version; editable in the draft")
                  : t("數字越大職級越高", "Higher number = higher grade")}
              </small>
            </label>
            <label>
              <span>{t("生效日", "Effective from")}</span>
              <input type="date" value={form.effective_from} onChange={(e) => setForm({ ...form, effective_from: e.target.value })} />
              <small className="muted">{t("送審前必填", "Required before submitting")}</small>
            </label>
            <label>
              <span>
                {t("變更原因", "Reason for change")}{form.mode === "version" && <em className="req">*</em>}
              </span>
              <input value={form.change_reason} onChange={(e) => setForm({ ...form, change_reason: e.target.value })} />
            </label>
            <label>
              <span>{t("說明", "Description")}</span>
              <textarea rows={2} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
            </label>
            {enCols.includes("description") && (
              <label>
                <span>{t("說明（英文）", "Description (English)")}</span>
                <textarea rows={2} value={form.description_en} onChange={(e) => setForm({ ...form, description_en: e.target.value })} />
              </label>
            )}
          </div>
          <div className="actions">
            <button className="primary" onClick={save} disabled={busy}>
              {busy ? t("儲存中…", "Saving…") : t("儲存", "Save")}
            </button>
            <button onClick={() => setForm(null)} disabled={busy}>
              {t("取消", "Cancel")}
            </button>
          </div>
        </div>
      )}

      {msg && <p className="error">{msg}</p>}

      <table>
        <thead>
          <tr>
            <th>{t("代碼", "Code")}</th>
            <th>{t("名稱", "Name")}</th>
            <th>{t("順序", "Level")}</th>
            <th>{t("版本", "Version")}</th>
            <th>{t("狀態", "Status")}</th>
            <th>{t("生效日", "Effective from")}</th>
            <th>{t("結束日", "Effective to")}</th>
            <th>{t("變更原因", "Reason")}</th>
            <th>{t("核准日", "Approved")}</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {visible.length === 0 && (
            <tr>
              <td colSpan={10} className="muted">
                {t("目前沒有職級。可以到「總覽」套用產業模板，或直接新增。", "No job grades yet. Apply the industry template in Overview, or add one.")}
              </td>
            </tr>
          )}
          {visible.map((r) => {
            const s = statusInfo(r.status);
            return (
              <tr key={r.id} className={r.status === "archived" ? "inactive" : ""}>
                <td>{r.code}</td>
                <td>
                  {nameOf(r)}
                  {r.description && <div className="muted">{nameOf(r, "description")}</div>}
                </td>
                <td>{r.level_order}</td>
                <td>{versionLabel(r.version)}</td>
                <td>
                  <span className={`badge ${s.cls}`}>{s.label}</span>
                </td>
                <td>{r.effective_from ?? <span className="muted">{t("未設定", "Not set")}</span>}</td>
                <td>{r.effective_to ?? "—"}</td>
                <td>{r.change_reason ?? "—"}</td>
                <td>{r.approved_at ? r.approved_at.slice(0, 10) : "—"}</td>
                <td className="row-actions">
                  {r.status === "draft" && tenant.canEdit && (
                    <>
                      <button disabled={busy} onClick={() => openForm("edit", r)}>
                        {t("編輯", "Edit")}
                      </button>
                      <button disabled={busy} onClick={() => submit(r)}>
                        {t("送審", "Submit")}
                      </button>
                      <button className="danger" disabled={busy} onClick={() => remove(r)}>
                        {t("刪除", "Delete")}
                      </button>
                    </>
                  )}
                  {r.status === "pending" && (
                    <>
                      {tenant.canApprove ? (
                        <>
                          <button disabled={busy} onClick={() => reject(r)}>
                            {t("退回", "Return")}
                          </button>
                          <button className="primary" disabled={busy} onClick={() => approve(r)}>
                            {t("核准", "Approve")}
                          </button>
                        </>
                      ) : (
                        <span className="muted">{t("等待核准", "Awaiting approval")}</span>
                      )}
                    </>
                  )}
                  {r.status === "approved" && tenant.canApprove && (
                    <>
                      <button className="primary" disabled={busy} onClick={() => activate(r)}>
                        {t("啟用", "Activate")}
                      </button>
                      <button disabled={busy} onClick={() => archive(r)}>
                        {t("封存", "Archive")}
                      </button>
                    </>
                  )}
                  {r.status === "active" && (
                    <>
                      {tenant.canEdit && (
                        <button
                          disabled={busy || hasOpenVersion(r)}
                          title={hasOpenVersion(r) ? t("已經有尚未啟用的新版本", "A newer version is already in progress") : ""}
                          onClick={() => openForm("version", r)}
                        >
                          {t("建立新版本", "New version")}
                        </button>
                      )}
                      {tenant.canApprove && (
                        <button disabled={busy} onClick={() => archive(r)}>
                          {t("封存", "Archive")}
                        </button>
                      )}
                    </>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </>
  );
}
