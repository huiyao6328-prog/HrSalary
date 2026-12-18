"use client";

import CrudTable from "@/components/CrudTable";
import { useI18n } from "@/lib/i18n";
import { useTenant } from "@/lib/tenant";
import { codeName, toOptions, useRows } from "@/lib/useRows";

export default function ResponsibilitiesPage() {
  const tenant = useTenant();
  const { t, nameOf } = useI18n();
  const resps = useRows("responsibilities", tenant.id, [{ column: "code" }]);
  const links = useRows("position_responsibilities", tenant.id, [{ column: "responsibility_id" }, { column: "raci" }]);
  const positions = useRows("job_positions", tenant.id, [{ column: "code" }]);
  const error = [resps, links, positions].map((x) => x.error).find(Boolean);

  const raci = [
    { value: "R", label: t("R 執行（Responsible）", "R Responsible") },
    { value: "A", label: t("A 最終負責（Accountable）", "A Accountable") },
    { value: "C", label: t("C 諮詢（Consulted）", "C Consulted") },
    { value: "I", label: t("I 知會（Informed）", "I Informed") },
  ];
  const respOptions = toOptions(resps.rows, codeName);
  const posOptions = toOptions(positions.rows, codeName);

  // RACI 矩陣：只列出有被指派的職位
  const usedPositions = positions.rows.filter((p) => links.rows.some((l) => l.position_id === p.id));
  const cell = (respId: string, posId: string) => links.rows.find((l) => l.responsibility_id === respId && l.position_id === posId)?.raci ?? "";

  return (
    <>
      <h1>{t("責任（RACI）", "Responsibilities (RACI)")}</h1>
      <p className="muted">
        {t(
          "每項責任應該有人執行（R），而且只能有一個最終負責人（A）。治理檢查會找出沒有 R 或沒有 A 的責任。",
          "Each responsibility needs someone Responsible (R) and exactly one Accountable (A). The governance check flags responsibilities missing either."
        )}
      </p>
      {error && <p className="error">{error}</p>}

      <h2>{t("1. 責任清單", "1. Responsibilities")}</h2>
      <CrudTable
        table="responsibilities"
        rows={resps.rows}
        reload={resps.reload}
        addLabel={t("新增責任", "Add responsibility")}
        fields={[
          { key: "code", label: t("代碼", "Code"), required: true, createOnly: true, placeholder: t("例如 FIRST_PIECE", "e.g. FIRST_PIECE") },
          { key: "name", label: t("名稱", "Name"), required: true, bilingual: true },
          { key: "category", label: t("類別", "Category") },
          { key: "description", label: t("說明", "Description"), type: "textarea", bilingual: true, hideInList: true },
        ]}
      />

      <h2>{t("2. 職位的責任分配", "2. Assignments to positions")}</h2>
      <CrudTable
        table="position_responsibilities"
        rows={links.rows}
        reload={links.reload}
        activeField={null}
        addLabel={t("新增分配", "Add assignment")}
        emptyText={t("還沒有分配任何責任。", "No assignments yet.")}
        fields={[
          { key: "responsibility_id", label: t("責任", "Responsibility"), type: "select", required: true, options: respOptions, createOnly: true },
          { key: "position_id", label: t("職位", "Position"), type: "select", required: true, options: posOptions, createOnly: true },
          { key: "raci", label: "RACI", type: "select", required: true, options: raci },
        ]}
      />

      {usedPositions.length > 0 && (
        <>
          <h2>{t("3. RACI 矩陣", "3. RACI matrix")}</h2>
          <table>
            <thead>
              <tr>
                <th>{t("責任", "Responsibility")}</th>
                {usedPositions.map((p) => (
                  <th key={p.id}>{nameOf(p)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {resps.rows
                .filter((r) => r.is_active)
                .map((r) => (
                  <tr key={r.id}>
                    <td>{nameOf(r)}</td>
                    {usedPositions.map((p) => {
                      const v = cell(r.id, p.id);
                      return (
                        <td key={p.id}>
                          {v && <span className={`badge ${v === "A" ? "warn" : v === "R" ? "ok" : v === "C" ? "info" : ""}`}>{v}</span>}
                        </td>
                      );
                    })}
                  </tr>
                ))}
            </tbody>
          </table>
        </>
      )}
    </>
  );
}
