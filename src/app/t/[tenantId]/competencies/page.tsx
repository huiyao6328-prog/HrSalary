"use client";

import { useState } from "react";
import { GridTable, GridTh, useGrid } from "@/components/DataGrid";
import CrudTable, { optionLabel } from "@/components/CrudTable";
import { currentPrimary } from "@/lib/assign";
import { gapState } from "@/lib/competency";
import { useI18n } from "@/lib/i18n";
import { useTenant } from "@/lib/tenant";
import { Row, codeName, toOptions, today, useRows } from "@/lib/useRows";

type Tab = "items" | "positions" | "employees" | "gap";

export default function CompetenciesPage() {
  const tenant = useTenant();
  const { t } = useI18n();
  const [tab, setTab] = useState<Tab>("items");
  const comps = useRows("competencies", tenant.id, [{ column: "category" }, { column: "code" }]);
  const levels = useRows("competency_levels", tenant.id, [{ column: "level" }]);
  const posReq = useRows("position_competencies", tenant.id, [{ column: "created_at" }]);
  const empComp = useRows("employee_competencies", tenant.id, [{ column: "assessed_on", ascending: false }]);
  const positions = useRows("job_positions", tenant.id, [{ column: "code" }]);
  const employees = useRows("employees", tenant.id, [{ column: "employee_no" }]);
  const assignments = useRows("employee_assignments", tenant.id, [{ column: "effective_from", ascending: false }]);

  const loadError = [comps, levels, posReq, empComp, positions, employees, assignments].map((x) => x.error).find(Boolean);

  const CATEGORIES = [
    { value: "knowledge", label: t("知識", "Knowledge") },
    { value: "skill", label: t("技能", "Skill") },
    { value: "behavior", label: t("行為", "Behavior") },
  ];
  const compOptions = toOptions(comps.rows, codeName);
  const posOptions = toOptions(positions.rows, codeName);
  const empOptions = toOptions(
    employees.rows,
    (e) => `${e.employee_no} ${e.full_name}`,
    (e) => e.status === "active"
  );
  const maxLevel = (compId: string) => Math.max(0, ...levels.rows.filter((l) => l.competency_id === compId).map((l) => l.level));
  const levelCheck = (payload: Record<string, unknown>, key: string, editing: Row | undefined) => {
    const lv = payload[key] as number | null;
    if (lv === null || !Number.isInteger(lv) || lv < 1) return t("等級必須是 1 以上的整數。", "Level must be a whole number of 1 or more.");
    const max = maxLevel((payload.competency_id ?? editing?.competency_id) as string);
    if (max > 0 && lv > max)
      return t(`這項能力目前最高只定義到第 ${max} 級，請先在「能力項目」補上等級定義。`, `This competency only defines up to level ${max}. Add the level definition first.`);
    return null;
  };

  const TABS: { key: Tab; label: string }[] = [
    { key: "items", label: t("能力項目與等級", "Competencies & levels") },
    { key: "positions", label: t("職位需求", "Position requirements") },
    { key: "employees", label: t("員工評定", "Employee assessments") },
    { key: "gap", label: t("落差分析", "Gap analysis") },
  ];

  return (
    <>
      <h1>{t("能力", "Competencies")}</h1>
      <p className="muted">
        {t(
          "先定義能力項目與每一級的標準，再設定每個職位需要幾級，最後記錄員工評定結果。「落差分析」會比對員工目前職位的要求與最新有效評定。",
          "Define competencies and what each level means, set the level each position requires, then record employee assessments. Gap analysis compares each employee's current position requirements with their latest valid assessment."
        )}
      </p>
      {loadError && <p className="error">{loadError}</p>}
      <div className="subtabs">
        {TABS.map((x) => (
          <button key={x.key} className={tab === x.key ? "active" : ""} onClick={() => setTab(x.key)}>
            {x.label}
          </button>
        ))}
      </div>

      {tab === "items" && (
        <CrudTable
          table="competencies"
          rows={comps.rows}
          reload={comps.reload}
          addLabel={t("新增能力項目", "Add competency")}
          defaults={{ category: "skill" }}
          fields={[
            { key: "code", label: t("代碼", "Code"), required: true, placeholder: t("例如 DIE_SETUP", "e.g. DIE_SETUP") },
            { key: "name", label: t("名稱", "Name"), required: true, bilingual: true, placeholder: t("例如 模切換模調機", "e.g. Die-cutter changeover") },
            { key: "category", label: t("類別", "Category"), type: "select", required: true, options: CATEGORIES },
            { key: "description", label: t("說明", "Description"), type: "textarea", bilingual: true, hideInList: true },
            {
              key: "level_count",
              label: t("已定義等級", "Levels defined"),
              hideInForm: true,
              format: (r) => {
                const n = levels.rows.filter((l) => l.competency_id === r.id).length;
                return n ? t(`${n} 級`, `${n}`) : <span className="badge warn">{t("尚未定義", "None yet")}</span>;
              },
            },
          ]}
          expandRow={(r) => (
            <div className="nested">
              <h4>{t("等級定義", "Level definitions")}</h4>
              <CrudTable
                table="competency_levels"
                rows={levels.rows.filter((l) => l.competency_id === r.id)}
                reload={levels.reload}
                activeField={null}
                fixed={{ competency_id: r.id }}
                addLabel={t("新增等級", "Add level")}
                defaults={{ level: String(maxLevel(r.id) + 1) }}
                allowDelete={(l) => t(`確定刪除第 ${l.level} 級的定義？`, `Delete the definition of level ${l.level}?`)}
                validate={(p) =>
                  p.level !== undefined && (!Number.isInteger(p.level) || (p.level as number) < 1)
                    ? t("等級必須是 1 以上的整數。", "Level must be a whole number of 1 or more.")
                    : null
                }
                emptyText={t("尚未定義等級。建議從 1 級（入門）開始。", "No levels yet. Start with level 1 (entry).")}
                fields={[
                  { key: "level", label: t("等級", "Level"), type: "number", required: true },
                  { key: "name", label: t("名稱", "Name"), bilingual: true, placeholder: t("例如 可獨立作業", "e.g. Works independently") },
                  { key: "description", label: t("標準說明", "Standard"), type: "textarea", bilingual: true },
                  { key: "assessment_method", label: t("評定方式", "Assessment method"), bilingual: true, placeholder: t("例如 實作考核", "e.g. Practical test") },
                ]}
              />
            </div>
          )}
        />
      )}

      {tab === "positions" && (
        <CrudTable
          table="position_competencies"
          rows={posReq.rows}
          reload={posReq.reload}
          activeField={null}
          addLabel={t("新增職位需求", "Add requirement")}
          searchText={(r) => optionLabel(posOptions, r.position_id)}
          searchPlaceholder={t("搜尋職位", "Search position")}
          allowDelete={() => t("確定刪除這項職位需求？", "Delete this requirement?")}
          validate={(p, id) => levelCheck(p, "required_level", posReq.rows.find((r) => r.id === id))}
          emptyText={t("尚未設定任何職位的能力需求。", "No position requirements yet.")}
          fields={[
            { key: "position_id", label: t("職位", "Position"), type: "select", required: true, options: posOptions, createOnly: true },
            { key: "competency_id", label: t("能力", "Competency"), type: "select", required: true, options: compOptions, createOnly: true },
            { key: "required_level", label: t("需求等級", "Required level"), type: "number", required: true },
          ]}
        />
      )}

      {tab === "employees" && (
        <CrudTable
          table="employee_competencies"
          rows={empComp.rows}
          reload={empComp.reload}
          activeField={null}
          addLabel={t("新增評定", "Add assessment")}
          searchText={(r) => optionLabel(empOptions, r.employee_id)}
          searchPlaceholder={t("搜尋員工", "Search employee")}
          defaults={{ assessed_on: today() }}
          allowDelete={() => t("確定刪除這筆評定紀錄？", "Delete this assessment?")}
          validate={(p, id) => {
            if (p.valid_until && p.assessed_on && (p.valid_until as string) < (p.assessed_on as string))
              return t("有效期限不能早於評定日。", "Valid until cannot be before the assessment date.");
            return levelCheck(p, "level", empComp.rows.find((r) => r.id === id));
          }}
          emptyText={t("尚無評定紀錄。", "No assessments yet.")}
          fields={[
            { key: "employee_id", label: t("員工", "Employee"), type: "select", required: true, options: empOptions, createOnly: true },
            { key: "competency_id", label: t("能力", "Competency"), type: "select", required: true, options: compOptions, createOnly: true },
            { key: "level", label: t("評定等級", "Level"), type: "number", required: true },
            { key: "assessed_on", label: t("評定日", "Assessed on"), type: "date", required: true },
            { key: "valid_until", label: t("有效期限", "Valid until"), type: "date", hint: t("空白表示長期有效", "Leave blank if it does not expire") },
            { key: "evidence", label: t("佐證", "Evidence"), type: "textarea", placeholder: t("例如 實作考核紀錄編號", "e.g. Test record no.") },
          ]}
        />
      )}

      {tab === "gap" && (
        <GapTable
          employees={employees.rows.filter((e) => e.status === "active")}
          assignments={assignments.rows}
          positions={positions.rows}
          comps={comps.rows}
          posReq={posReq.rows}
          empComp={empComp.rows}
        />
      )}
    </>
  );
}

