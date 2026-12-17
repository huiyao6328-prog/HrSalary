"use client";

import CrudTable from "@/components/CrudTable";
import { useTenant } from "@/lib/tenant";
import { codeName, toOptions, useRows } from "@/lib/useRows";

export default function ProcessesPage() {
  const tenant = useTenant();
  const { rows, error, reload } = useRows("processes", tenant.id, [{ column: "sequence_no" }, { column: "code" }]);
  const depts = useRows("departments", tenant.id, [{ column: "sort_order" }, { column: "code" }]);

  return (
    <>
      <h1>製程</h1>
      <p className="muted">套用模板時，製程預設都歸 Production 部門，可以在這裡改。被職位或負責人引用的製程請用「停用」。</p>
      {(error || depts.error) && <p className="error">{error || depts.error}</p>}
      <CrudTable
        table="processes"
        rows={rows}
        reload={reload}
        addLabel="新增製程"
        defaults={{ sequence_no: "0" }}
        fields={[
          { key: "code", label: "代碼", required: true, placeholder: "例如 DIE_CUTTING" },
          { key: "name", label: "名稱", required: true },
          { key: "department_id", label: "所屬部門", type: "select", options: toOptions(depts.rows, codeName) },
          { key: "process_type", label: "製程類型", placeholder: "例如 印刷、後加工" },
          { key: "sequence_no", label: "順序", type: "number", hint: "製程在流程中的先後" },
        ]}
      />
    </>
  );
}
