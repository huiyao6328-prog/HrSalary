"use client";

import { useState } from "react";
import CrudTable from "@/components/CrudTable";
import { supabase } from "@/lib/supabase";
import { dbErrorMessage } from "@/lib/errors";
import { localName, useI18n } from "@/lib/i18n";
import { useTenant } from "@/lib/tenant";
import { currentFormByCode } from "@/lib/forms";
import { Row, useRows } from "@/lib/useRows";

const RACI = ["R", "A", "C", "I"] as const;

export default function ResponsibilitiesPage() {
  const tenant = useTenant();
  const { t } = useI18n();
  const [tab, setTab] = useState<"items" | "matrix" | "forms">("items");
  const resp = useRows("responsibilities", tenant.id, [{ column: "category" }, { column: "code" }]);
  const links = useRows("position_responsibilities", tenant.id, [{ column: "created_at" }]);
  const positions = useRows("job_positions", tenant.id, [{ column: "code" }]);
  const forms = useRows("forms", tenant.id, [{ column: "code" }]);
  const respForms = useRows("responsibility_forms", tenant.id, [{ column: "created_at" }]);
  const loadError = resp.error || links.error || positions.error || forms.error || respForms.error;

  return (
    <>
      <h1>{t("職責", "Responsibilities")}</h1>
      <p className="muted">
        {t(
          "先列出要做的職責，再用 RACI 矩陣指定每個職位的角色：R 執行、A 當責（最後負責、每項職責只能有一個）、C 諮詢、I 告知。被職位引用的職責請用「停用」。",
          "List the responsibilities, then use the RACI matrix to assign each position's role: R Responsible, A Accountable (only one per responsibility), C Consulted, I Informed. Responsibilities in use should be deactivated, not deleted."
        )}
      </p>
      {loadError && <p className="error">{loadError}</p>}
      <div className="subtabs">
        <button className={tab === "items" ? "active" : ""} onClick={() => setTab("items")}>
          {t("職責項目", "Responsibilities")}
        </button>
        <button className={tab === "matrix" ? "active" : ""} onClick={() => setTab("matrix")}>
          {t("RACI 矩陣", "RACI matrix")}
        </button>
        <button className={tab === "forms" ? "active" : ""} onClick={() => setTab("forms")}>
          {t("用到的表格", "Forms used")}
        </button>
      </div>
      {tab === "items" ? (
        <CrudTable
          table="responsibilities"
          rows={resp.rows}
          reload={resp.reload}
          addLabel={t("新增職責", "Add responsibility")}
          fields={[
            { key: "code", label: t("代碼", "Code"), required: true, placeholder: t("例如 QC_FIRST_PIECE", "e.g. QC_FIRST_PIECE") },
            { key: "name", label: t("名稱", "Name"), required: true, bilingual: true, placeholder: t("例如 首件檢驗", "e.g. First-piece inspection") },
            { key: "category", label: t("分類", "Category"), bilingual: true, placeholder: t("例如 品質、安全、生產", "e.g. Quality, Safety, Production") },
            { key: "description", label: t("說明", "Description"), type: "textarea", bilingual: true, hideInList: true },
            {
              key: "accountable",
              label: t("當責職位（A）", "Accountable (A)"),
              hideInForm: true,
              format: (r) => {
                const a = links.rows.find((l) => l.responsibility_id === r.id && l.raci === "A");
                const p = a && positions.rows.find((x) => x.id === a.position_id);
                return p ? `${p.code} ${localName(p)}` : <span className="badge warn">{t("未指定", "Not set")}</span>;
              },
            },
          ]}
        />
      ) : tab === "forms" ? (
        <FormsMatrix resp={resp.rows.filter((r) => r.is_active)} forms={forms.rows} links={respForms.rows} reload={respForms.reload} />
      ) : (
        <Matrix resp={resp.rows.filter((r) => r.is_active)} positions={positions.rows.filter((p) => p.is_active)} links={links.rows} reload={links.reload} />
      )}
    </>
  );
}

