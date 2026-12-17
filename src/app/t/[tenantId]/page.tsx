"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { dbErrorMessage } from "@/lib/errors";
import { useTenant } from "@/lib/tenant";

const COUNTS = [
  { table: "departments", label: "部門", href: "/departments" },
  { table: "processes", label: "製程", href: "/processes" },
  { table: "job_titles", label: "職稱", href: "/job-titles" },
  { table: "job_grades", label: "職級（含各版本）", href: "/job-grades" },
  { table: "job_positions", label: "職位", href: "/positions" },
  { table: "employees", label: "員工", href: "/employees" },
];

type Template = { name: string; description: string | null; content: { departments?: string[]; processes?: string[]; job_grades?: { min: string; max: string } } };

export default function Overview() {
  const tenant = useTenant();
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [template, setTemplate] = useState<Template | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    const results = await Promise.all(
      COUNTS.map((c) => supabase.from(c.table).select("id", { count: "exact", head: true }).eq("tenant_id", tenant.id))
    );
    const next: Record<string, number> = {};
    COUNTS.forEach((c, i) => (next[c.table] = results[i].count ?? 0));
    setCounts(next);

    const { data } = await supabase
      .from("tenants")
      .select("industry_templates(name,description,content)")
      .eq("id", tenant.id)
      .maybeSingle();
    setTemplate(((data as any)?.industry_templates as Template) ?? null);
  }, [tenant.id]);

  useEffect(() => {
    load();
  }, [load]);

  const applied = (counts.departments ?? 0) > 0;

  async function applyTemplate() {
    if (!template) return;
    const ok = window.confirm(
      `確定要套用「${template.name}」嗎？\n\n會建立 ${template.content.departments?.length ?? 0} 個部門、${template.content.processes?.length ?? 0} 個製程（預設都歸 Production 部門），以及 JG1–JG10 共 10 個草稿職級。\n\n每家公司只能套用一次，套用後可以自行修改或停用。`
    );
    if (!ok) return;
    setBusy(true);
    setMsg("");
    const { data, error } = await supabase.rpc("apply_industry_template", { p_tenant_id: tenant.id });
    setBusy(false);
    if (error) return setMsg(dbErrorMessage(error));
    const r = data as { departments: number; processes: number; job_grades: number };
    setNotice(`已套用模板：建立 ${r.departments} 個部門、${r.processes} 個製程、${r.job_grades} 個草稿職級。`);
    load();
  }

  return (
    <>
      <h1>總覽</h1>
      <div className="stats">
        {COUNTS.map((c) => (
          <Link key={c.table} href={`/t/${tenant.id}${c.href}`} className="stat">
            <span className="muted">{c.label}</span>
            <b>{counts[c.table] ?? "…"}</b>
          </Link>
        ))}
      </div>

      <h2>產業模板</h2>
      <div className="card">
        {template === undefined && <p className="muted">載入中…</p>}
        {template === null && <p className="muted">這家公司建立時沒有選擇產業模板。</p>}
        {template && (
          <>
            <p>
              <b>{template.name}</b>
              {template.description && <span className="muted">　{template.description}</span>}
            </p>
            <p className="muted">
              部門：{template.content.departments?.join("、")}
              <br />
              製程：{template.content.processes?.join("、")}
              <br />
              職級：{template.content.job_grades?.min}–{template.content.job_grades?.max}（建立為草稿，需送審核准後才生效）
            </p>
            {applied ? (
              <p>
                <span className="badge ok">已套用</span> <span className="muted">模板只是起點，可到各分頁修改或停用。</span>
              </p>
            ) : tenant.canEdit ? (
              <button className="primary" onClick={applyTemplate} disabled={busy}>
                {busy ? "套用中…" : "套用模板到本公司"}
              </button>
            ) : (
              <p className="muted">尚未套用。需要擁有者、管理員或人資才能套用。</p>
            )}
          </>
        )}
        {notice && <p className="notice">{notice}</p>}
        {msg && <p className="error">{msg}</p>}
      </div>
    </>
  );
}
