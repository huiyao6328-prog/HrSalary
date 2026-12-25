"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { dbErrorMessage } from "@/lib/errors";
import { useI18n } from "@/lib/i18n";
import { useTenant } from "@/lib/tenant";
import { useInlineAsk } from "@/components/InlineAsk";
import Dashboard from "@/components/Dashboard";

const COUNTS = [
  { table: "departments", zh: "部門", en: "Departments", href: "/departments" },
  { table: "processes", zh: "製程", en: "Processes", href: "/processes" },
  { table: "job_titles", zh: "職稱", en: "Job titles", href: "/job-titles" },
  { table: "job_grades", zh: "職級（含各版本）", en: "Job grades (all versions)", href: "/job-grades" },
  { table: "job_positions", zh: "職位", en: "Positions", href: "/positions" },
  { table: "employees", zh: "員工", en: "Employees", href: "/employees" },
];

/** 模板項目可能是字串，或之後改成 { name, name_en } 的雙語物件 */
type TemplateItem = string | { code?: string; name: string; name_en?: string };
type Template = {
  name: string;
  name_en?: string | null;
  description: string | null;
  description_en?: string | null;
  // job_grades 舊格式是 { min, max }，新格式是 [{ code, name, name_en, level }]
  content: { departments?: TemplateItem[]; processes?: TemplateItem[]; job_grades?: { min: string; max: string } | TemplateItem[] };
};

function gradeRange(g: Template["content"]["job_grades"]) {
  if (!g) return "";
  if (Array.isArray(g)) {
    const codes = g.map((x) => (typeof x === "string" ? x : x.code ?? x.name));
    return codes.length ? `${codes[0]}–${codes[codes.length - 1]}` : "";
  }
  return `${g.min}–${g.max}`;
}

export default function Overview() {
  const tenant = useTenant();
  const { t, lang, nameOf } = useI18n();
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [template, setTemplate] = useState<Template | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const { ask, panel } = useInlineAsk();
  const [msg, setMsg] = useState("");
  const [notice, setNotice] = useState("");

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
    const g = Array.isArray(template.content.job_grades) ? template.content.job_grades.length : 10;
    const p = template.content.processes?.length ?? 0;
    const ok = await ask(
      "page",
      t(
        `確定要套用「${nameOf(template)}」嗎？\n\n會建立 ${d} 個部門、${p} 個製程（預設都歸生產部），以及 ${g} 個草稿職級和範例制度變數（草稿）。\n\n每家公司只能套用一次，套用後可以自行修改或停用。`,
        `Apply "${nameOf(template)}"?\n\nThis creates ${d} departments, ${p} processes (all under Production by default), ${g} draft job grades and example policy variables (drafts).\n\nA template can be applied only once per company. You can edit or deactivate anything afterwards.`
      )
    );
    if (!ok) return;
    setBusy(true);
    setMsg("");
    const { data, error } = await supabase.rpc("apply_industry_template", { p_tenant_id: tenant.id });
    setBusy(false);
    if (error) return setMsg(dbErrorMessage(error));
    const r = data as { departments: number; processes: number; job_grades: number; policy_variables?: number };
    setNotice(
      t(
        `已套用模板：建立 ${r.departments} 個部門、${r.processes} 個製程、${r.job_grades} 個草稿職級、${r.policy_variables ?? 0} 個範例制度變數。`,
        `Template applied: ${r.departments} departments, ${r.processes} processes, ${r.job_grades} draft job grades and ${r.policy_variables ?? 0} example policy variables created.`
      )
    );
    load();
  }

  async function backfill() {
    if (
      !(await ask(
        "page",
        t(
          "依模板補上部門、製程、職級的中英文名稱，以及制度變數的英文說明。\n\n只會覆蓋仍是模板原始英文名稱的中文名稱；你改過的名稱不會動。已生效的職級只補英文名稱。",
          "Fill in Chinese/English names for departments, processes and job grades from the template, plus English descriptions for policy variables.\n\nOnly names still equal to the original English template name are replaced; names you changed are kept. Active job grades only get the English name."
        )
      ))
    )
      return;
    setBusy(true);
    setMsg("");
    const { data, error } = await supabase.rpc("backfill_template_translations", { p_tenant_id: tenant.id });
    setBusy(false);
    if (error) return setMsg(dbErrorMessage(error));
    const r = data as { departments: number; processes: number; job_grades: number; policy_variables: number };
    setNotice(
      t(
        `已更新：部門 ${r.departments}、製程 ${r.processes}、職級 ${r.job_grades}、制度變數 ${r.policy_variables} 筆。`,
        `Updated: ${r.departments} departments, ${r.processes} processes, ${r.job_grades} job grades, ${r.policy_variables} policy variables.`
      )
    );
  }

  async function seedPolicies() {
    setBusy(true);
    setMsg("");
    const { data, error } = await supabase.rpc("seed_default_policy_variables", { p_tenant_id: tenant.id });
    setBusy(false);
    if (error) return setMsg(dbErrorMessage(error));
    setNotice(
      data
        ? t(`已加入 ${data} 個範例制度變數（草稿，需核准後才生效）。`, `Added ${data} example policy variables (drafts; they need approval).`)
        : t("範例制度變數已經齊全，沒有新增。", "All example policy variables already exist; nothing added.")
    );
    load();
  }

  return (
    <>
      <h1>{t("總覽", "Overview")}</h1>
      <Dashboard />

      <h2>{t("資料筆數", "Records")}</h2>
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
              {gradeRange(template.content.job_grades)}
              {t("（建立為草稿，需送審核准後才生效）", " (created as drafts; they take effect only after approval)")}
            </p>
            {applied ? (
              <>
                <p>
                  <span className="badge ok">{t("已套用", "Applied")}</span>{" "}
                  <span className="muted">{t("模板只是起點，可到各分頁修改或停用。", "The template is only a starting point; edit or deactivate items in each tab.")}</span>
                </p>
                {tenant.canEdit && (
                  <p className="toolbar">
                    <button onClick={backfill} disabled={busy}>
                      {t("補上模板的中英文名稱", "Fill in bilingual names from template")}
                    </button>
                    <button onClick={seedPolicies} disabled={busy} title={t("只加入本公司還沒有的變數代碼，不會改動已有的變數", "Only adds keys this company doesn't have yet; existing variables are untouched")}>
                      {t("補齊範例制度變數", "Add missing example policy variables")}
                    </button>
                  </p>
                )}
              </>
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
        {panel("page")}
        {notice && <p className="notice">{notice}</p>}
        {msg && <p className="error">{msg}</p>}
      </div>
    </>
  );
}
