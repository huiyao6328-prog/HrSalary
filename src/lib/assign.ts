import { Row, today } from "@/lib/useRows";

/** 任職（或其他有起訖日的紀錄）在某日是否有效 */
export const isCurrent = (a: Row, on = today()) => a.effective_from <= on && (!a.effective_to || a.effective_to >= on);

/** 員工在某日的主要任職 */
export function currentPrimary(assignments: Row[], employeeId: string, on = today()): Row | undefined {
  return assignments.find((a) => a.employee_id === employeeId && a.is_primary && isCurrent(a, on));
}
