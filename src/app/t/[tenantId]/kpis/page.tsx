"use client";

import { useState } from "react";
import CrudTable from "@/components/CrudTable";
import { supabase } from "@/lib/supabase";
import { useVersionWorkflow } from "@/components/VersionWorkflow";
import { useI18n } from "@/lib/i18n";
import { statusInfo, versionLabel } from "@/lib/status";
import { useTenant } from "@/lib/tenant";
import { Row, codeName, toOptions, useRows } from "@/lib/useRows";

type Form = {
  mode: "create" | "edit" | "version";
  id?: string;
  base?: Row;
  code: string;
  name: string;
  name_en: string;
  description: string;
  description_en: string;
  formula_text: string;
  unit: string;
  data_source: string;
  frequency: string;
  higher_is_better: boolean;
  effective_from: string;
  change_reason: string;
};

const FREQ = [
  ["daily", "每日", "Daily"],
  ["weekly", "每週", "Weekly"],
  ["monthly", "每月", "Monthly"],
  ["quarterly", "每季", "Quarterly"],
  ["yearly", "每年", "Yearly"],
];

export default function KpisPage() {
  const tenant = useTenant();
  const { t, nameOf, lang } = useI18n();
  const kpis = useRows("kpi_definitions", tenant.id, [{ column: "code" }, { column: "version", ascending: false }]);
  const links = useRows("position_kpis", tenant.id, [{ column: "position_id" }, { column: "effective_from", ascending: false }]);
  const positions = useRows("job_positions", tenant.id, [{ column: "code" }]);
  const [form, setForm] = useState<Form | null>(null);
  const [showArchived, setShowArchived] = useState(false);

  const wf = useVersionWorkflow({
    table: "kpi_definitions",
    keyCol: "code",
    rows: kpis.rows,
    reload: async () => {
      await kpis.reload();
      await links.reload();
    },
    label: (r) => `${r.code} ${nameOf(r)}`,
    onEdit: (r) => open("edit", r),
    onNewVersion: (r) => open("version", r),
  });

  function open(mode: Form["mode"], r?: Row) {
    wf.setMsg("");
    setForm({
      mode,
      id: mode === "edit" ? r?.id : undefined,
      base: r,
      code: r?.code ?? "",
      name: r?.name ?? "",
      name_en: r?.name_en ?? "",
      description: r?.description ?? "",
      description_en: r?.description_en ?? "",
      formula_text: r?.formula_text ?? "",
      unit: r?.unit ?? "",
      data_source: r?.data_source ?? "",
      frequency: r?.frequency ?? "monthly",
      higher_is_better: r?.higher_is_better ?? true,
      effective_from: mode === "version" ? "" : r?.effective_from ?? "",
      change_reason: mode === "version" ? "" : r?.change_reason ?? "",
    });
  }

  async function save() {
    if (!form) return;
    if (!form.code.trim() || !form.name.trim()) return wf.setMsg(t("請填寫代碼和名稱。", "Enter a code and a name."));
    if (form.mode === "version" && !form.change_reason.trim()) return wf.setMsg(t("建立新版本必須填寫變更原因。", "A new version needs a reason for change."));
    const n = (s: string) => s.trim() || null;
    const body = {
      name: form.name.trim(),
      name_en: n(form.name_en),
      description: n(form.description),
      description_en: n(form.description_en),
      formula_text: n(form.formula_text),
      unit: n(form.unit),
      data_source: n(form.data_source),
      frequency: form.frequency,
      higher_is_better: form.higher_is_better,
      effective_from: form.effective_from || null,
      change_reason: n(form.change_reason),
    };
    let ok: boolean;
    if (form.mode === "edit") {
      ok = await wf.run(() => supabase.from("kpi_definitions").update(body).eq("id", form.id!).eq("tenant_id", tenant.id).select("id"), true);
    } else if (form.mode === "version") {
      ok = await wf.run(async () => {
        const res = await supabase.rpc("create_kpi_definition_version", {
          p_id: form.base!.id,
          p_name: body.name,
          p_formula_text: body.formula_text,
          p_effective_from: body.effective_from,
          p_reason: body.change_reason,
        });
        // 版本函式只收名稱與公式；其他欄位在新草稿上補寫
        if (!res.error) {
          const { change_reason, effective_from, ...rest } = body;
          return supabase.from("kpi_definitions").update(rest).eq("id", res.data as string).eq("tenant_id", tenant.id);
        }
        return res;
      });
    } else {
      ok = await wf.run(() => supabase.from("kpi_definitions").insert({ ...body, tenant_id: tenant.id, code: form.code.trim(), version: 1, status: "draft" }));
    }
    if (ok) setForm(null);
  }

  const visible = kpis.rows.filter((r) => showArchived || r.status !== "archived");
  const archivedCount = kpis.rows.length - kpis.rows.filter((r) => r.status !== "archived").length;
  const freqLabel = (v: string) => {
    const f = FREQ.find((x) => x[0] === v);
    return f ? (lang === "en" ? f[2] : f[1]) : v ?? "—";
  };

  // 職位 KPI 只能掛在已核准或生效中的 KPI 版本
  const usable = kpis.rows.filter((k) => ["approved", "active"].includes(k.status));
  const kpiOptions = toOptions(kpis.rows, (k) => `${k.code} ${nameOf(k)}（${versionLabel(k.version)}）`, (k) => usable.includes(k));
  const posOptions = toOptions(positions.rows, codeName);

  const title =
    form?.mode === "create" ? t("新增 KPI", "Add KPI") : form?.mode === "edit" ? t("編輯草稿", "Edit draft") : t(`建立「${form?.code}」的新版本`, `New version of ${form?.code}`);

  return (
    <>
      <h1>KPI</h1>
      <p className="muted">
        {t(
          "KPI 定義影響績效與獎金，所以採版本管理：草稿 → 送審 → 核准 → 啟用。下方可以把已核准的 KPI 指派給職位，並設定權重。",
          "KPI definitions affect performance and bonuses, so they are versioned: Draft → Submit → Approve → Activate. Below, assign approved KPIs to positions with weights."
        )}
      </p>
      {(kpis.error || links.error || positions.error) && <p className="error">{kpis.error || links.error || positions.error}</p>}
      {wf.msg && <p className="error">{wf.msg}</p>}

      <h2>{t("KPI 定義", "KPI definitions")}</h2>
      <div className="toolbar">
        {tenant.canEdit && !form && (
          <button className="primary" onClick={() => open("create")}>＋ {t("新增 KPI", "Add KPI")}</button>
        )}
        {archivedCount > 0 && (
          <label className="muted">
            <input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} /> {t("顯示已封存", "Show archived")} ({archivedCount})
          </label>
        )}
      </div>

      {form && (
        <div className="card form">
          <h3>{title}</h3>
          <div className="grid">
            <label>
              <span>{t("代碼", "Code")}<em className="req">*</em></span>
              <input value={form.code} disabled={form.mode !== "create"} onChange={(e) => setForm({ ...form, code: e.target.value })} placeholder={t("例如 YIELD", "e.g. YIELD")} />
            </label>
            <label>
              <span>{t("名稱", "Name")}<em className="req">*</em></span>
              <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </label>
            <label>
              <span>{t("名稱（英文）", "Name (English)")}</span>
              <input value={form.name_en} onChange={(e) => setForm({ ...form, name_en: e.target.value })} />
            </label>
            <label>
              <span>{t("計算公式", "Formula")}</span>
              <textarea rows={2} value={form.formula_text} onChange={(e) => setForm({ ...form, formula_text: e.target.value })} placeholder={t("例如 良品數 ÷ 總產出數 × 100", "e.g. good units ÷ total units × 100")} />
            </label>
            <label>
              <span>{t("單位", "Unit")}</span>
              <input value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value })} placeholder="%" />
            </label>
            <label>
              <span>{t("資料來源", "Data source")}</span>
              <input value={form.data_source} onChange={(e) => setForm({ ...form, data_source: e.target.value })} />
            </label>
            <label>
              <span>{t("評估頻率", "Frequency")}</span>
              <select value={form.frequency} onChange={(e) => setForm({ ...form, frequency: e.target.value })}>
                {FREQ.map((f) => (
                  <option key={f[0]} value={f[0]}>{lang === "en" ? f[2] : f[1]}</option>
                ))}
              </select>
            </label>
            <label>
              <span>{t("數值越高越好", "Higher is better")}</span>
              <select value={String(form.higher_is_better)} onChange={(e) => setForm({ ...form, higher_is_better: e.target.value === "true" })}>
                <option value="true">{t("是", "Yes")}</option>
                <option value="false">{t("否（越低越好）", "No (lower is better)")}</option>
              </select>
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
            <label>
              <span>{t("說明", "Description")}</span>
              <textarea rows={2} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
            </label>
            <label>
              <span>{t("說明（英文）", "Description (English)")}</span>
              <textarea rows={2} value={form.description_en} onChange={(e) => setForm({ ...form, description_en: e.target.value })} />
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
            <th>{t("代碼", "Code")}</th>
            <th>{t("名稱／公式", "Name / formula")}</th>
            <th>{t("單位", "Unit")}</th>
            <th>{t("頻率", "Frequency")}</th>
            <th>{t("版本", "Version")}</th>
            <th>{t("狀態", "Status")}</th>
            <th>{t("生效日", "Effective from")}</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {visible.length === 0 && (
            <tr>
              <td colSpan={8} className="muted">{t("目前沒有 KPI 定義。", "No KPI definitions yet.")}</td>
            </tr>
          )}
          {visible.map((r) => {
            const s = statusInfo(r.status);
            return (
              <tr key={r.id} className={r.status === "archived" ? "inactive" : ""}>
                <td>{r.code}</td>
                <td>
                  {nameOf(r)}
                  {r.formula_text && <div className="muted">{r.formula_text}</div>}
                </td>
                <td>{r.unit ?? "—"}</td>
                <td>{freqLabel(r.frequency)}</td>
                <td>{versionLabel(r.version)}</td>
                <td><span className={`badge ${s.cls}`}>{s.label}</span></td>
                <td>{r.effective_from ?? <span className="muted">{t("未設定", "Not set")}</span>}</td>
                <td className="row-actions">{wf.actions(r)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>

      <h2>{t("職位 KPI（權重）", "Position KPIs (weights)")}</h2>
      <p className="muted">
        {t(
          "同一職位在同一時間的 KPI 權重加總應為 100，否則治理檢查會提示。只能選已核准或生效中的 KPI 版本。",
          "A position's KPI weights should add up to 100 at any time, or the governance check will flag it. Only approved or active KPI versions can be chosen."
        )}
      </p>
      <CrudTable
        table="position_kpis"
        rows={links.rows}
        reload={links.reload}
        activeField={null}
        addLabel={t("指派 KPI", "Assign KPI")}
        emptyText={t("還沒有指派任何 KPI。", "No KPIs assigned yet.")}
        fields={[
          { key: "position_id", label: t("職位", "Position"), type: "select", required: true, options: posOptions, createOnly: true },
          { key: "kpi_definition_id", label: "KPI", type: "select", required: true, options: kpiOptions, createOnly: true },
          { key: "weight", label: t("權重（%）", "Weight (%)"), type: "number", required: true },
          { key: "target_value", label: t("目標值", "Target"), type: "number" },
          { key: "target_note", label: t("目標說明", "Target note") },
          { key: "effective_from", label: t("生效日", "Effective from"), type: "date", required: true },
          { key: "effective_to", label: t("結束日", "Effective to"), type: "date" },
        ]}
        validate={(p) => {
          const w = p.weight as number | null;
          if (w !== null && (w < 0 || w > 100)) return t("權重必須在 0 到 100 之間。", "Weight must be between 0 and 100.");
          if (p.effective_to && p.effective_from && (p.effective_to as string) < (p.effective_from as string))
            return t("結束日不能早於生效日。", "End date can't be before the effective date.");
          return null;
        }}
      />
    </>
  );
}
