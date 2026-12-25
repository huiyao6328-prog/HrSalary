"use client";

import { Fragment, ReactNode, useState } from "react";
import { useInlineAsk } from "@/components/InlineAsk";
import { supabase } from "@/lib/supabase";
import { dbErrorMessage } from "@/lib/errors";
import { useI18n } from "@/lib/i18n";
import { statusInfo, versionLabel } from "@/lib/status";
import { useTenant } from "@/lib/tenant";
import { Row, addDays } from "@/lib/useRows";
import { useEnglishColumns } from "@/components/CrudTable";
import { GridTable, GridTh, useGrid } from "@/components/DataGrid";

/**
 * 版本化設定（職級、KPI 定義、制度變數）的共用畫面：
 * 草稿 → 送審 → 核准 → 啟用 → 封存，狀態一律走 transition_config；
 * 只有草稿可以編輯、刪除；已生效的要「建立新版本」。
 */

export type VTable = "job_grades" | "kpi_definitions" | "policy_variables" | "forms";

export type VField = {
  key: string;
  label: string;
  type?: "text" | "textarea" | "number" | "date" | "select";
  options?: { value: string; label: string }[];
  required?: boolean;
  placeholder?: string;
  hint?: string;
  /** 只在新增第一版時可填（例如代碼） */
  createOnly?: boolean;
  /** 建立新版本時可修改；否則沿用舊版（之後可在草稿中改） */
  inVersionForm?: boolean;
  /** 資料表有 `${key}_en` 欄位時，表單多一格英文 */
  bilingual?: boolean;
  /** 自訂：資料列 → 表單字串 */
  fromRow?: (row: Row) => string;
  /** 自訂：表單字串 → 資料庫值；回傳 { error } 表示格式錯誤 */
  toDb?: (value: string, form: Record<string, string>) => unknown | { error: string };
  /** 自訂輸入元件 */
  input?: (value: string, set: (v: string) => void, form: Record<string, string>) => ReactNode;
};

/** sort：排序用的值；沒給的話，render 回傳文字或數字時用它，否則該欄不能排序 */
export type VColumn = { label: string; render: (row: Row) => ReactNode; sort?: (row: Row) => unknown };

const STATUS_ORDER: Record<string, number> = { draft: 0, pending: 1, approved: 2, active: 3, archived: 4 };

type Props = {
  table: VTable;
  keyField: "code" | "key";
  rows: Row[];
  reload: () => Promise<void>;
  /** 代碼／名稱以外要顯示的欄位 */
  columns: VColumn[];
  fields: VField[];
  addLabel: string;
  emptyText: string;
  /** 建立新版本（各表的 RPC 不同）；values 已轉成資料庫值 */
  createVersion: (base: Row, values: Record<string, unknown>) => PromiseLike<{ error: any; data?: any }>;
};

type FormState = { mode: "create" | "edit" | "version"; base?: Row; values: Record<string, string> };

const isErr = (v: unknown): v is { error: string } => !!v && typeof v === "object" && "error" in (v as object) && !Array.isArray(v);

