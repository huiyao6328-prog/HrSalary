"use client";

import CrudTable from "@/components/CrudTable";
import { useI18n } from "@/lib/i18n";
import { useTenant } from "@/lib/tenant";
import { codeName, toOptions, useRows } from "@/lib/useRows";

export default function ProcessesPage() {
  const tenant = useTenant();
  const { t } = useI18n();
  const { rows, error, reload } = useRows("processes", tenant.id, [{ column: "sequence_no" }, { column: "code" }]);
  const depts = useRows("departments", tenant.id, [{ column: "sort_order" }, { column: "code" }]);

  return (
    <>
      <h1>{t("製程", "Processes")}</h1>
      <p className="muted">
        {t(
          "套用模板時，製程預設都歸 Production 部門，可以在這裡改。被職位或負責人引用的製程請用「停用」。",
          "Template processes are placed under Production by default; change them here. Processes used by positions or owners should be deactivated, not deleted."
        )}
      </p>
      {(error || depts.error) && <p className="error">{error || depts.error}</p>}
      <CrudTable
        table="processes"
        rows={rows}
        reload={reload}
        addLabel={t("新增製程", "Add process")}
        defaults={{ sequence_no: "0" }}
        fields={[
          { key: "code", label: t("代碼", "Code"), required: true, placeholder: t("例如 DIE_CUTTING", "e.g. DIE_CUTTING") },
          { key: "name", label: t("名稱", "Name"), required: true, bilingual: true },
          { key: "department_id", label: t("所屬部門", "Department"), type: "select", options: toOptions(depts.rows, codeName) },
          { key: "process_type", label: t("製程類型", "Process type"), placeholder: t("例如 印刷、後加工", "e.g. printing, finishing") },
          { key: "sequence_no", label: t("順序", "Sequence"), type: "number", hint: t("製程在流程中的先後", "Order in the production flow") },
        ]}
      />
    </>
  );
}
