"use client";

import CrudTable from "@/components/CrudTable";
import { useTenant } from "@/lib/tenant";
import { codeName, toOptions, useRows } from "@/lib/useRows";

export default function DepartmentsPage() {
  const tenant = useTenant();
  const { rows, error, reload } = useRows("departments", tenant.id, [{ column: "sort_order" }, { column: "code" }]);
  const parents = toOptions(rows, codeName);

  return (
    <>
      <h1>部門</h1>
      <p className="muted">被製程或職位引用的部門無法刪除，不再使用時請「停用」。</p>
      {error && <p className="error">{error}</p>}
      <CrudTable
        table="departments"
        rows={rows}
        reload={reload}
        addLabel="新增部門"
        defaults={{ sort_order: "0" }}
        fields={[
          { key: "code", label: "代碼", required: true, placeholder: "例如 PROD" },
          { key: "name", label: "名稱", required: true },
          { key: "parent_id", label: "上級部門", type: "select", options: parents, excludeSelf: true },
          { key: "sort_order", label: "排序", type: "number", hint: "數字越小越前面" },
        ]}
      />
    </>
  );
}
