"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { dbErrorMessage } from "@/lib/errors";
import { useI18n } from "@/lib/i18n";
import { useTenant } from "@/lib/tenant";

const COUNTS = [
  { table: "departments", zh: "部門", en: "Departments", href: "/departments" },
  { table: "processes", zh: "製程", en: "Processes", href: "/processes" },
  { table: "job_titles", zh: "職稱", en: "Job titles", href: "/job-titles" },
  { table: "job_grades", zh: "職級（含各版本）", en: "Job grades (all versions)", href: "/job-grades" },
  { table: "job_positions", zh: "職位", en: "Positions", href: "/positions" },
  { table: "employees", zh: "員工", en: "Employees", href: "/employees" },
];

/** 模板項目可能是字串，或之後改成 { name, name_en } 的雙語物件 */
type TemplateItem = string | { name: string; name_en?: string };
type Template = {
  name: string;
  name_en?: string | null;
  description: string | null;
  description_en?: string | null;
  content: { departments?: TemplateItem[]; processes?: TemplateItem[]; job_grades?: { min: string; max: string } };
};

export default function Overview() {
  const tenant = useTenant();
  const { t, lang, nameOf } = useI18n();
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [template, setTemplate] = useState<Template | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [result, setResult] = useState<{ departments: number; processes: number; job_grades: number } | null>(null);

  const itemName = (i: TemplateItem) => (typeof i === "string" ? i : nameOf(i));
  const list = (items?: TemplateItem[]) => (items ?? []).map(itemName).join(lang === "en" ? ", " : "、");

  const load = useCallback(async () => {
    const results = await Promise.all(
      COUNTS.map((c) => supabase.from(c.table).select("id", { count: "exact", head: true }).eq("tenant_id", tenant.id))
    );
    const next: Record<string, number> = {};
    COUNTS.forEach((c, i) => (next[c.table] = results[i].count ?? 0));
    setCounts(next);

    const { data } = await supabase.from("tenants").select("industry_templates(*)").eq("id", tenant.id).maybeSingle();
    setTemplate(((data as any)?.industry_templates as Template) ?? null);
  }, [tenant.id]);

  useEffect(() => {
    load();
  }, [load]);

  const applied = (counts.departments ?? 0) > 0;

  async function applyTemplate() {
    if (!template) return;
    const d = template.content.departments?.length ?? 0;
    const p = template.content.processes?.length ?? 0;
    const ok = window.confirm(
      t(
        `確定要套用「${nameOf(template)}」嗎？\n\n會建立 ${d} 個部門、${p} 個製程（預設都歸 Production 部門），以及 JG1–JG10 共 10 個草稿職級。\n\n每家公司只能套用一次，套用後可以自行修改或停用。`,
        `Apply "${nameOf(template)}"?\n\nThis creates ${d} departments, ${p} processes (all under Production by default) and 10 draft job grades JG1–JG10.\n\nA template can be applied only once per company. You can edit or deactivate anything afterwards.`
      )
    );
    if (!ok) return;
    setBusy(true);
    setMsg("");
    const { data, error } = await supabase.rpc("apply_industry_template", { p_tenant_id: tenant.id });
    setBusy(false);
    if (error) return setMsg(dbErrorMessage(error));
    setResult(data as { departments: number; processes: number; job_grades: number });
    load();
  }

  return (
    <>
      <h1>{t("總覽", "Overview")}</h1>
      <div className="stats">
        {COUNTS.map((c) => (
          <Link key={c.table} href={`/t/${tenant.id}${c.href}`} className="stat">
            <span className="muted">{t(c.zh, c.en)}</span>
            <b>{counts[c.table] ?? "…"}</b>
          </Link>
        ))}
      </div>

      <h2>{t("產業模板", "Industry template")}</h2>
      <div className="card">
        {template === undefined && <p className="muted">{t("載入中…", "Loading…")}</p>}
        {template === null && <p className="muted">{t("這家公司建立時沒有選擇產業模板。", "This company was created without an industry template.")}</p>}
        {template && (
          <>
            <p>
              <b>{nameOf(template)}</b>
              {template.description && <span className="muted">　{nameOf(template, "description")}</span>}
            </p>
            <p className="muted">
              {t("部門：", "Departments: ")}
              {list(template.content.departments)}
              <br />
              {t("製程：", "Processes: ")}
              {list(template.content.processes)}
              <br />
              {t("職級：", "Job grades: ")}
              {template.content.job_grades?.min}–{template.content.job_grades?.max}
              {t("（建立為草稿，需送審核准後才生效）", " (created as drafts; they take effect only after approval)")}
            </p>
            {applied ? (
              <p>
                <span className="badge ok">{t("已套用", "Applied")}</span>{" "}
                <span className="muted">{t("模板只是起點，可到各分頁修改或停用。", "The template is only a starting point; edit or deactivate items in each tab.")}</span>
              </p>
            ) : tenant.canEdit ? (
              <button className="primary" onClick={applyTemplate} disabled={busy}>
                {busy ? t("套用中…", "Applying…") : t("套用模板到本公司", "Apply template to this company")}
              </button>
            ) : (
              <p className="muted">
                {t("尚未套用。需要擁有者、管理員或人資才能套用。", "Not applied yet. Only owners, admins or HR can apply it.")}
              </p>
            )}
          </>
        )}
        {result && (
          <p className="notice">
            {t(
              `已套用模板：建立 ${result.departments} 個部門、${result.processes} 個製程、${result.job_grades} 個草稿職級。`,
              `Template applied: ${result.departments} departments, ${result.processes} processes and ${result.job_grades} draft job grades created.`
            )}
          </p>
        )}
        {msg && <p className="error">{msg}</p>}
      </div>
    </>
  );
}
