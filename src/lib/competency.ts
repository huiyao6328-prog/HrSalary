import { Row } from "@/lib/useRows";

export type GapState = "ok" | "short" | "expired" | "none";

/**
 * 某員工某能力在基準日的最新有效評定（與資料庫 COMPETENCY_GAP 規則相同邏輯）。
 * empComp 需依 assessed_on 由新到舊排序。
 */
export function latestAssessment(empComp: Row[], employeeId: string, competencyId: string, on: string): Row | undefined {
  return empComp.find(
    (c) => c.employee_id === employeeId && c.competency_id === competencyId && c.assessed_on <= on && (!c.valid_until || c.valid_until >= on)
  );
}

export function gapState(empComp: Row[], employeeId: string, competencyId: string, required: number, on: string): { state: GapState; latest?: Row } {
  const latest = latestAssessment(empComp, employeeId, competencyId, on);
  if (latest) return { state: latest.level >= required ? "ok" : "short", latest };
  const expired = empComp.some((c) => c.employee_id === employeeId && c.competency_id === competencyId && c.assessed_on <= on);
  return { state: expired ? "expired" : "none" };
}

/** 職級在某日生效的版本（同代碼、已啟用或已封存、日期落在區間內），與 resolve_job_grade 同邏輯 */
export function resolveGrade(grades: Row[], gradeId: string | null, on: string): Row | undefined {
  const g = grades.find((x) => x.id === gradeId);
  if (!g) return undefined;
  return grades.find(
    (x) =>
      x.code === g.code &&
      (x.status === "active" || x.status === "archived") &&
      x.effective_from &&
      x.effective_from <= on &&
      (!x.effective_to || x.effective_to >= on)
  );
}
