"use client";

import CrudTable from "@/components/CrudTable";
import { useI18n } from "@/lib/i18n";
import { useTenant } from "@/lib/tenant";
import { useRows } from "@/lib/useRows";

export default function JobTitlesPage() {
  const tenant = useTenant();
  const { t } = useI18n();
  const { rows, error, reload } = useRows("job_titles", tenant.id, [{ column: "job_family" }, { column: "code" }]);

  return (
    <>
      <h1>{t("職稱", "Job titles")}</h1>
      <p className="muted">
        {t(
          "職稱是「做什麼工作」，職級是「在哪個等級」。被職位引用的職稱請用「停用」。",
          "A job title is what the work is; a job grade is the level. Titles used by positions should be deactivated, not deleted."
        )}
      </p>
      {error && <p className="error">{error}</p>}
      <CrudTable
        table="job_titles"
        rows={rows}
        reload={reload}
        addLabel={t("新增職稱", "Add job title")}
        fields={[
          { key: "code", label: t("代碼", "Code"), required: true, placeholder: t("例如 OP_DIE", "e.g. OP_DIE") },
          { key: "name", label: t("名稱", "Name"), required: true, bilingual: true, placeholder: t("例如 模切機操作員", "e.g. Die-cutting operator") },
          { key: "job_family", label: t("職系", "Job family"), bilingual: true, placeholder: t("例如 生產、品保、管理", "e.g. Production, QA, Management") },
          {
            key: "aliases",
            label: t("別名", "Aliases"),
            type: "tags",
            bilingual: true,
            placeholder: t("用頓號或逗號分隔", "Separate with commas"),
            hint: t("其他常見叫法，例如 啤機手、模切師傅", "Other common names for this job"),
          },
        ]}
      />
    </>
  );
}
