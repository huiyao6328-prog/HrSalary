"use client";

import CrudTable from "@/components/CrudTable";
import { useI18n } from "@/lib/i18n";
import { useTenant } from "@/lib/tenant";
import { codeName, today, toOptions, useRows } from "@/lib/useRows";

export default function CompetenciesPage() {
  const tenant = useTenant();
  const { t, nameOf } = useI18n();
  const comps = useRows("competencies", tenant.id, [{ column: "code" }]);
  const levels = useRows("competency_levels", tenant.id, [{ column: "competency_id" }, { column: "level" }]);
  const reqs = useRows("position_competencies", tenant.id, [{ column: "position_id" }]);
  const skills = useRows("employee_competencies", tenant.id, [{ column: "assessed_on", ascending: false }]);
  const positions = useRows("job_positions", tenant.id, [{ column: "code" }]);
  const emps = useRows("employees", tenant.id, [{ column: "employee_no" }]);

  const compOptions = toOptions(comps.rows, codeName);
  const posOptions = toOptions(positions.rows, codeName);
  const empOptions = toOptions(emps.rows, (e) => `${e.employee_no} ${e.full_name}`, (e) => e.status !== "inactive" && e.is_active !== false);
  const error = [comps, levels, reqs, skills, positions, emps].map((x) => x.error).find(Boolean);
  const category = [
    { value: "knowledge", label: t("知識", "Knowledge") },
    { value: "skill", label: t("技能", "Skill") },
    { value: "behavior", label: t("行為", "Behavior") },
  ];
  const levelOf = (comp: string, level: unknown) => levels.rows.find((l) => l.competency_id === comp && l.level === level);
  const levelText = (compId: string, level: number) => {
    const l = levelOf(compId, level);
    return l?.name ? `L${level} ${nameOf(l)}` : `L${level}`;
  };

  return (
    <>
      <h1>{t("能力", "Competencies")}</h1>
      <p className="muted">
        {t(
          "先定義能力與各等級的標準，再設定每個職位需要到哪一級，最後記錄員工目前的能力評估。治理檢查會比對「職位需求」和「員工評估」，找出能力缺口。",
          "Define competencies and their levels, set the level each position requires, then record each employee's assessment. The governance check compares requirements with assessments to find gaps."
        )}
      </p>
      {error && <p className="error">{error}</p>}

      <h2>{t("1. 能力清單", "1. Competencies")}</h2>
      <CrudTable
        table="competencies"
        rows={comps.rows}
        reload={comps.reload}
        addLabel={t("新增能力", "Add competency")}
        fields={[
          { key: "code", label: t("代碼", "Code"), required: true, createOnly: true, placeholder: t("例如 DIE_CUT_SETUP", "e.g. DIE_CUT_SETUP") },
          { key: "name", label: t("名稱", "Name"), required: true, bilingual: true },
          { key: "category", label: t("類別", "Category"), type: "select", options: category },
          { key: "description", label: t("說明", "Description"), type: "textarea", bilingual: true, hideInList: true },
        ]}
      />

      <h2>{t("2. 能力等級標準", "2. Competency levels")}</h2>
      <CrudTable
        table="competency_levels"
        rows={levels.rows}
        reload={levels.reload}
        activeField={null}
        addLabel={t("新增等級", "Add level")}
        emptyText={t("還沒有定義任何等級。", "No levels defined yet.")}
        fields={[
          { key: "competency_id", label: t("能力", "Competency"), type: "select", required: true, options: compOptions, createOnly: true },
          { key: "level", label: t("等級（1 起）", "Level (from 1)"), type: "number", required: true, createOnly: true },
          { key: "name", label: t("等級名稱", "Level name"), bilingual: true },
          { key: "assessment_method", label: t("評估方式", "Assessment method"), placeholder: t("例如 現場實作考核", "e.g. practical test") },
          { key: "description", label: t("等級說明", "Description"), type: "textarea", bilingual: true, hideInList: true },
        ]}
        validate={(p, id) => {
          const lv = p.level as number | null;
          if (!id && (!Number.isInteger(lv) || (lv as number) < 1)) return t("等級必須是 1 以上的整數。", "Level must be a whole number, 1 or higher.");
          return null;
        }}
      />

      <h2>{t("3. 職位需要的能力", "3. Required by position")}</h2>
      <CrudTable
        table="position_competencies"
        rows={reqs.rows}
        reload={reqs.reload}
        activeField={null}
        addLabel={t("新增職位需求", "Add requirement")}
        emptyText={t("還沒有設定任何職位的能力需求。", "No position requirements yet.")}
        fields={[
          { key: "position_id", label: t("職位", "Position"), type: "select", required: true, options: posOptions, createOnly: true },
          { key: "competency_id", label: t("能力", "Competency"), type: "select", required: true, options: compOptions, createOnly: true },
          {
            key: "required_level",
            label: t("需要等級", "Required level"),
            type: "number",
            required: true,
            format: (r) => levelText(r.competency_id, r.required_level),
          },
        ]}
        validate={(p) => {
          const lv = p.required_level as number | null;
          return !Number.isInteger(lv) || (lv as number) < 1 ? t("等級必須是 1 以上的整數。", "Level must be a whole number, 1 or higher.") : null;
        }}
      />

      <h2>{t("4. 員工能力評估", "4. Employee assessments")}</h2>
      <CrudTable
        table="employee_competencies"
        rows={skills.rows}
        reload={skills.reload}
        activeField={null}
        addLabel={t("新增評估", "Add assessment")}
        defaults={{ assessed_on: today() }}
        emptyText={t("還沒有任何員工能力評估。", "No assessments yet.")}
        fields={[
          { key: "employee_id", label: t("員工", "Employee"), type: "select", required: true, options: empOptions, createOnly: true },
          { key: "competency_id", label: t("能力", "Competency"), type: "select", required: true, options: compOptions, createOnly: true },
          { key: "level", label: t("評估等級", "Assessed level"), type: "number", required: true, format: (r) => levelText(r.competency_id, r.level) },
          { key: "assessed_on", label: t("評估日", "Assessed on"), type: "date", required: true },
          { key: "valid_until", label: t("有效至", "Valid until"), type: "date" },
          { key: "evidence", label: t("佐證", "Evidence"), type: "textarea", hideInList: true },
        ]}
        validate={(p) => {
          const lv = p.level as number | null;
          if (!Number.isInteger(lv) || (lv as number) < 1) return t("等級必須是 1 以上的整數。", "Level must be a whole number, 1 or higher.");
          if (p.valid_until && p.assessed_on && (p.valid_until as string) < (p.assessed_on as string)) return t("有效期限不能早於評估日。", "Valid-until can't be before the assessment date.");
          return null;
        }}
      />
    </>
  );
}
