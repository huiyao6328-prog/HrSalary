"use client";

import CrudTable from "@/components/CrudTable";
import { useTenant } from "@/lib/tenant";
import { Row, codeName, toOptions, useRows } from "@/lib/useRows";

/** 職級選單：列出未封存的各版本（已封存的版本只在目前已選時顯示） */
function gradeOptions(grades: Row[]) {
  return toOptions(
    grades.filter((g) => g.status !== "archived"),
    (g) => `${g.code} ${g.name}（第 ${g.version} 版・${STATUS[g.status] ?? g.status}）`,
    (g) => g.status !== "archived"
  );
}

const STATUS: Record<string, string> = { draft: "草稿", pending: "待核准", approved: "已核准", active: "生效中", archived: "已封存" };

export default function PositionsPage() {
  const tenant = useTenant();
  const { rows, error, reload } = useRows("job_positions", tenant.id, [{ column: "code" }]);
  const depts = useRows("departments", tenant.id, [{ column: "sort_order" }, { column: "code" }]);
  const procs = useRows("processes", tenant.id, [{ column: "sequence_no" }, { column: "code" }]);
  const titles = useRows("job_titles", tenant.id, [{ column: "code" }]);
  const grades = useRows("job_grades", tenant.id, [{ column: "level_order" }, { column: "code" }, { column: "version", ascending: false }]);

  const positionOptions = toOptions(rows, codeName);
  const loadError = error || depts.error || procs.error || titles.error || grades.error;

  return (
    <>
      <h1>職位</h1>
      <p className="muted">
        職位 = 部門／製程 ＋ 職稱 ＋ 職級，是員工任職的對象。職級建議選「生效中」的版本；職級改版後，職位不會自動換到新版本，請記得更新。
        被員工任職引用的職位請用「停用」。
      </p>
      {loadError && <p className="error">{loadError}</p>}
      <CrudTable
        table="job_positions"
        validate={(payload, editingId) => {
          // 沿著上級往上走，若回到自己就是循環匯報
          let cur = payload.reports_to_position_id as string | null;
          const seen = new Set<string>();
          while (editingId && cur && !seen.has(cur)) {
            if (cur === editingId) return "直屬上級設定會形成循環匯報（上級的上級最後又回到這個職位），請改選其他職位。";
            seen.add(cur);
            cur = rows.find((r) => r.id === cur)?.reports_to_position_id ?? null;
          }
          return null;
        }}
        rows={rows}
        reload={reload}
        addLabel="新增職位"
        defaults={{ headcount: "1" }}
        fields={[
          { key: "code", label: "代碼", required: true, placeholder: "例如 DIE_OP" },
          { key: "name", label: "名稱", required: true, placeholder: "例如 模切機操作員（白班）" },
          { key: "department_id", label: "部門", type: "select", options: toOptions(depts.rows, codeName) },
          { key: "process_id", label: "製程", type: "select", options: toOptions(procs.rows, codeName) },
          { key: "job_title_id", label: "職稱", type: "select", required: true, options: toOptions(titles.rows, codeName) },
          {
            key: "job_grade_id",
            label: "職級",
            type: "select",
            options: gradeOptions(grades.rows),
            format: (r) => {
              const g = grades.rows.find((x) => x.id === r.job_grade_id);
              if (!g) return "—";
              const warn = g.status !== "active";
              return (
                <>
                  {g.code} {g.name} <span className={`badge ${warn ? "warn" : "ok"}`}>第 {g.version} 版・{STATUS[g.status]}</span>
                </>
              );
            },
          },
          { key: "headcount", label: "編制人數", type: "number" },
          { key: "reports_to_position_id", label: "直屬上級職位", type: "select", options: positionOptions, excludeSelf: true },
        ]}
      />
    </>
  );
}
