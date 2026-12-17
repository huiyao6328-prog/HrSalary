"use client";

import { Fragment, ReactNode, useState } from "react";
import { supabase } from "@/lib/supabase";
import { dbErrorMessage } from "@/lib/errors";
import { useTenant } from "@/lib/tenant";
import type { Option, Row } from "@/lib/useRows";

export type FieldDef = {
  key: string;
  label: string;
  type?: "text" | "number" | "select" | "date" | "tags" | "textarea";
  required?: boolean;
  options?: Option[];
  /** select 選單排除目前這筆（例如上級部門不能選自己） */
  excludeSelf?: boolean;
  placeholder?: string;
  hint?: string;
  hideInList?: boolean;
  hideInForm?: boolean;
  /** 只在新增時可填，編輯時鎖住 */
  createOnly?: boolean;
  format?: (row: Row) => ReactNode;
};

export type ActiveField = {
  key: string;
  on: unknown;
  off: unknown;
  /** 狀態與按鈕文字，預設為 使用中／已停用、停用／啟用 */
  labels?: { on: string; off: string; deactivate: string; activate: string };
};

type Props = {
  table: string;
  rows: Row[];
  reload: () => Promise<void> | void;
  fields: FieldDef[];
  /** 預設為 is_active；設為 null 表示這張表沒有停用欄位 */
  activeField?: ActiveField | null;
  defaults?: Record<string, string>;
  addLabel?: string;
  rowActions?: (row: Row) => ReactNode;
  expandRow?: (row: Row) => ReactNode;
  emptyText?: string;
  /** 存檔前的額外檢查；回傳錯誤訊息表示不能存 */
  validate?: (payload: Record<string, unknown>, editingId: string | null) => string | null;
};

type FormState = Record<string, string>;

const IS_ACTIVE: ActiveField = { key: "is_active", on: true, off: false };

function toFormValue(field: FieldDef, value: unknown): string {
  if (value === null || value === undefined) return "";
  if (field.type === "tags") return (value as string[]).join("、");
  return String(value);
}

function toDbValue(field: FieldDef, value: string): unknown {
  const v = value.trim();
  if (field.type === "tags") return v ? v.split(/[,，、]/).map((s) => s.trim()).filter(Boolean) : [];
  if (v === "") return null;
  if (field.type === "number") return Number(v);
  return v;
}

export function optionLabel(options: Option[] | undefined, value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  const o = options?.find((x) => x.value === value);
  if (!o) return "—";
  return o.inactive ? `${o.label}（已停用）` : o.label;
}

