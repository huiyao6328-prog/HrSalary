"use client";

import CrudTable from "@/components/CrudTable";
import { useI18n } from "@/lib/i18n";
import { useTenant } from "@/lib/tenant";
import { useRows } from "@/lib/useRows";

export default function CapacityUnitsPage() {
  const tenant = useTenant();
  const { t } = useI18n();
  const { rows, error, reload } = useRows("capacity_units", tenant.id, [{ column: "sort_order" }, { column: "code" }]);

  return (
    <>
      <h1>{t("產能單位", "Capacity units")}</h1>
      <p className="muted">
        {t(
          "機械設備「產能」後面的單位下拉選單來自這裡。預設有 sheet/hr、pcs/min、m/min；要 pcs/hr 等其他單位，直接在這裡新增。已被機械使用的請用「停用」，不要刪除。",
          "The unit drop-down after Capacity on equipment comes from here. Defaults: sheet/hr, pcs/min, m/min. Add others such as pcs/hr here. Deactivate rather than delete units already in use."
        )}
      </p>
      {error && <p className="error">{error}</p>}
      <CrudTable
        table="capacity_units"
        rows={rows}
        reload={reload}
        addLabel={t("新增產能單位", "Add capacity unit")}
        defaults={{ sort_order: "10" }}
        fields={[
          { key: "code", label: t("單位", "Unit"), required: true, placeholder: "pcs/hr", hint: t("下拉選單顯示的文字", "Text shown in the drop-down") },
          { key: "name", label: t("說明", "Description"), bilingual: true, placeholder: t("例如 件／小時", "e.g. pieces per hour") },
          { key: "sort_order", label: t("排序", "Sort"), type: "number" },
        ]}
      />
    </>
  );
}
