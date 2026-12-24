"use client";

import CrudTable from "@/components/CrudTable";
import { useI18n } from "@/lib/i18n";
import { useTenant } from "@/lib/tenant";
import { codeName, toOptions, useRows } from "@/lib/useRows";

export default function WorkCellsPage() {
  const tenant = useTenant();
  const { t, nameOf } = useI18n();
  const cells = useRows("work_cells", tenant.id, [{ column: "code" }]);
  const equipment = useRows("equipment", tenant.id, [{ column: "code" }]);
  const depts = useRows("departments", tenant.id, [{ column: "sort_order" }, { column: "code" }]);
  const loadError = [cells, equipment, depts].map((x) => x.error).find(Boolean);

  return (
    <>
      <h1>{t("作業單元", "Work cells")}</h1>
      <p className="muted">
        {t(
          "一組人輪流照顧不同類型的機械，做完一個再做下一個（例如數位課：噴墨機運轉時，利用空檔裁切、貼膜）。直接設定這個單元需要幾個人；在「機械設備」頁把機械歸入單元後，這些機械就不再單獨計算人力。",
          "A group of people who rotate across machines of different types (e.g. digital printing: while the inkjet runs, the operator cuts and laminates). Set how many people the cell needs; machines assigned to a cell are no longer staffed individually."
        )}
      </p>
      {loadError && <p className="error">{loadError}</p>}
      <CrudTable
        table="work_cells"
        rows={cells.rows}
        reload={cells.reload}
        addLabel={t("新增作業單元", "Add work cell")}
        defaults={{ people: "1" }}
        fields={[
          { key: "code", label: t("代碼", "Code"), required: true, placeholder: t("例如 DIGITAL-A", "e.g. DIGITAL-A") },
          { key: "name", label: t("名稱", "Name"), required: true, bilingual: true },
          { key: "department_id", label: t("部門／課", "Department"), type: "select", options: toOptions(depts.rows, codeName) },
          { key: "people", label: t("編制人數", "People"), type: "number", required: true },
          { key: "note", label: t("運作方式", "How it works"), type: "textarea", bilingual: true, hideInList: true },
        ]}
        expandRow={(c) => {
          const ms = equipment.rows.filter((e) => e.cell_id === c.id);
          return (
            <div>
              <b>{t("包含的機械", "Machines")}：</b>
              {ms.length === 0
                ? t("（尚未有機械歸入此單元）", "(none assigned yet)")
                : ms.map((e) => `${e.code} ${nameOf(e)}`).join(t("、", ", "))}
              {c.note && <p className="muted">{nameOf(c, "note")}</p>}
            </div>
          );
        }}
      />
    </>
  );
}