function GapTable({
  employees,
  assignments,
  positions,
  comps,
  posReq,
  empComp,
}: {
  employees: Row[];
  assignments: Row[];
  positions: Row[];
  comps: Row[];
  posReq: Row[];
  empComp: Row[];
}) {
  const { t } = useI18n();
  const [onlyGaps, setOnlyGaps] = useState(false);
  const [on, setOn] = useState(today());
  const name = (rows: Row[], id: string) => {
    const r = rows.find((x) => x.id === id);
    return r ? codeName(r) : "—";
  };

  const lines = employees.flatMap((e) => {
    const a = currentPrimary(assignments, e.id, on);
    if (!a) return [];
    return posReq
      .filter((q) => q.position_id === a.position_id)
      .map((q) => {
        const { state, latest } = gapState(empComp, e.id, q.competency_id, q.required_level, on);
        return { e, a, q, latest, state };
      });
  });
  const grid = useGrid();
  const stateOrder: Record<string, number> = { short: 0, none: 1, expired: 2, ok: 3 };
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const matches = (l: (typeof lines)[number]) =>
    !q ||
    `${l.e.employee_no} ${l.e.full_name} ${name(positions, l.a.position_id)} ${name(comps, l.q.competency_id)}`.toLowerCase().includes(q);
  const shown = grid.sortRows((onlyGaps ? lines.filter((l) => l.state !== "ok") : lines).filter(matches), {
    emp: (l) => `${l.e.employee_no} ${l.e.full_name}`,
    pos: (l) => name(positions, l.a.position_id),
    comp: (l) => name(comps, l.q.competency_id),
    req: (l) => l.q.required_level,
    cur: (l) => l.latest?.level,
    state: (l) => stateOrder[l.state] ?? 9,
  });
  const badge = (s: string) =>
    s === "ok" ? (
      <span className="badge ok">{t("達標", "Meets")}</span>
    ) : s === "short" ? (
      <span className="badge bad">{t("不足", "Below")}</span>
    ) : s === "expired" ? (
      <span className="badge warn">{t("評定已過期", "Expired")}</span>
    ) : (
      <span className="badge warn">{t("未評定", "Not assessed")}</span>
    );

  return (
    <div>
      <div className="toolbar">
        <label className="muted">
          <input type="checkbox" checked={onlyGaps} onChange={(e) => setOnlyGaps(e.target.checked)} /> {t("只看有落差的", "Show gaps only")} (
          {lines.filter((l) => l.state !== "ok").length})
        </label>
        <label className="muted">
          {t("基準日", "As of")} <input type="date" value={on} onChange={(e) => e.target.value && setOn(e.target.value)} />
        </label>
        <input
          type="search"
          className="search-box"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t("搜尋員工、職位、能力", "Search employee, position, competency")}
        />
      </div>
      <GridTable grid={grid}>
        <thead>
          <tr>
            <GridTh grid={grid} id="emp">{t("員工", "Employee")}</GridTh>
            <GridTh grid={grid} id="pos">{t("目前主要職位", "Current position")}</GridTh>
            <GridTh grid={grid} id="comp">{t("能力", "Competency")}</GridTh>
            <GridTh grid={grid} id="req">{t("需求", "Required")}</GridTh>
            <GridTh grid={grid} id="cur">{t("目前", "Current")}</GridTh>
            <GridTh grid={grid} id="state">{t("結果", "Result")}</GridTh>
          </tr>
        </thead>
        <tbody>
          {shown.length === 0 && (
            <tr>
              <td colSpan={6} className="muted">
                {lines.length === 0
                  ? t("目前沒有可比對的資料：需要員工有生效中的主要任職，且該職位已設定能力需求。", "Nothing to compare: employees need a current primary assignment to a position that has requirements.")
                  : t("沒有落差。", "No gaps.")}
              </td>
            </tr>
          )}
          {shown.map(({ e, a, q, latest, state }) => (
            <tr key={`${e.id}-${q.id}`}>
              <td>
                {e.employee_no} {e.full_name}
              </td>
              <td>{name(positions, a.position_id)}</td>
              <td>{name(comps, q.competency_id)}</td>
              <td>{q.required_level}</td>
              <td>{latest ? t(`${latest.level}（${latest.assessed_on}）`, `${latest.level} (${latest.assessed_on})`) : "—"}</td>
              <td>{badge(state)}</td>
            </tr>
          ))}
        </tbody>
      </GridTable>
    </div>
  );
}
