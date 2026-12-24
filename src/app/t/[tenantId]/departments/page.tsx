"use client";

import CrudTable from "@/components/CrudTable";
import { useI18n } from "@/lib/i18n";
import { useTenant } from "@/lib/tenant";
import { codeName, toOptions, useRows } from "@/lib/useRows";

export default function DepartmentsPage() {
  const tenant = useTenant();
  const { t } = useI18n();
  const { rows, error, reload } = useRows("departments", tenant.id, [{ column: "sort_order" }, { column: "code" }]);

  return (
    <>
      <h1>{t("部門", "Departments")}</h1>
      <p className="muted">
        {t(
          "被製程或職位引用的部門無法刪除，不再使用時請「停用」。",
          "Departments used by processes or positions can't be deleted. Deactivate them instead."
        )}
      </p>
      {error && <p className="error">{error}</p>}
      <CrudTable
        table="departments"
        rows={rows}
        reload={reload}
        addLabel={t("新增部門", "Add department")}
        defaults={{ sort_order: "0" }}
        fields={[
          { key: "code", label: t("代碼", "Code"), required: true, placeholder: t("例如 PROD", "e.g. PROD") },
          { key: "name", label: t("名稱", "Name"), required: true, bilingual: true },
          { key: "parent_id", label: t("上級部門", "Parent department"), type: "select", options: toOptions(rows, codeName), excludeSelf: true },
          { key: "sort_order", label: t("排序", "Sort order"), type: "number", hint: t("數字越小越前面；填入已被使用的數字，原本的會自動加 1 往後排", "Smaller numbers come first. If the number is taken, existing ones shift back by 1") },
        ]}
      />
    </>
  );
}
