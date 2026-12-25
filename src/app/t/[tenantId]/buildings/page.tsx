"use client";

import CrudTable from "@/components/CrudTable";
import { useI18n } from "@/lib/i18n";
import { useTenant } from "@/lib/tenant";
import { localName } from "@/lib/i18n";
import { toOptions, useRows } from "@/lib/useRows";

export default function BuildingsPage() {
  const tenant = useTenant();
  const { t } = useI18n();
  const buildings = useRows("buildings", tenant.id, [{ column: "sort_order" }, { column: "code" }]);
  const floors = useRows("building_floors", tenant.id, [{ column: "sort_order" }, { column: "code" }]);
  const bName = (id: string) => {
    const b = buildings.rows.find((x) => x.id === id);
    return b ? localName(b) : "";
  };

  return (
    <>
      <h1>{t("廠房與樓層", "Buildings & floors")}</h1>
      <p className="muted">
        {t(
          "機械設備的「廠房」「樓層」下拉選單來自這裡。先建廠房，再為每個廠房建樓層。已被機械使用的請用「停用」，不要刪除。",
          "The Building and Floor drop-downs on equipment come from here. Add a building first, then its floors. Deactivate rather than delete anything already used by equipment."
        )}
      </p>
      {(buildings.error || floors.error) && <p className="error">{buildings.error || floors.error}</p>}
      <h2>{t("廠房", "Buildings")}</h2>
      <CrudTable
        table="buildings"
        rows={buildings.rows}
        reload={buildings.reload}
        addLabel={t("新增廠房", "Add building")}
        defaults={{ sort_order: "0" }}
        fields={[
          { key: "code", label: t("代碼", "Code"), required: true, placeholder: "A" },
          { key: "name", label: t("名稱", "Name"), required: true, bilingual: true, placeholder: t("例如 一廠", "e.g. Plant 1") },
          { key: "sort_order", label: t("排序", "Sort"), type: "number" },
        ]}
      />
      <h2 style={{ marginTop: 28 }}>{t("樓層", "Floors")}</h2>
      <CrudTable
        table="building_floors"
        rows={floors.rows}
        reload={floors.reload}
        addLabel={t("新增樓層", "Add floor")}
        defaults={{ sort_order: "0" }}
        fields={[
          { key: "building_id", label: t("廠房", "Building"), type: "select", required: true, createOnly: true, options: toOptions(buildings.rows, localName, (b) => b.is_active) },
          { key: "code", label: t("代碼", "Code"), required: true, placeholder: "1F" },
          { key: "name", label: t("名稱", "Name"), required: true, bilingual: true, placeholder: "1F" },
          { key: "sort_order", label: t("排序", "Sort"), type: "number", hint: t("數字小的排前面", "Smaller numbers first") },
        ]}
        searchText={(r) => `${bName(r.building_id)} ${r.code} ${r.name}`}
      />
    </>
  );
}
