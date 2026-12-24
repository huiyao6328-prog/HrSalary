"use client";

import VersionedTable from "@/components/VersionedTable";
import { supabase } from "@/lib/supabase";
import { useI18n } from "@/lib/i18n";
import { useTenant } from "@/lib/tenant";
import { useRows } from "@/lib/useRows";

export default function JobGradesPage() {
  const tenant = useTenant();
  const { t, nameOf } = useI18n();
  const { rows, error, reload } = useRows("job_grades", tenant.id, [
    { column: "level_order" },
    { column: "code" },
    { column: "version", ascending: false },
  ]);

  return (
    <>
      <h1>{t("職級", "Job grades")}</h1>
      <p className="muted">
        {t(
          "職級會影響薪資，所以採版本管理：草稿 → 送審 → 核准 → 啟用。只有草稿可以修改或刪除；生效日要在草稿階段設定。要調整已生效的職級，請「建立新版本」，舊版本會在新版本啟用時自動封存。",
          "Job grades affect pay, so they are versioned: Draft → Submit → Approve → Activate. Only drafts can be edited or deleted, and the effective date must be set while in draft. To change an active grade, create a new version; the old one is archived automatically when the new one is activated."
        )}
      </p>
      {error && <p className="error">{error}</p>}
      <VersionedTable
        table="job_grades"
        keyField="code"
        rows={rows}
        reload={reload}
        addLabel={t("新增職級", "Add job grade")}
        emptyText={t("目前沒有職級。可以到「總覽」套用產業模板，或直接新增。", "No job grades yet. Apply the industry template in Overview, or add one.")}
        columns={[
          {
            label: t("名稱", "Name"),
            sort: (r) => nameOf(r),
            render: (r) => (
              <>
                {nameOf(r)}
                {r.description && <div className="muted">{nameOf(r, "description")}</div>}
              </>
            ),
          },
          { label: t("順序", "Level"), render: (r) => r.level_order },
          { label: t("核准日", "Approved"), render: (r) => (r.approved_at ? r.approved_at.slice(0, 10) : "—") },
        ]}
        fields={[
          { key: "code", label: t("代碼", "Code"), required: true, createOnly: true, placeholder: t("例如 JG11", "e.g. JG11") },
          { key: "name", label: t("名稱", "Name"), required: true, bilingual: true, inVersionForm: true },
          { key: "level_order", label: t("職級順序", "Level order"), type: "number", required: true, hint: t("數字越大職級越高", "Higher number = higher grade") },
          { key: "effective_from", label: t("生效日", "Effective from"), type: "date", hint: t("送審前必填", "Required before submitting") },
          { key: "change_reason", label: t("變更原因", "Reason for change") },
          { key: "description", label: t("說明", "Description"), type: "textarea", bilingual: true, inVersionForm: true },
        ]}
        createVersion={async (base, v) => {
          const res = await supabase.rpc("create_job_grade_version", {
            p_id: base.id,
            p_name: v.name,
            p_description: v.description,
            p_effective_from: v.effective_from,
            p_reason: v.change_reason,
          });
          // 建立版本的函式不收英文欄位；新版本是草稿，可以再補寫
          const en: Record<string, unknown> = {};
          if ("name_en" in v) en.name_en = v.name_en;
          if ("description_en" in v) en.description_en = v.description_en;
          if (res.error || !Object.keys(en).length) return res;
          return supabase.from("job_grades").update(en).eq("id", res.data as string).eq("tenant_id", tenant.id);
        }}
      />
    </>
  );
}
