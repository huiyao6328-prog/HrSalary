"use client";

import VersionedTable from "@/components/VersionedTable";
import { supabase } from "@/lib/supabase";
import { useI18n } from "@/lib/i18n";
import { formatPolicyValue, textToValue, valueToText } from "@/lib/policy";
import { useTenant } from "@/lib/tenant";
import { useRows } from "@/lib/useRows";

export default function PoliciesPage() {
  const tenant = useTenant();
  const { t, nameOf } = useI18n();
  const { rows, error, reload } = useRows("policy_variables", tenant.id, [{ column: "key" }, { column: "version", ascending: false }]);

  const TYPES = [
    { value: "number", label: t("數字", "Number") },
    { value: "string", label: t("文字", "Text") },
    { value: "boolean", label: t("是／否", "Yes / No") },
    { value: "json", label: "JSON" },
  ];

  return (
    <>
      <h1>{t("制度變數", "Policy variables")}</h1>
      <p className="muted">
        {t(
          "公司制度的可調參數（例如績效權重、薪資級距係數、核准規則）。和職級一樣要經過送審、核准、啟用才生效；改值請「建立新版本」，舊版本會保留，可回溯某天當時的規則。",
          "Adjustable company policy parameters (e.g. performance weights, pay band factors, approval rules). Like job grades they take effect only after Submit → Approve → Activate. To change a value, create a new version; old versions are kept so past rules can be traced."
        )}
      </p>
      {error && <p className="error">{error}</p>}
      <VersionedTable
        table="policy_variables"
        keyField="key"
        rows={rows}
        reload={reload}
        addLabel={t("新增制度變數", "Add policy variable")}
        emptyText={t("目前沒有制度變數。可以到「總覽」補上範例制度變數。", "No policy variables yet. You can add the examples from Overview.")}
        columns={[
          { label: t("說明", "Description"), render: (r) => nameOf(r, "description") || "—" },
          {
            label: t("值", "Value"),
            sort: (r) => formatPolicyValue(r),
            render: (r) => <b>{formatPolicyValue(r)}</b>,
          },
        ]}
        fields={[
          { key: "key", label: t("變數代碼", "Key"), required: true, createOnly: true, placeholder: t("例如 weight_kpi", "e.g. weight_kpi") },
          { key: "value_type", label: t("類型", "Type"), type: "select", required: true, createOnly: true, options: TYPES },
          {
            key: "value",
            label: t("值", "Value"),
            required: true,
            inVersionForm: true,
            fromRow: valueToText,
            toDb: (raw, form) => textToValue(raw, form.value_type || "string"),
            input: (value, set, form) =>
              form.value_type === "boolean" ? (
                <select value={value} onChange={(e) => set(e.target.value)}>
                  <option value="">{t("請選擇", "Select…")}</option>
                  <option value="true">{t("是", "Yes")}</option>
                  <option value="false">{t("否", "No")}</option>
                </select>
              ) : form.value_type === "json" ? (
                <textarea rows={3} value={value} onChange={(e) => set(e.target.value)} placeholder='{"a": 1}' />
              ) : (
                <input type={form.value_type === "number" ? "number" : "text"} value={value} onChange={(e) => set(e.target.value)} />
              ),
          },
          { key: "description", label: t("說明", "Description"), type: "textarea", bilingual: true },
          { key: "effective_from", label: t("生效日", "Effective from"), type: "date", hint: t("送審前必填", "Required before submitting") },
          { key: "change_reason", label: t("變更原因", "Reason for change") },
        ]}
        createVersion={(base, v) =>
          supabase.rpc("create_policy_variable_version", {
            p_id: base.id,
            p_value: v.value,
            p_effective_from: v.effective_from,
            p_reason: v.change_reason,
          })
        }
      />
    </>
  );
}
