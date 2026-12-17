"use client";

import CrudTable from "@/components/CrudTable";
import { useTenant } from "@/lib/tenant";
import { useRows } from "@/lib/useRows";

export default function JobTitlesPage() {
  const tenant = useTenant();
  const { rows, error, reload } = useRows("job_titles", tenant.id, [{ column: "job_family" }, { column: "code" }]);

  return (
    <>
      <h1>職稱</h1>
      <p className="muted">職稱是「做什麼工作」，職級是「在哪個等級」。被職位引用的職稱請用「停用」。</p>
      {error && <p className="error">{error}</p>}
      <CrudTable
        table="job_titles"
        rows={rows}
        reload={reload}
        addLabel="新增職稱"
        fields={[
          { key: "code", label: "代碼", required: true, placeholder: "例如 OP_DIE" },
          { key: "name", label: "名稱", required: true, placeholder: "例如 模切機操作員" },
          { key: "job_family", label: "職系", placeholder: "例如 生產、品保、管理" },
          { key: "aliases", label: "別名", type: "tags", placeholder: "用頓號或逗號分隔", hint: "其他常見叫法，例如 啤機手、模切師傅" },
        ]}
      />
    </>
  );
}
