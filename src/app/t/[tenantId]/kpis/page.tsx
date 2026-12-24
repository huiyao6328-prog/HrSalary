"use client";

import { useState } from "react";
import CrudTable from "@/components/CrudTable";
import VersionedTable from "@/components/VersionedTable";
import { isCurrent } from "@/lib/assign";
import { supabase } from "@/lib/supabase";
import { localName, tr, useI18n } from "@/lib/i18n";
import { statusInfo, versionLabel } from "@/lib/status";
import { useTenant } from "@/lib/tenant";
import { Row, codeName, toOptions, today, useRows } from "@/lib/useRows";

const kpiLabel = (k: Row) => `${k.code} ${localName(k)}${tr("（", " (")}${versionLabel(k.version)}・${statusInfo(k.status).label}${tr("）", ")")}`;

export default function KpisPage() {
  const tenant = useTenant();
  const { t, nameOf } = useI18n();
  const [tab, setTab] = useState<"defs" | "positions">("defs");
  const defs = useRows("kpi_definitions", tenant.id, [{ column: "code" }, { column: "version", ascending: false }]);
  const posKpis = useRows("position_kpis", tenant.id, [{ column: "effective_from", ascending: false }]);
  const positions = useRows("job_positions", tenant.id, [{ column: "code" }]);
  const loadError = defs.error || posKpis.error || positions.error;

  const FREQ = [
    { value: "monthly", label: t("每月", "Monthly") },
    { value: "quarterly", label: t("每季", "Quarterly") },
    { value: "semiannual", label: t("每半年", "Semi-annual") },
    { value: "annual", label: t("每年", "Annual") },
  ];
  const freqLabel = (v: string | null) => FREQ.find((f) => f.value === v)?.label ?? v ?? "—";
  const BETTER = [
    { value: "true", label: t("越高越好", "Higher is better") },
    { value: "false", label: t("越低越好", "Lower is better") },
  ];

  // 職位 KPI 選單：已封存或草稿版本仍列出（標示為不可選），避免編輯時清掉原本的選擇
  const kpiOptions = toOptions(defs.rows, kpiLabel, (k) => k.status !== "archived");
  const on = today();
  const weightSums = new Map<string, number>();
  for (const pk of posKpis.rows.filter((x) => isCurrent(x, on)))
    weightSums.set(pk.position_id, (weightSums.get(pk.position_id) ?? 0) + Number(pk.weight));
  const badSums = [...weightSums].filter(([, w]) => Math.abs(w - 100) > 0.001);

  return (
    <>
      <h1>KPI</h1>
      <p className="muted">
        {t(
          "KPI 定義會影響績效與薪資，所以採版本管理（草稿 → 送審 → 核准 → 啟用）。在「職位 KPI」設定每個職位使用哪些 KPI、權重與目標；同一職位同時有效的權重合計應為 100%。",
          "KPI definitions affect performance and pay, so they are versioned (Draft → Submit → Approve → Activate). Under Position KPIs, set which KPIs each position uses, with weights and targets; weights in effect at the same time should total 100% per position."
        )}
      </p>
      {loadError && <p className="error">{loadError}</p>}
      <div className="subtabs">
        <button className={tab === "defs" ? "active" : ""} onClick={() => setTab("defs")}>
          {t("KPI 定義", "KPI definitions")}
        </button>
        <button className={tab === "positions" ? "active" : ""} onClick={() => setTab("positions")}>
          {t("職位 KPI", "Position KPIs")}
        </button>
      </div>

      {tab === "defs" ? (
        <VersionedTable
          table="kpi_definitions"
          keyField="code"
          rows={defs.rows}
          reload={defs.reload}
          addLabel={t("新增 KPI", "Add KPI")}
          emptyText={t("目前沒有 KPI 定義。", "No KPI definitions yet.")}
          columns={[
            {
              label: t("名稱", "Name"),
              sort: (r) => nameOf(r),
              render: (r) => (
                <>
                  {nameOf(r)}
                  {r.formula_text && <div className="muted">{nameOf(r, "formula_text")}</div>}
                </>
              ),
            },
            { label: t("單位", "Unit"), render: (r) => r.unit ?? "—" },
            { label: t("頻率", "Frequency"), render: (r) => freqLabel(r.frequency) },
            { label: t("方向", "Direction"), render: (r) => (r.higher_is_better ? "↑" : "↓") },
          ]}
          fields={[
            { key: "code", label: t("代碼", "Code"), required: true, createOnly: true, placeholder: t("例如 OEE", "e.g. OEE") },
            { key: "name", label: t("名稱", "Name"), required: true, bilingual: true, inVersionForm: true, placeholder: t("例如 設備綜合效率", "e.g. Overall equipment effectiveness") },
            { key: "formula_text", label: t("計算方式", "Formula"), type: "textarea", inVersionForm: true, bilingual: true, placeholder: t("例如 稼動率 × 效能 × 良率", "e.g. Availability × Performance × Quality") },
            { key: "unit", label: t("單位", "Unit"), placeholder: t("例如 %、件、分鐘", "e.g. %, pcs, min") },
            { key: "frequency", label: t("頻率", "Frequency"), type: "select", options: FREQ },
            {
              key: "higher_is_better",
              label: t("方向", "Direction"),
              type: "select",
              required: true,
              options: BETTER,
              fromRow: (r) => (r.higher_is_better === false ? "false" : "true"),
              toDb: (v) => v !== "false",
            },
            { key: "data_source", label: t("資料來源", "Data source"), bilingual: true, placeholder: t("例如 MES 生產報表", "e.g. MES production report") },
            { key: "effective_from", label: t("生效日", "Effective from"), type: "date", hint: t("送審前必填", "Required before submitting") },
            { key: "change_reason", label: t("變更原因", "Reason for change") },
            { key: "description", label: t("說明", "Description"), type: "textarea", bilingual: true },
          ]}
          createVersion={async (base, v) => {
            const res = await supabase.rpc("create_kpi_definition_version", {
              p_id: base.id,
              p_name: v.name,
              p_formula_text: v.formula_text,
              p_effective_from: v.effective_from,
              p_reason: v.change_reason,
            });
            if (res.error || !("name_en" in v)) return res;
            return supabase.from("kpi_definitions").update({ name_en: v.name_en }).eq("id", res.data as string).eq("tenant_id", tenant.id);
          }}
        />
      ) : (
        <>
          {badSums.length > 0 && (
            <p className="notice">
              {t("以下職位今天有效的 KPI 權重合計不是 100%：", "Positions whose KPI weights in effect today do not total 100%: ")}
              {badSums
                .map(([pid, w]) => {
                  const p = positions.rows.find((x) => x.id === pid);
                  return `${p ? codeName(p) : "?"}${t(`（${w}%）`, ` (${w}%)`)}`;
                })
                .join(t("、", ", "))}
            </p>
          )}
          <CrudTable
            table="position_kpis"
            rows={posKpis.rows}
            reload={posKpis.reload}
            activeField={null}
            addLabel={t("新增職位 KPI", "Add position KPI")}
            defaults={{ effective_from: on }}
            allowDelete={() => t("確定刪除這項職位 KPI？若已用於考核，建議改填結束日。", "Delete this position KPI? If it has been used in reviews, set an end date instead.")}
            validate={(p) => {
              const w = p.weight as number | null | undefined;
              if (w !== undefined && (w === null || w <= 0 || w > 100)) return t("權重必須大於 0、最多 100。", "Weight must be above 0 and at most 100.");
              if (p.effective_to && p.effective_from && (p.effective_to as string) < (p.effective_from as string))
                return t("結束日不能早於生效日。", "End date cannot be before the start date.");
              return null;
            }}
            emptyText={t("尚未設定任何職位的 KPI。", "No position KPIs yet.")}
            fields={[
              { key: "position_id", label: t("職位", "Position"), type: "select", required: true, options: toOptions(positions.rows, codeName), createOnly: true },
              { key: "kpi_definition_id", label: "KPI", type: "select", required: true, options: kpiOptions, createOnly: true },
              { key: "weight", label: t("權重（%）", "Weight (%)"), type: "number", required: true },
              { key: "target_value", label: t("目標值", "Target"), type: "number" },
              { key: "target_note", label: t("目標說明", "Target note"), placeholder: t("例如 月平均", "e.g. Monthly average") },
              { key: "effective_from", label: t("生效日", "Effective from"), type: "date", required: true },
              { key: "effective_to", label: t("結束日", "Effective to"), type: "date", hint: t("空白表示持續有效", "Leave blank if open-ended") },
            ]}
          />
        </>
      )}
    </>
  );
}
