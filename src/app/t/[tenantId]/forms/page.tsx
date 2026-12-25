"use client";

import { Fragment, useEffect, useState } from "react";
import { useInlineAsk } from "@/components/InlineAsk";
import VersionedTable from "@/components/VersionedTable";
import { dbErrorMessage } from "@/lib/errors";
import { FREQUENCIES, frequencyLabel, ITEM_TYPES, itemTypeLabel } from "@/lib/forms";
import { useI18n } from "@/lib/i18n";
import { statusInfo, versionLabel } from "@/lib/status";
import { supabase } from "@/lib/supabase";
import { useTenant } from "@/lib/tenant";
import { Row, useRows } from "@/lib/useRows";

const EMPTY = { label: "", label_en: "", item_type: "check", options: "", unit: "", required: false, min_value: "", max_value: "", sort_order: "" };

export default function FormsPage() {
  const tenant = useTenant();
  const { t, nameOf } = useI18n();
  const forms = useRows("forms", tenant.id, [{ column: "code" }, { column: "version", ascending: false }]);
  const items = useRows("form_items", tenant.id, [{ column: "sort_order" }, { column: "created_at" }]);
  const [formId, setFormId] = useState("");
  const loadError = forms.error || items.error;

  // 預設選第一張草稿版本（最需要編輯項目），沒有就選第一筆
  useEffect(() => {
    if (!formId && forms.rows.length) setFormId((forms.rows.find((f) => f.status === "draft") ?? forms.rows[0]).id);
  }, [forms.rows, formId]);
  const sel = forms.rows.find((f) => f.id === formId);

  return (
    <>
      <h1>{t("表格", "Forms")}</h1>
      <p className="muted">
        {t(
          "表格的名稱、版本與填寫頻率用版本管理（草稿 → 送審 → 核准 → 啟用）。項目（勾選、數字、文字、選單）只能在「草稿」版本編輯；已核准的表格要改，請建立新版本。啟用後的表格到「填寫表格」頁填寫，填寫紀錄不能修改，填錯只能補一筆更正。",
          "Forms are versioned (Draft → Submit → Approve → Activate). Items (checkbox, number, text, dropdown) can be edited only in a draft version; to change an approved form, create a new version. Active forms are filled in under Fill in; records can't be edited, only corrected by a new entry."
        )}
      </p>
      {loadError && <p className="error">{loadError}</p>}
      <VersionedTable
        table="forms"
        keyField="code"
        rows={forms.rows}
        reload={forms.reload}
        addLabel={t("新增表格", "Add form")}
        emptyText={t("目前沒有表格。", "No forms yet.")}
        columns={[
          {
            label: t("名稱", "Name"),
            sort: (r) => nameOf(r),
            render: (r) => (
              <>
                {nameOf(r)}
                {r.description && <div className="muted">{nameOf(r, "description")}</div>}
              </>
            ),
          },
          { label: t("填寫頻率", "Frequency"), render: (r) => frequencyLabel(r.frequency), sort: (r) => frequencyLabel(r.frequency) },
          { label: t("項目數", "Items"), render: (r) => items.rows.filter((i) => i.form_id === r.id).length, sort: (r) => items.rows.filter((i) => i.form_id === r.id).length },
        ]}
        fields={[
          { key: "code", label: t("表格編號", "Form no."), required: true, createOnly: true, placeholder: t("例如 QC-001", "e.g. QC-001") },
          { key: "name", label: t("名稱", "Name"), required: true, bilingual: true, placeholder: t("例如 首件檢查表", "e.g. First-piece inspection sheet") },
          { key: "frequency", label: t("填寫頻率", "Frequency"), type: "select", required: true, options: FREQUENCIES() },
          { key: "effective_from", label: t("生效日", "Effective from"), type: "date", inVersionForm: true, hint: t("送審前必填", "Required before submitting") },
          { key: "change_reason", label: t("變更原因", "Reason for change"), inVersionForm: true },
          { key: "description", label: t("說明", "Description"), type: "textarea", bilingual: true },
        ]}
        createVersion={(base, v) =>
          supabase.rpc("create_form_version", { p_id: base.id, p_effective_from: v.effective_from, p_reason: v.change_reason })
        }
      />

      {forms.rows.length > 0 && (
        <>
          <h2 style={{ marginTop: 28 }}>{t("表格項目", "Form items")}</h2>
          <div className="toolbar">
            <label className="muted">
              {t("表格版本", "Form version")}{" "}
              <select value={formId} onChange={(e) => setFormId(e.target.value)}>
                {forms.rows.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.code} {nameOf(f)}・{versionLabel(f.version)}・{statusInfo(f.status).label}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {sel && <ItemsEditor form={sel} items={items.rows.filter((i) => i.form_id === sel.id)} reload={items.reload} />}
        </>
      )}
    </>
  );
}

