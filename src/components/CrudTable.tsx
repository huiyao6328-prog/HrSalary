"use client";

import { Fragment, ReactNode, useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { dbErrorMessage } from "@/lib/errors";
import { useTenant } from "@/lib/tenant";
import { getLang, localName, tr, useI18n } from "@/lib/i18n";
import type { Option, Row } from "@/lib/useRows";
import { GridTable, GridTh, useGrid } from "@/components/DataGrid";
import { useInlineAsk } from "@/components/InlineAsk";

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
  /** 表單裡留一格空白（只用在 formColumns 版面） */
  gap?: boolean;
  /** 輸入框寬度：xs = 約 6 個字元（數字、短代碼），s = 約 12 個字元；沒給時數字欄自動用 xs、日期用 s */
  width?: "xs" | "s" | number;
  /** 依其他欄位目前的值決定選項（例如依廠房列出樓層） */
  optionsFn?: (form: Record<string, string>) => Option[];
  /** 這個欄位改變時，清空哪些欄位（例如換廠房就清掉樓層） */
  resetKeys?: string[];
  /** 表單裡顯示的短欄名；有設時，右上角「？」會顯示完整欄名與說明 */
  formLabel?: string;
  hideInForm?: boolean;
  /** 排序用的值；沒給就用欄位原始值（選單欄位用選項文字） */
  sortValue?: (row: Row) => unknown;
  /** 只在新增時可填，編輯時鎖住 */
  createOnly?: boolean;
  /** 資料雙語：資料表有 `${key}_en` 欄位時，表單自動多一格英文 */
  bilingual?: boolean;
  format?: (row: Row) => ReactNode;
  /** 唯讀、由其他欄位自動算出的欄位（表單只顯示、不能改；存檔時寫入算出的值） */
  computed?: (form: Record<string, string>) => string;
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
  /** 提供後，工具列右側出現搜尋框；回傳可被搜尋的文字 */
  searchText?: (row: Row) => string;
  searchPlaceholder?: string;
  rowActions?: (row: Row) => ReactNode;
  expandRow?: (row: Row) => ReactNode;
  /** 在這一列下方多插一列（例如確認／輸入面板）；回傳 null 就不顯示 */
  rowPanel?: (row: Row) => ReactNode;
  emptyText?: string;
  /** 存檔前的額外檢查；回傳錯誤訊息表示不能存 */
  validate?: (payload: Record<string, unknown>, editingId: string | null) => string | null;
  /** 停用前的確認文字；回傳 null 表示不用確認 */
  confirmDeactivate?: (row: Row) => string | null;
  /** 篩選、隱藏時仍要能寫入的資料表（rows 來自檢視表時，寫入用這張表） */
  writeTable?: string;
  /** 新增時一併寫入的固定值（例如子表的 competency_id） */
  fixed?: Record<string, unknown>;
  /** 允許刪除（用於對應表；回傳確認文字，null 表示不需確認） */
  allowDelete?: (row: Row) => string | null;
  /** 編輯表單固定幾欄（窄螢幕自動減少）；沒給就依寬度自動排 */
  formColumns?: number;
  /** 表單的列：每列是欄位 key 的清單，一列一組，欄寬各自依內容；沒列到的欄位放最後一列 */
  formLayout?: string[][];
  /** 提供後：列表最前面多一個編輯圖示，按下去交給外面處理（不在原列展開）；列尾的「編輯」「明細」按鈕隱藏，「新增」也交給外面（傳入 null） */
  openRow?: (row: Row | null) => void;
  /** 提供後：只畫這一筆（或新增）的編輯表單，不畫列表。儲存鍵放在表單右上方 */
  formOnly?: { row: Row | null; onSaved: (id: string) => void; onCancel: () => void; title?: string };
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

/** 標籤欄位：英文模式優先用 `${key}_en`，沒有就退回中文 */
function tagsOf(row: Row, key: string): string[] {
  const en = row[`${key}_en`] as string[] | null | undefined;
  if (getLang() === "en" && Array.isArray(en) && en.length) return en;
  return (row[key] as string[] | null) ?? [];
}

export function optionLabel(options: Option[] | undefined, value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  const o = options?.find((x) => x.value === value);
  if (!o) return "—";
  return o.inactive ? `${o.label}${tr("（已停用）", " (inactive)")}` : o.label;
}

export default function CrudTable({
  table,
  rows,
  reload,
  fields,
  activeField = IS_ACTIVE,
  defaults = {},
  addLabel,
  searchText,
  searchPlaceholder,
  rowActions,
  expandRow,
  rowPanel,
  emptyText,
  validate,
  confirmDeactivate,
  writeTable,
  fixed,
  allowDelete,
  formColumns,
  formLayout,
  openRow,
  formOnly,
}: Props) {
  const tenant = useTenant();
  const { t } = useI18n();
  const [form, setForm] = useState<FormState | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState(false);
  const [showInactive, setShowInactive] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [hintOpen, setHintOpen] = useState<string | null>(null);

  const enColumns = useEnglishColumns(
    writeTable ?? table,
    fields.filter((f) => f.bilingual).map((f) => f.key)
  );
  const listFields = fields.filter((f) => !f.hideInList && !f.gap);
  const layoutFields = fields
    .filter((f) => !f.hideInForm)
    .flatMap((f) =>
      f.bilingual && enColumns.includes(f.key)
        ? [f, { ...f, key: `${f.key}_en`, label: t(`${f.label}（英文）`, `${f.label} (English)`), required: false, placeholder: undefined, hint: undefined }]
        : [f]
    );
  const formFields = layoutFields.filter((f) => !f.gap);
  const labels = activeField?.labels ?? {
    on: t("使用中", "Active"),
    off: t("已停用", "Inactive"),
    deactivate: t("停用", "Deactivate"),
    activate: t("啟用", "Activate"),
  };
  const addText = addLabel ?? t("新增", "Add");
  const formInit = useRef(false);
  useEffect(() => {
    if (!formOnly || formInit.current) return;
    formInit.current = true;
    const f: FormState = {};
    for (const fd of formFields) f[fd.key] = formOnly.row ? toFormValue(fd, formOnly.row[fd.key]) : defaults[fd.key] ?? "";
    setForm(f);
    setEditingId(formOnly.row?.id ?? null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [formOnly]);
  const isActive = (r: Row) => !activeField || r[activeField.key] === activeField.on;
  const grid = useGrid();
  const { ask, panel, has } = useInlineAsk();
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const sortGetters: Record<string, (r: Row) => unknown> = {};
  for (const fd of listFields) {
    sortGetters[fd.key] =
      fd.sortValue ??
      ((r: Row) => {
        const v = r[fd.key];
        if (fd.type === "select") return optionLabel(fd.options, v);
        if (fd.type === "tags") return tagsOf(r, fd.key).join(" ");
        if (`${fd.key}_en` in r) return localName(r, fd.key);
        return v;
      });
  }
  sortGetters.__status = (r: Row) => (isActive(r) ? 1 : 0);
  const visible = grid.sortRows(
    rows.filter((r) => (showInactive || isActive(r)) && (!q || !searchText || searchText(r).toLowerCase().includes(q))),
    sortGetters
  );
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
      if (fd.required && !form[fd.key]?.trim()) return setMsg(t(`請填寫「${fd.label}」。`, `Please fill in "${fd.label}".`));
      if (fd.type === "number" && form[fd.key]?.trim() && !Number.isFinite(Number(form[fd.key])))
        return setMsg(t(`「${fd.label}」必須是數字。`, `"${fd.label}" must be a number.`));
    }
    const payload: Record<string, unknown> = {};
    for (const fd of formFields) {
      if (editingId && fd.createOnly) continue;
      payload[fd.key] = toDbValue(fd, fd.computed ? fd.computed(form) : form[fd.key] ?? "");
    }
    const invalid = validate?.(payload, editingId);
    if (invalid) return setMsg(invalid);
    setBusy(true);
    const res = editingId
      ? await supabase.from(writeTable ?? table).update(payload).eq("id", editingId).eq("tenant_id", tenant.id).select("id")
      : await supabase.from(writeTable ?? table).insert({ ...payload, ...fixed, tenant_id: tenant.id }).select("id");
    if (res.error || !res.data?.length) {
      setBusy(false);
      return setMsg(res.error ? dbErrorMessage(res.error) : t("沒有權限執行此操作，或資料已不存在。", "No permission, or the record no longer exists."));
    }
    await reload();
    setBusy(false);
    setMsg("");
    if (formOnly) {
      const id = (res.data[0] as { id: string }).id;
      setEditingId(id);
      setSavedAt(true);
      formOnly.onSaved(id);
      return;
    }
    setForm(null);
    setEditingId(null);
  }

  async function toggleActive(row: Row) {
    if (!activeField) return;
    if (isActive(row)) {
      const text = confirmDeactivate?.(row);
      if (text && !(await ask(row.id, text, { okLabel: labels.deactivate, danger: true }))) return;
    }
    const next = isActive(row) ? activeField.off : activeField.on;
    setBusy(true);
    const { data, error } = await supabase
      .from(writeTable ?? table)
      .update({ [activeField.key]: next })
      .eq("id", row.id)
      .eq("tenant_id", tenant.id)
      .select("id");
    if (error || !data?.length) {
      setBusy(false);
      return setMsg(error ? dbErrorMessage(error) : t("沒有權限執行此操作，或資料已不存在。", "No permission, or the record no longer exists."));
    }
    await reload();
    setBusy(false);
    setMsg("");
  }

  async function remove(row: Row) {
    const text = allowDelete?.(row);
    if (text && !(await ask(row.id, text, { okLabel: t("刪除", "Delete"), danger: true }))) return;
    setBusy(true);
    const { data, error } = await supabase
      .from(writeTable ?? table)
      .delete()
      .eq("id", row.id)
      .eq("tenant_id", tenant.id)
      .select("id");
    if (error || !data?.length) {
      setBusy(false);
      return setMsg(error ? dbErrorMessage(error) : t("沒有權限執行此操作，或資料已不存在。", "No permission, or the record no longer exists."));
    }
    await reload();
    setBusy(false);
    setMsg("");
  }

  function renderInput(fd: FieldDef) {
    const value = form?.[fd.key] ?? "";
    const set = (v: string) =>
      setForm((f) => {
        const n = { ...(f ?? {}), [fd.key]: v };
        for (const k of fd.resetKeys ?? []) n[k] = "";
        return n;
      });
    const disabled = !!editingId && fd.createOnly;
    if (fd.computed) return <input value={fd.computed(form ?? {})} readOnly tabIndex={-1} aria-readonly="true" style={{ background: "var(--line-soft, #eef1f4)" }} />;
    if (fd.type === "select") {
      const opts = (fd.optionsFn ? fd.optionsFn(form ?? {}) : fd.options ?? []).filter(
        (o) => !(fd.excludeSelf && o.value === editingId) && (!o.inactive || o.value === value)
      );
      return (
        <select value={value} onChange={(e) => set(e.target.value)} disabled={disabled}>
          <option value="">{fd.required ? t("請選擇", "Select…") : t("（無）", "(none)")}</option>
          {opts.map((o) => (
            <option key={o.value} value={o.value}>
              {o.inactive ? `${o.label}${t("（已停用）", " (inactive)")}` : o.label}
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
    if (fd.type === "tags") return tagsOf(row, fd.key).join(t("、", ", ")) || "—";
    if (v === null || v === undefined || v === "") return "—";
    if (`${fd.key}_en` in row) return localName(row, fd.key) || "—";
    return String(v);
  }

  const colCount = listFields.length + 1 + (activeField ? 1 : 0) + (openRow ? 1 : 0);

  const formButtons = (
    <div className="actions" style={formOnly ? { margin: 0, alignItems: "center" } : undefined}>
      {formOnly && savedAt && <span className="badge ok">{t("已儲存", "Saved")}</span>}
      {(!formOnly || tenant.canEdit) && (
        <button className="primary" onClick={save} disabled={busy}>
          {busy ? t("儲存中…", "Saving…") : t("儲存", "Save")}
        </button>
      )}
      <button
        onClick={() => {
          if (formOnly) return formOnly.onCancel();
          setForm(null);
          setEditingId(null);
          setMsg("");
        }}
        disabled={busy}
      >
        {formOnly ? t("回清單", "Back to list") : t("取消", "Cancel")}
      </button>
    </div>
  );

  const formCard = form ? (
    <div className="card form">
      {formOnly ? (
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap", marginBottom: 8 }}>
          <h3 style={{ margin: 0 }}>{formOnly.title ?? (editingId ? t("編輯", "Edit") : addText)}</h3>
          {formButtons}
        </div>
      ) : (
        <h3>{editingId ? t("編輯", "Edit") : addText}</h3>
      )}
      {formOnly && msg && <p className="error">{msg}</p>}
      <fieldset disabled={!!formOnly && !tenant.canEdit} style={{ border: 0, margin: 0, padding: 0, minWidth: 0 }}>
      {(() => {
        const field = (fd: FieldDef) =>
          fd.gap ? (
            <div key={fd.key} aria-hidden="true" />
          ) : (
            <label
              key={fd.key}
              className={`f-${typeof fd.width === "string" ? fd.width : fd.width ? "n" : fd.type === "number" ? "xs" : fd.type === "date" ? "s" : "full"}`}
              style={typeof fd.width === "number" ? { width: `calc(${fd.width}ch + 28px)` } : undefined}
            >
              <span className="f-label">
                {fd.formLabel ?? fd.label}
                {fd.required && <em className="req">*</em>}
              </span>
              {renderInput(fd)}
              {(fd.hint || fd.formLabel) && (
                <>
                  <button
                    type="button"
                    className="hint-btn"
                    aria-label={t("說明", "Help")}
                    aria-expanded={hintOpen === fd.key}
                    onClick={(e) => {
                      e.preventDefault();
                      setHintOpen(hintOpen === fd.key ? null : fd.key);
                    }}
                  >
                    ?
                  </button>
                  {hintOpen === fd.key && (
                    <small className="hint-pop">
                      {fd.formLabel ? fd.label : ""}
                      {fd.formLabel && fd.hint ? "：" : ""}
                      {fd.hint}
                    </small>
                  )}
                </>
              )}
            </label>
          );
        if (!formLayout)
          return (
            <div className="grid" style={formColumns ? ({ "--cols": formColumns } as React.CSSProperties) : undefined} data-cols={formColumns ? "fixed" : undefined}>
              {layoutFields.map(field)}
            </div>
          );
        const byKey = new Map(layoutFields.map((f) => [f.key, f]));
        const listed = new Set(formLayout.flat());
        const rowsOf = formLayout.map((keys) =>
          keys.flatMap((k) => [byKey.get(k), listed.has(`${k}_en`) ? undefined : byKey.get(`${k}_en`)]).filter((x): x is FieldDef => !!x)
        );
        const used = new Set(rowsOf.flat().map((f) => f.key));
        const rest = layoutFields.filter((f) => !used.has(f.key));
        if (rest.length) rowsOf.push(rest);
        return (
          <div className="frows">
            {rowsOf.map((r, i) => (
              <div className="frow" key={i}>
                {r.map(field)}
              </div>
            ))}
          </div>
        );
      })()}
      </fieldset>
      {!formOnly && formButtons}
    </div>
  ) : null;

  if (formOnly) return <div>{formCard}</div>;

  return (
    <div>
      <div className="toolbar">
        {tenant.canEdit && !form && (
          <button className="primary" onClick={() => (openRow ? openRow(null) : openCreate())}>
            ＋ {addText}
          </button>
        )}
        {activeField && inactiveCount > 0 && (
          <label className="muted">
            <input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} />{" "}
            {t(`顯示${labels.off}`, `Show ${labels.off.toLowerCase()}`)} ({inactiveCount})
          </label>
        )}
        {searchText && (
          <input
            type="search"
            className="search-box"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={searchPlaceholder ?? t("搜尋", "Search")}
          />
        )}
      </div>

      {form && !editingId && formCard}

      {msg && <p className="error">{msg}</p>}

      <GridTable grid={grid}>
        <thead>
          <tr>
            {openRow && <GridTh grid={grid} id="__open" sortable={false} resizable={false} />}
            {listFields.map((fd) => (
              <GridTh key={fd.key} grid={grid} id={fd.key} size={fd.type === "number" || fd.type === "date" || /(^|_)(code|no|order|level|sequence|sort)/i.test(fd.key) ? "min" : "auto"}>
                {fd.label}
              </GridTh>
            ))}
            {activeField && (
              <GridTh grid={grid} id="__status">
                {t("狀態", "Status")}
              </GridTh>
            )}
            <GridTh grid={grid} id="__actions" sortable={false} resizable={false} />
          </tr>
        </thead>
        <tbody>
          {visible.length === 0 && (
            <tr>
              <td colSpan={colCount} className="muted">
                {emptyText ?? t("目前沒有資料。", "No records yet.")}
              </td>
            </tr>
          )}
          {visible.map((row) =>
            form && editingId === row.id ? (
              <tr key={row.id} className="editing-row">
                <td colSpan={colCount}>{formCard}</td>
              </tr>
            ) : (
            <Fragment key={row.id}>
              <tr className={isActive(row) ? "" : "inactive"}>
                {openRow && (
                  <td style={{ width: 44, whiteSpace: "nowrap" }}>
                    <button
                      onClick={() => openRow(row)}
                      aria-label={t("編輯／詳細資料", "Edit / details")}
                      title={t("編輯／詳細資料", "Edit / details")}
                      style={{ width: 34, height: 34, padding: 0, display: "inline-flex", alignItems: "center", justifyContent: "center" }}
                    >
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M12 20h9" />
                        <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
                      </svg>
                    </button>
                  </td>
                )}
                {listFields.map((fd) => (
                  <td key={fd.key}>{renderCell(fd, row)}</td>
                ))}
                {activeField && <td>{isActive(row) ? <span className="badge ok">{labels.on}</span> : <span className="badge">{labels.off}</span>}</td>}
                <td className="row-actions">
                  {expandRow && !openRow && (
                    <button onClick={() => setExpandedId(expandedId === row.id ? null : row.id)}>
                      {expandedId === row.id ? t("收合", "Collapse") : t("明細", "Details")}
                    </button>
                  )}
                  {tenant.canEdit && (
                    <>
                      {!openRow && (
                        <button onClick={() => openEdit(row)} disabled={busy}>
                          {t("編輯", "Edit")}
                        </button>
                      )}
                      {activeField && (
                        <button onClick={() => toggleActive(row)} disabled={busy}>
                          {isActive(row) ? labels.deactivate : labels.activate}
                        </button>
                      )}
                      {allowDelete && (
                        <button onClick={() => remove(row)} disabled={busy}>
                          {t("刪除", "Delete")}
                        </button>
                      )}
                    </>
                  )}
                  {rowActions?.(row)}
                </td>
              </tr>
              {(rowPanel?.(row) || has(row.id)) && (
                <tr className="expand">
                  <td colSpan={colCount}>
                    {panel(row.id)}
                    {rowPanel?.(row)}
                  </td>
                </tr>
              )}
              {expandRow && expandedId === row.id && (
                <tr className="expand">
                  <td colSpan={colCount}>{expandRow(row)}</td>
                </tr>
              )}
            </Fragment>
            )
          )}
        </tbody>
      </GridTable>
    </div>
  );
}

/**
 * 檢查資料表是否已有英文欄位（例如 name_en）。
 * 欄位不存在時 PostgREST 會回錯誤，這時表單就不顯示英文欄位。
 */
export function useEnglishColumns(table: string, keys: string[]): string[] {
  const [found, setFound] = useState<string[]>([]);
  const keyList = keys.join(",");
  useEffect(() => {
    if (!keyList) return;
    let cancelled = false;
    Promise.all(
      keyList.split(",").map(async (k) => {
        const { error } = await supabase.from(table).select(`${k}_en`).limit(0);
        return error ? null : k;
      })
    ).then((r) => {
      if (!cancelled) setFound(r.filter((k): k is string => !!k));
    });
    return () => {
      cancelled = true;
    };
  }, [table, keyList]);
  return found;
}
