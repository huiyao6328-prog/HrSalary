import { Row, today } from "@/lib/useRows";

/** 任職（或其他有起訖日的紀錄）在某日是否有效 */
export const isCurrent = (a: Row, on = today()) => a.effective_from <= on && (!a.effective_to || a.effective_to >= on);

/** 員工在某日的主要任職 */
export function currentPrimary(assignments: Row[], employeeId: string, on = today()): Row | undefined {
  return assignments.find((a) => a.employee_id === employeeId && a.is_primary && isCurrent(a, on));
}

/** 某日各職位的在職者（主要與兼任），key 為 position_id */
export function holdersByPosition(assignments: Row[], employees: Row[], on = today()): Map<string, { employee: Row; primary: boolean }[]> {
  const map = new Map<string, { employee: Row; primary: boolean }[]>();
  for (const a of assignments) {
    if (!isCurrent(a, on)) continue;
    const employee = employees.find((e) => e.id === a.employee_id);
    if (!employee || employee.status !== "active") continue;
    const list = map.get(a.position_id) ?? [];
    list.push({ employee, primary: !!a.is_primary });
    map.set(a.position_id, list);
  }
  return map;
}