function Matrix({ resp, positions, links, reload }: { resp: Row[]; positions: Row[]; links: Row[]; reload: () => Promise<void> }) {
  const tenant = useTenant();
  const { t, nameOf } = useI18n();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const cell = (rId: string, pId: string) => links.find((l) => l.responsibility_id === rId && l.position_id === pId);

  async function change(r: Row, p: Row, value: string) {
    setMsg("");
    const cur = cell(r.id, p.id);
    if (value === "A") {
      const other = links.find((l) => l.responsibility_id === r.id && l.raci === "A" && l.position_id !== p.id);
      if (other) {
        const op = positions.find((x) => x.id === other.position_id);
        const opName = op ? `${op.code} ${nameOf(op)}` : t("另一個職位", "another position");
        return setMsg(
          t(
            `「${nameOf(r)}」已由「${opName}」當責（A）。每項職責只能有一個 A，請先把該職位改成其他角色。`,
            `"${nameOf(r)}" is already accountable (A) to "${opName}". Only one A is allowed; change that position's role first.`
          )
        );
      }
    }
    setBusy(true);
    const q = supabase.from("position_responsibilities");
    const res = !value
      ? await q.delete().eq("id", cur!.id).eq("tenant_id", tenant.id).select("id")
      : cur
        ? await q.update({ raci: value }).eq("id", cur.id).eq("tenant_id", tenant.id).select("id")
        : await q.insert({ tenant_id: tenant.id, responsibility_id: r.id, position_id: p.id, raci: value }).select("id");
    if (res.error || !res.data?.length)
      setMsg(res.error ? dbErrorMessage(res.error) : t("沒有權限執行此操作，或資料已不存在。", "No permission, or the record no longer exists."));
    await reload();
    setBusy(false);
  }

  if (!resp.length || !positions.length)
    return <p className="muted">{t("需要至少一個使用中的職責與職位，才能設定 RACI。", "You need at least one active responsibility and one active position.")}</p>;

  return (
    <div>
      {msg && <p className="error">{msg}</p>}
      <div style={{ overflowX: "auto" }}>
        <table className="matrix">
          <thead>
            <tr>
              <th>{t("職責 ＼ 職位", "Responsibility \\ Position")}</th>
              {positions.map((p) => (
                <th key={p.id} title={nameOf(p)}>
                  {p.code}
                  <div className="muted">{nameOf(p)}</div>
                </th>
              ))}
              <th>{t("檢查", "Check")}</th>
            </tr>
          </thead>
          <tbody>
            {resp.map((r) => {
              const roles = links.filter((l) => l.responsibility_id === r.id).map((l) => l.raci);
              return (
                <tr key={r.id}>
                  <td>
                    {r.code} {nameOf(r)}
                  </td>
                  {positions.map((p) => (
                    <td key={p.id}>
                      <select
                        aria-label={`${r.code}/${p.code}`}
                        value={cell(r.id, p.id)?.raci ?? ""}
                        disabled={!tenant.canEdit || busy}
                        onChange={(e) => change(r, p, e.target.value)}
                      >
                        <option value="">—</option>
                        {RACI.map((x) => (
                          <option key={x} value={x}>
                            {x}
                          </option>
                        ))}
                      </select>
                    </td>
                  ))}
                  <td>
                    {!roles.includes("A") ? (
                      <span className="badge warn">{t("缺 A", "No A")}</span>
                    ) : !roles.includes("R") ? (
                      <span className="badge info">{t("無 R（由 A 自行執行）", "No R (A executes)")}</span>
                    ) : (
                      <span className="badge ok">OK</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="muted">
        {t("R 執行・A 當責（每項只能一個）・C 諮詢・I 告知。只列出使用中的職責與職位。", "R Responsible · A Accountable (one only) · C Consulted · I Informed. Only active responsibilities and positions are listed.")}
      </p>
    </div>
  );
}

function FormsMatrix({ resp, forms, links, reload }: { resp: Row[]; forms: Row[]; links: Row[]; reload: () => Promise<void> }) {
  const tenant = useTenant();
  const { t, nameOf } = useI18n();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const codes = [...new Set(forms.map((f) => f.code as string))].sort();
  const has = (rId: string, code: string) => links.find((l) => l.responsibility_id === rId && l.form_code === code);

  async function toggle(r: Row, code: string) {
    setMsg("");
    setBusy(true);
    const cur = has(r.id, code);
    const res = cur
      ? await supabase.from("responsibility_forms").delete().eq("id", cur.id).eq("tenant_id", tenant.id).select("id")
      : await supabase.from("responsibility_forms").insert({ tenant_id: tenant.id, responsibility_id: r.id, form_code: code }).select("id");
    if (res.error || !res.data?.length)
      setMsg(res.error ? dbErrorMessage(res.error) : t("沒有權限執行此操作，或資料已不存在。", "No permission, or the record no longer exists."));
    await reload();
    setBusy(false);
  }

  if (!resp.length || !codes.length)
    return <p className="muted">{t("需要至少一個使用中的職責和一張表格，才能設定。表格請到「表格」頁建立。", "You need at least one active responsibility and one form. Create forms under Forms.")}</p>;

  return (
    <div>
      {msg && <p className="error">{msg}</p>}
      <p className="muted">
        {t("勾選每項職責會用到哪些表格。「職責樹」頁會依這裡的設定，列出每個職稱的職責與表格；表格以編號對應，永遠顯示目前使用中的版本。", "Tick the forms each responsibility uses. The Duty tree page lists each job title's responsibilities and forms from this; forms are linked by number and always show the active version.")}
      </p>
      <div style={{ overflowX: "auto" }}>
        <table className="matrix">
          <thead>
            <tr>
              <th>{t("職責 ＼ 表格", "Responsibility \\ Form")}</th>
              {codes.map((c) => {
                const f = currentFormByCode(forms, c)!;
                return (
                  <th key={c} title={nameOf(f)}>
                    {c}
                    <div className="muted">{nameOf(f)}</div>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {resp.map((r) => (
              <tr key={r.id}>
                <td>
                  {r.code} {nameOf(r)}
                </td>
                {codes.map((c) => (
                  <td key={c} style={{ textAlign: "center" }}>
                    <input type="checkbox" aria-label={`${r.code}/${c}`} checked={!!has(r.id, c)} disabled={!tenant.canEdit || busy} onChange={() => toggle(r, c)} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