export default function VersionedTable({ table, keyField, rows, reload, columns, fields, addLabel, emptyText, createVersion }: Props) {
  const tenant = useTenant();
  const { t, nameOf } = useI18n();
  const [form, setForm] = useState<FormState | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const enCols = useEnglishColumns(table, fields.filter((f) => f.bilingual).map((f) => f.key));

  const grid = useGrid();
  const { ask, askRow } = useInlineAsk();
  const getters: Record<string, (r: Row) => unknown> = {
    __key: (r) => r[keyField],
    __version: (r) => r.version,
    __status: (r) => STATUS_ORDER[r.status] ?? 9,
    __from: (r) => r.effective_from,
    __to: (r) => r.effective_to,
    __reason: (r) => r.change_reason,
  };
  const sortableCols = new Set<string>();
  columns.forEach((c, i) => {
    const probe = (r: Row) => {
      if (c.sort) return c.sort(r);
      const n = c.render(r);
      return typeof n === "string" || typeof n === "number" ? n : undefined;
    };
    getters[`c${i}`] = probe;
    if (c.sort || rows.length === 0 || ["string", "number"].includes(typeof c.render(rows[0]))) sortableCols.add(`c${i}`);
  });
  const visible = grid.sortRows(
    rows.filter((r) => showArchived || r.status !== "archived"),
    getters
  );
  const archivedCount = rows.filter((r) => r.status === "archived").length;
  const sameKey = (r: Row) => rows.filter((x) => x[keyField] === r[keyField]);
  const hasOpenVersion = (r: Row) =>
    sameKey(r).some((x) => x.version > r.version && ["draft", "pending", "approved"].includes(x.status));
  const title = (r: Row) => `${r[keyField]}${r.name ? " " + nameOf(r) : ""} ${versionLabel(r.version)}`;

  // 表單欄位：雙語欄位後面插入英文欄位
  const formFields: VField[] = fields.flatMap((f) =>
    f.bilingual && enCols.includes(f.key)
      ? [f, { key: `${f.key}_en`, label: t(`${f.label}（英文）`, `${f.label} (English)`), type: f.type, inVersionForm: f.inVersionForm }]
      : [f]
  );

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

  type Action = "submit" | "approve" | "reject" | "activate" | "archive";
  const transition = (r: Row, action: Action, comment: string | null = null) =>
    run(() => supabase.rpc("transition_config", { p_table: table, p_id: r.id, p_action: action, p_comment: comment }));

  async function submit(r: Row) {
    if (!r.effective_from)
      return setMsg(t(`「${title(r)}」還沒有生效日。生效日要在草稿階段設定，請先編輯。`, `${title(r)} has no effective date. Set it while in draft (Edit), then submit.`));
    if (r.version > 1 && !r.change_reason) return setMsg(t("新版本請先填寫變更原因再送審。", "Enter a reason for change before submitting a new version."));
    await transition(r, "submit");
  }

  async function approve(r: Row) {
    const c = await ask(r.id, t(`核准「${title(r)}」。核准意見（可留空）：`, `Approve ${title(r)}. Comment (optional):`), { input: true, okLabel: t("核准", "Approve") });
    if (c === null) return;
    await transition(r, "approve", c.trim() || null);
  }

  async function reject(r: Row) {
    const c = await ask(r.id, t(`退回「${title(r)}」為草稿。退回原因：`, `Return ${title(r)} to draft. Reason:`), { input: true, okLabel: t("退回", "Return"), danger: true });
    if (c === null) return;
    if (!c.trim()) return setMsg(t("請填寫退回原因。", "Please enter a reason."));
    await transition(r, "reject", c.trim());
  }

  async function activate(r: Row) {
    const current = sameKey(r).find((x) => x.status === "active" && x.id !== r.id);
    if (current?.effective_from && r.effective_from <= current.effective_from)
      return setMsg(
        t(`新版本的生效日必須晚於目前生效版本（${current.effective_from}）。`, `The new version must take effect after the current active version (${current.effective_from}).`)
      );
    const note = current
      ? t(
          `\n\n目前生效的${versionLabel(current.version)}會自動封存，結束日設為 ${addDays(r.effective_from, -1)}。`,
          `\n\nThe current active ${versionLabel(current.version)} will be archived automatically, ending ${addDays(r.effective_from, -1)}.`
        )
      : "";
    if (!(await ask(r.id, t(`確定啟用「${title(r)}」？生效日 ${r.effective_from}。${note}`, `Activate ${title(r)}, effective ${r.effective_from}?${note}`), { okLabel: t("啟用", "Activate") }))) return;
    await transition(r, "activate");
  }

  async function archive(r: Row) {
    if (!(await ask(r.id, t(`確定封存「${title(r)}」？封存後不能再啟用。`, `Archive ${title(r)}? It can't be reactivated.`), { okLabel: t("封存", "Archive"), danger: true }))) return;
    await transition(r, "archive");
  }

  async function remove(r: Row) {
    if (!(await ask(r.id, t(`確定刪除草稿「${title(r)}」？`, `Delete draft ${title(r)}?`), { okLabel: t("刪除", "Delete"), danger: true }))) return;
    await run(() => supabase.from(table).delete().eq("id", r.id).eq("tenant_id", tenant.id).select("id"), true);
  }

  function openForm(mode: FormState["mode"], r?: Row) {
    setMsg("");
    const values: Record<string, string> = {};
    for (const f of formFields) {
      const fromBase = r && !(mode === "version" && ["effective_from", "change_reason"].includes(f.key));
      values[f.key] = fromBase ? (f.fromRow ? f.fromRow(r) : r[f.key] == null ? "" : String(r[f.key])) : "";
    }
    setForm({ mode, base: r, values });
  }

  /** 依欄位轉成資料庫值；有錯回傳錯誤訊息 */
  function collect(only: (f: VField) => boolean): Record<string, unknown> | string {
    const out: Record<string, unknown> = {};
    for (const f of formFields.filter(only)) {
      const raw = form!.values[f.key] ?? "";
      if (f.required && !raw.trim()) return t(`請填寫「${f.label}」。`, `Please fill in "${f.label}".`);
      let v: unknown;
      if (f.toDb) {
        v = f.toDb(raw, form!.values);
        if (isErr(v)) return v.error;
      } else if (f.type === "number") {
        if (raw.trim() && !Number.isFinite(Number(raw))) return t(`「${f.label}」必須是數字。`, `"${f.label}" must be a number.`);
        v = raw.trim() ? Number(raw) : null;
      } else v = raw.trim() || null;
      out[f.key] = v;
    }
    return out;
  }

  async function save() {
    if (!form) return;
    let ok = false;
    if (form.mode === "version") {
      if (!form.values.change_reason?.trim()) return setMsg(t("建立新版本必須填寫變更原因。", "A new version needs a reason for change."));
      const vals = collect((f) => !!f.inVersionForm || f.key === "effective_from" || f.key === "change_reason");
      if (typeof vals === "string") return setMsg(vals);
      ok = await run(() => createVersion(form.base!, vals));
    } else if (form.mode === "edit") {
      const vals = collect((f) => !f.createOnly);
      if (typeof vals === "string") return setMsg(vals);
      ok = await run(() => supabase.from(table).update(vals).eq("id", form.base!.id).eq("tenant_id", tenant.id).select("id"), true);
    } else {
      const vals = collect(() => true);
      if (typeof vals === "string") return setMsg(vals);
      ok = await run(() => supabase.from(table).insert({ ...vals, tenant_id: tenant.id, version: 1, status: "draft" }));
    }
    if (ok) setForm(null);
  }

  function renderInput(f: VField) {
    const value = form!.values[f.key] ?? "";
    const set = (v: string) => setForm((s) => (s ? { ...s, values: { ...s.values, [f.key]: v } } : s));
    const locked = (form!.mode !== "create" && f.createOnly) || (form!.mode === "version" && !f.inVersionForm && !["effective_from", "change_reason"].includes(f.key));
    if (f.input && !locked) return f.input(value, set, form!.values);
    if (f.type === "select")
      return (
        <select value={value} onChange={(e) => set(e.target.value)} disabled={locked}>
          {!f.required && <option value="">{t("（無）", "(none)")}</option>}
          {f.options?.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      );
    if (f.type === "textarea") return <textarea rows={2} value={value} disabled={locked} placeholder={f.placeholder} onChange={(e) => set(e.target.value)} />;
    return (
      <input
        type={f.type === "number" ? "number" : f.type === "date" ? "date" : "text"}
        value={value}
        disabled={locked}
        placeholder={f.placeholder}
        onChange={(e) => set(e.target.value)}
      />
    );
  }

  const formTitle =
    form?.mode === "create"
      ? addLabel
      : form?.mode === "edit"
        ? t("編輯草稿", "Edit draft")
        : t(`建立「${form?.base?.[keyField]}」的新版本`, `New version of ${form?.base?.[keyField]}`);

  const formCard = form ? (
    <div className="card form">
      <h3>{formTitle}</h3>
      {form.mode === "version" && (
        <p className="muted">
          {t(
            `以${versionLabel(form.base!.version)}為基礎；新版本為草稿，需送審核准後才會生效。灰色欄位沿用原版本，建立後可在草稿中修改。`,
            `Based on ${versionLabel(form.base!.version)}. The new version starts as a draft and takes effect only after approval. Greyed fields are copied and can be edited in the draft.`
          )}
        </p>
      )}
      <div className="grid">
        {formFields.map((f) => (
          <label key={f.key}>
            <span>
              {f.label}
              {(f.required || (form.mode === "version" && f.key === "change_reason")) && <em className="req">*</em>}
            </span>
            {renderInput(f)}
            {f.hint && <small className="muted">{f.hint}</small>}
          </label>
        ))}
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
  ) : null;

  return (
    <div>
      <div className="toolbar">
        {tenant.canEdit && !form && (
          <button className="primary" onClick={() => openForm("create")}>
            ＋ {addLabel}
          </button>
        )}
        {archivedCount > 0 && (
          <label className="muted">
            <input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} /> {t("顯示已封存", "Show archived")} (
            {archivedCount})
          </label>
        )}
      </div>

      {form && form.mode === "create" && formCard}

      {msg && <p className="error">{msg}</p>}

      <GridTable grid={grid}>
        <thead>
          <tr>
            <GridTh grid={grid} id="__key">{keyField === "key" ? t("變數", "Key") : t("代碼", "Code")}</GridTh>
            {columns.map((c, i) => (
              <GridTh key={c.label} grid={grid} id={`c${i}`} sortable={sortableCols.has(`c${i}`)}>
                {c.label}
              </GridTh>
            ))}
            <GridTh grid={grid} id="__version">{t("版本", "Version")}</GridTh>
            <GridTh grid={grid} id="__status">{t("狀態", "Status")}</GridTh>
            <GridTh grid={grid} id="__from">{t("生效日", "Effective from")}</GridTh>
            <GridTh grid={grid} id="__to">{t("結束日", "Effective to")}</GridTh>
            <GridTh grid={grid} id="__reason">{t("變更原因", "Reason")}</GridTh>
            <GridTh grid={grid} id="__actions" sortable={false} resizable={false} />
          </tr>
        </thead>
        <tbody>
          {visible.length === 0 && (
            <tr>
              <td colSpan={columns.length + 7} className="muted">
                {emptyText}
              </td>
            </tr>
          )}
          {visible.map((r) => {
            if (form && form.mode !== "create" && form.base?.id === r.id)
              return (
                <tr key={r.id} className="editing-row">
                  <td colSpan={columns.length + 7}>{formCard}</td>
                </tr>
              );
            const s = statusInfo(r.status);
            return (
              <Fragment key={r.id}>
              <tr className={r.status === "archived" ? "inactive" : ""}>
                <td>
                  <code>{r[keyField]}</code>
                </td>
                {columns.map((c) => (
                  <td key={c.label}>{c.render(r)}</td>
                ))}
                <td>{versionLabel(r.version)}</td>
                <td>
                  <span className={`badge ${s.cls}`}>{s.label}</span>
                </td>
                <td>{r.effective_from ?? <span className="muted">{t("未設定", "Not set")}</span>}</td>
                <td>{r.effective_to ?? "—"}</td>
                <td>{r.change_reason ?? "—"}</td>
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
                  {r.status === "pending" &&
                    (tenant.canApprove ? (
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
                    ))}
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
              {askRow(r.id, 12)}
              </Fragment>
            );
          })}
        </tbody>
      </GridTable>
    </div>
  );
}
