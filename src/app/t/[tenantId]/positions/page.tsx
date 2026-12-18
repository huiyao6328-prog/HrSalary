"use client";

import CrudTable from "@/components/CrudTable";
import { localName, tr, useI18n } from "@/lib/i18n";
import { statusInfo, versionLabel } from "@/lib/status";
import { useTenant } from "@/lib/tenant";
import { Row, codeName, toOptions, useRows } from "@/lib/useRows";

const gradeLabel = (g: Row) =>
  `${g.code} ${localName(g)}${tr("（", " (")}${versionLabel(g.version)}・${statusInfo(g.status).label}${tr("）", ")")}`;

export default function PositionsPage() {
  const tenant = useTenant();
  const { t, nameOf } = useI18n();
  // 讀檢視表：多了 current_grade_*（依今天日期解析出的生效職級版本）；寫入仍寫 job_positions
  const { rows, error, reload } = useRows("job_positions_with_grade", tenant.id, [{ column: "code" }]);
  const depts = useRows("departments", tenant.id, [{ column: "sort_order" }, { column: "code" }]);
  const procs = useRows("processes", tenant.id, [{ column: "sequence_no" }, { column: "code" }]);
  const titles = useRows("job_titles", tenant.id, [{ column: "code" }]);
  const grades = useRows("job_grades", tenant.id, [{ column: "level_order" }, { column: "code" }, { column: "version", ascending: false }]);

  const loadError = error || depts.error || procs.error || titles.error || grades.error;

  return (
    <>
      <h1>{t("職位", "Positions")}</h1>
      <p className="muted">
        {t(
          "職位 = 部門／製程 ＋ 職稱 ＋ 職級，是員工任職的對象。職級選任一版本即可，系統會自動對應到今天生效的版本（顯示「目前適用」）。被員工任職引用的職位請用「停用」。",
          "A position = department/process + job title + job grade, and is what employees are assigned to. Pick any version of a grade; the system resolves it to the version in effect today (shown as \"In effect\"). Positions with assignments should be deactivated, not deleted."
        )}
      </p>
      {loadError && <p className="error">{loadError}</p>}
      <CrudTable
        table="job_positions_with_grade"
        writeTable="job_positions"
        validate={(payload, editingId) => {
          // 沿著上級往上走，若回到自己就是循環匯報
          let cur = payload.reports_to_position_id as string | null;
          const seen = new Set<string>();
          while (editingId && cur && !seen.has(cur)) {
            if (cur === editingId)
              return t(
                "直屬上級設定會形成循環匯報（上級的上級最後又回到這個職位），請改選其他職位。",
                "This creates a reporting loop (the chain of managers leads back to this position). Choose another position."
              );
            seen.add(cur);
            cur = rows.find((r) => r.id === cur)?.reports_to_position_id ?? null;
          }
          return null;
        }}
        rows={rows}
        reload={reload}
        addLabel={t("新增職位", "Add position")}
        defaults={{ headcount: "1" }}
        fields={[
          { key: "code", label: t("代碼", "Code"), required: true, placeholder: t("例如 DIE_OP", "e.g. DIE_OP") },
          { key: "name", label: t("名稱", "Name"), required: true, bilingual: true, placeholder: t("例如 模切機操作員（白班）", "e.g. Die-cutting operator (day shift)") },
          { key: "department_id", label: t("部門", "Department"), type: "select", options: toOptions(depts.rows, codeName) },
          { key: "process_id", label: t("製程", "Process"), type: "select", options: toOptions(procs.rows, codeName) },
          { key: "job_title_id", label: t("職稱", "Job title"), type: "select", required: true, options: toOptions(titles.rows, codeName) },
          {
            key: "job_grade_id",
            label: t("職級", "Job grade"),
            type: "select",
            // 已封存的版本不出現在選單，除非目前已選（避免編輯時被清空）
            options: toOptions(grades.rows, gradeLabel, (g) => g.status !== "archived"),
            format: (r) => {
              const g = grades.rows.find((x) => x.id === r.job_grade_id);
              if (!g) return "—";
              // 職級改版後，資料庫會自動對應到今天生效的版本
              if (r.current_grade_id)
                return (
                  <>
                    {r.current_grade_code} {nameOf({ name: r.current_grade_name, name_en: r.current_grade_name_en })}{" "}
                    <span className="badge ok">
                      {versionLabel(r.current_grade_version)}・{t("目前適用", "In effect")}
                    </span>
                  </>
                );
              return (
                <>
                  {g.code} {nameOf(g)}{" "}
                  <span className="badge warn">
                    {versionLabel(g.version)}・{statusInfo(g.status).label}・{t("今天尚無適用版本", "none in effect today")}
                  </span>
                </>
              );
            },
          },
          { key: "headcount", label: t("編制人數", "Headcount"), type: "number" },
          {
            key: "reports_to_position_id",
            label: t("直屬上級職位", "Reports to"),
            type: "select",
            options: toOptions(rows, codeName),
            excludeSelf: true,
          },
        ]}
      />
    </>
  );
}