function ItemsEditor({ form, items, reload }: { form: Row; items: Row[]; reload: () => Promise<void> }) {
  const tenant = useTenant();
  const { t, nameOf } = useI18n();
  const editable = form.status === "draft" && tenant.canEdit;
  const [f, setF] = useState<typeof EMPTY | null>(null);
  const [editId, setEditId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const { ask, askRow } = useInlineAsk();
  const sorted = [...items].sort((a, b) => a.sort_order - b.sort_order);

  function open(item?: Row) {
    setMsg("");
    setEditId(item?.id ?? null);
    setF(
      item
        ? {
            label: item.label ?? "",
            label_en: item.label_en ?? "",
            item_type: item.item_type,
            options: (item.options ?? []).join("、"),
            unit: item.unit ?? "",
            required: !!item.required,
            min_value: item.min_value ?? "",
            max_value: item.max_value ?? "",
            sort_order: String(item.sort_order),
          }
        : { ...EMPTY, sort_order: String(sorted.length + 1) }
    );
  }

  async function save() {
    if (!f) return;
    if (!f.label.trim()) return setMsg(t("請填寫項目名稱。", "Please enter the item name."));
    const options = f.options.split(/[、,，\n]/).map((x) => x.trim()).filter(Boolean);
    if (f.item_type === "select" && options.length === 0) return setMsg(t("選單要填至少一個選項（用頓號分隔）。", "A dropdown needs at least one option (separate with commas)."));
    const num = (v: string | number) => (v === "" || v === null ? null : Number(v));
    const payload = {
      label: f.label.trim(),
      label_en: f.label_en.trim() || null,
      item_type: f.item_type,
      options: f.item_type === "select" ? options : null,
      unit: f.item_type === "number" ? f.unit.trim() || null : null,
      required: f.required,
      min_value: f.item_type === "number" ? num(f.min_value) : null,
      max_value: f.item_type === "number" ? num(f.max_value) : null,
      sort_order: num(f.sort_order) ?? sorted.length + 1,
    };
    setBusy(true);
    setMsg("");
    const res = editId
      ? await supabase.from("form_items").update(payload).eq("id", editId).eq("tenant_id", tenant.id)
      : await supabase.from("form_items").insert({ ...payload, tenant_id: tenant.id, form_id: form.id });
    setBusy(false);
    if (res.error) return setMsg(dbErrorMessage(res.error));
    setF(null);
    setEditId(null);
    await reload();
  }

  async function remove(item: Row) {
    if (!(await ask(item.id, t(`確定刪除項目「${item.label}」？`, `Delete item "${item.label}"?`), { okLabel: t("刪除", "Delete"), danger: true }))) return;
    setBusy(true);
    const { error } = await supabase.from("form_items").delete().eq("id", item.id).eq("tenant_id", tenant.id);
    setBusy(false);
    if (error) setMsg(dbErrorMessage(error));
    else await reload();
  }

  const range = (i: Row) => (i.min_value !== null || i.max_value !== null ? `${i.min_value ?? "…"} ～ ${i.max_value ?? "…"}` : "—");
  return (
    <div>
      {!editable && (
        <p className="notice">
          {form.status !== "draft"
            ? t("這一版已經送審或生效，項目不能改。要調整請在上面「建立新版本」，再編輯新的草稿。", "This version is submitted or in effect, so items are locked. Create a new version above and edit the draft.")
            : t("你沒有編輯權限。", "You don't have permission to edit.")}
        </p>
      )}
      {msg && <p className="error">{msg}</p>}
      {editable && !f && (
        <button className="primary" onClick={() => open()}>
          {t("＋ 新增項目", "+ Add item")}
        </button>
      )}
      {f && (
        <div className="card form-grid">
          <label>
            {t("項目名稱", "Item name")}
            <input value={f.label} onChange={(e) => setF({ ...f, label: e.target.value })} />
          </label>
          <label>
            {t("項目名稱（英文）", "Item name (English)")}
            <input value={f.label_en} onChange={(e) => setF({ ...f, label_en: e.target.value })} />
          </label>
          <label>
            {t("型態", "Type")}
            <select value={f.item_type} onChange={(e) => setF({ ...f, item_type: e.target.value })}>
              {ITEM_TYPES().map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
          {f.item_type === "select" && (
            <label>
              {t("選項（用頓號分隔）", "Options (comma separated)")}
              <input value={f.options} onChange={(e) => setF({ ...f, options: e.target.value })} placeholder={t("合格、不合格", "Pass, Fail")} />
            </label>
          )}
          {f.item_type === "number" && (
            <>
              <label>
                {t("單位", "Unit")}
                <input value={f.unit} onChange={(e) => setF({ ...f, unit: e.target.value })} placeholder="mm、°C、%" />
              </label>
              <label>
                {t("最小值", "Min")}
                <input type="number" value={f.min_value} onChange={(e) => setF({ ...f, min_value: e.target.value })} />
              </label>
              <label>
                {t("最大值", "Max")}
                <input type="number" value={f.max_value} onChange={(e) => setF({ ...f, max_value: e.target.value })} />
              </label>
            </>
          )}
          <label>
            {t("順序", "Order")}
            <input type="number" value={f.sort_order} onChange={(e) => setF({ ...f, sort_order: e.target.value })} />
          </label>
          <label className="check">
            <input type="checkbox" checked={f.required} onChange={(e) => setF({ ...f, required: e.target.checked })} /> {t("必填", "Required")}
          </label>
          <div className="actions">
            <button className="primary" disabled={busy} onClick={save}>
              {t("儲存", "Save")}
            </button>
            <button onClick={() => setF(null)}>{t("取消", "Cancel")}</button>
          </div>
        </div>
      )}
      <table>
        <thead>
          <tr>
            <th>{t("順序", "Order")}</th>
            <th>{t("項目", "Item")}</th>
            <th>{t("型態", "Type")}</th>
            <th>{t("選項／範圍", "Options / range")}</th>
            <th>{t("必填", "Required")}</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {sorted.length === 0 && (
            <tr>
              <td colSpan={6} className="muted">
                {t("這一版還沒有項目。", "No items in this version yet.")}
              </td>
            </tr>
          )}
          {sorted.map((i) => (
            <Fragment key={i.id}>
            <tr>
              <td>{i.sort_order}</td>
              <td>{nameOf(i, "label")}</td>
              <td>{itemTypeLabel(i.item_type)}</td>
              <td>{i.item_type === "select" ? (i.options ?? []).join("、") : i.item_type === "number" ? `${range(i)}${i.unit ? " " + i.unit : ""}` : "—"}</td>
              <td>{i.required ? "●" : ""}</td>
              <td className="actions">
                {editable && (
                  <>
                    <button onClick={() => open(i)}>{t("編輯", "Edit")}</button>
                    <button className="danger" disabled={busy} onClick={() => remove(i)}>
                      {t("刪除", "Delete")}
                    </button>
                  </>
                )}
              </td>
            </tr>
            {askRow(i.id, 6)}
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );
}