export default function CrudTable({
  table,
  rows,
  reload,
  fields,
  activeField = IS_ACTIVE,
  defaults = {},
  addLabel = "新增",
  rowActions,
  expandRow,
  emptyText = "目前沒有資料。",
  validate,
}: Props) {
  const tenant = useTenant();
  const [form, setForm] = useState<FormState | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showInactive, setShowInactive] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  const listFields = fields.filter((f) => !f.hideInList);
  const formFields = fields.filter((f) => !f.hideInForm);
  const labels = activeField?.labels ?? { on: "使用中", off: "已停用", deactivate: "停用", activate: "啟用" };
  const isActive = (r: Row) => !activeField || r[activeField.key] === activeField.on;
  const visible = rows.filter((r) => showInactive || isActive(r));
  const inactiveCount = rows.length - rows.filter(isActive).length;

  function openCreate() {
    const f: FormState = {};
    for (const fd of formFields) f[fd.key] = defaults[fd.key] ?? "";
    setForm(f);
    setEditingId(null);
    setMsg("");
  }

  function openEdit(row: Row) {
    const f: FormState = {};
    for (const fd of formFields) f[fd.key] = toFormValue(fd, row[fd.key]);
    setForm(f);
    setEditingId(row.id);
    setMsg("");
  }

  async function save() {
    if (!form) return;
    for (const fd of formFields) {
      if (fd.required && !form[fd.key]?.trim()) return setMsg(`請填寫「${fd.label}」。`);
      if (fd.type === "number" && form[fd.key]?.trim() && !Number.isFinite(Number(form[fd.key])))
        return setMsg(`「${fd.label}」必須是數字。`);
    }
    const payload: Record<string, unknown> = {};
    for (const fd of formFields) {
      if (editingId && fd.createOnly) continue;
      payload[fd.key] = toDbValue(fd, form[fd.key] ?? "");
    }
    const invalid = validate?.(payload, editingId);
    if (invalid) return setMsg(invalid);
    setBusy(true);
    const res = editingId
      ? await supabase.from(table).update(payload).eq("id", editingId).eq("tenant_id", tenant.id).select("id")
      : await supabase.from(table).insert({ ...payload, tenant_id: tenant.id }).select("id");
    if (res.error || !res.data?.length) {
      setBusy(false);
      return setMsg(res.error ? dbErrorMessage(res.error) : "沒有權限執行此操作，或資料已不存在。");
    }
    await reload();
    setBusy(false);
    setForm(null);
    setEditingId(null);
    setMsg("");
  }

  async function toggleActive(row: Row) {
    if (!activeField) return;
    const next = isActive(row) ? activeField.off : activeField.on;
    setBusy(true);
    const { data, error } = await supabase
      .from(table)
      .update({ [activeField.key]: next })
      .eq("id", row.id)
      .eq("tenant_id", tenant.id)
      .select("id");
    if (error || !data?.length) {
      setBusy(false);
      return setMsg(error ? dbErrorMessage(error) : "沒有權限執行此操作，或資料已不存在。");
    }
    await reload();
    setBusy(false);
    setMsg("");
  }

  function renderInput(fd: FieldDef) {
    const value = form?.[fd.key] ?? "";
    const set = (v: string) => setForm((f) => ({ ...(f ?? {}), [fd.key]: v }));
    const disabled = !!editingId && fd.createOnly;
    if (fd.type === "select") {
      const opts = (fd.options ?? []).filter(
        (o) => !(fd.excludeSelf && o.value === editingId) && (!o.inactive || o.value === value)
      );
      return (
        <select value={value} onChange={(e) => set(e.target.value)} disabled={disabled}>
          <option value="">{fd.required ? "請選擇" : "（無）"}</option>
          {opts.map((o) => (
            <option key={o.value} value={o.value}>
              {o.inactive ? `${o.label}（已停用）` : o.label}
            </option>
          ))}
        </select>
      );
    }
    if (fd.type === "textarea")
      return <textarea value={value} onChange={(e) => set(e.target.value)} placeholder={fd.placeholder} rows={2} />;
    return (
      <input
        type={fd.type === "number" ? "number" : fd.type === "date" ? "date" : "text"}
        value={value}
        placeholder={fd.placeholder}
        onChange={(e) => set(e.target.value)}
        disabled={disabled}
      />
    );
  }

  function renderCell(fd: FieldDef, row: Row): ReactNode {
    if (fd.format) return fd.format(row);
    const v = row[fd.key];
    if (fd.type === "select") return optionLabel(fd.options, v);
    if (fd.type === "tags") return (v as string[] | null)?.join("、") || "—";
    if (v === null || v === undefined || v === "") return "—";
    return String(v);
  }

  const colCount = listFields.length + 1 + (activeField ? 1 : 0);

  return (
    <div>
      <div className="toolbar">
        {tenant.canEdit && !form && (
          <button className="primary" onClick={openCreate}>
            ＋ {addLabel}
          </button>
        )}
        {activeField && inactiveCount > 0 && (
          <label className="muted">
            <input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} />{" "}
            顯示{labels.off}（{inactiveCount}）
          </label>
        )}
      </div>

      {form && (
        <div className="card form">
          <h3>{editingId ? "編輯" : addLabel}</h3>
          <div className="grid">
            {formFields.map((fd) => (
              <label key={fd.key}>
                <span>
                  {fd.label}
                  {fd.required && <em className="req">*</em>}
                </span>
                {renderInput(fd)}
                {fd.hint && <small className="muted">{fd.hint}</small>}
              </label>
            ))}
          </div>
          <div className="actions">
            <button className="primary" onClick={save} disabled={busy}>
              {busy ? "儲存中…" : "儲存"}
            </button>
            <button
              onClick={() => {
                setForm(null);
                setEditingId(null);
                setMsg("");
              }}
              disabled={busy}
            >
              取消
            </button>
          </div>
        </div>
      )}

      {msg && <p className="error">{msg}</p>}

      <table>
        <thead>
          <tr>
            {listFields.map((fd) => (
              <th key={fd.key}>{fd.label}</th>
            ))}
            {activeField && <th>狀態</th>}
            <th></th>
          </tr>
        </thead>
        <tbody>
          {visible.length === 0 && (
            <tr>
              <td colSpan={colCount} className="muted">
                {emptyText}
              </td>
            </tr>
          )}
          {visible.map((row) => (
            <Fragment key={row.id}>
              <tr className={isActive(row) ? "" : "inactive"}>
                {listFields.map((fd) => (
                  <td key={fd.key}>{renderCell(fd, row)}</td>
                ))}
                {activeField && <td>{isActive(row) ? <span className="badge ok">{labels.on}</span> : <span className="badge">{labels.off}</span>}</td>}
                <td className="row-actions">
                  {expandRow && (
                    <button onClick={() => setExpandedId(expandedId === row.id ? null : row.id)}>
                      {expandedId === row.id ? "收合" : "明細"}
                    </button>
                  )}
                  {tenant.canEdit && (
                    <>
                      <button onClick={() => openEdit(row)} disabled={busy}>
                        編輯
                      </button>
                      {activeField && (
                        <button onClick={() => toggleActive(row)} disabled={busy}>
                          {isActive(row) ? labels.deactivate : labels.activate}
                        </button>
                      )}
                    </>
                  )}
                  {rowActions?.(row)}
                </td>
              </tr>
              {expandRow && expandedId === row.id && (
                <tr className="expand">
                  <td colSpan={colCount}>{expandRow(row)}</td>
                </tr>
              )}
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );
}
