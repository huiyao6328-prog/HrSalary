"use client";

import { ReactNode, useState } from "react";
import { currentFormByCode, frequencyLabel } from "@/lib/forms";
import { ZoomBox } from "@/components/ZoomBox";
import { useI18n } from "@/lib/i18n";
import { versionLabel } from "@/lib/status";
import { useTenant } from "@/lib/tenant";
import { Row, useRows } from "@/lib/useRows";

type Node = { id: string; title: string; sub: string; level: 1 | 2 | 3 | 4; lines: ReactNode[]; kids: Node[] };

const RACI_ORDER = ["A", "R", "C", "I"];

export default function DutyTreePage() {
  const tenant = useTenant();
  const { t, nameOf } = useI18n();
  const [dir, setDir] = useState<"v" | "h">("v");
  const [closed, setClosed] = useState<Set<string>>(new Set());
  const titles = useRows("job_titles", tenant.id, [{ column: "code" }]);
  const positions = useRows("job_positions", tenant.id, [{ column: "code" }]);
  const resp = useRows("responsibilities", tenant.id, [{ column: "code" }]);
  const links = useRows("position_responsibilities", tenant.id);
  const respForms = useRows("responsibility_forms", tenant.id);
  const forms = useRows("forms", tenant.id);
  const records = useRows("form_records", tenant.id, [{ column: "created_at", ascending: false }], "id,form_id");
  const all = [titles, positions, resp, links, respForms, forms, records];
  const loadError = all.map((x) => x.error).find(Boolean);
  if (all.some((x) => x.loading)) return <p className="muted">{t("載入中…", "Loading…")}</p>;

  const recordCount = (code: string) => {
    const ids = new Set(forms.rows.filter((f) => f.code === code).map((f) => f.id));
    return records.rows.filter((r) => ids.has(r.form_id)).length;
  };

  const formNode = (parent: string, code: string): Node => {
    const f = currentFormByCode(forms.rows, code);
    return {
      id: `${parent}/f-${code}`,
      title: f ? nameOf(f) : code,
      sub: `${code}${f ? "・" + versionLabel(f.version) : ""}`,
      level: 4,
      lines: f
        ? [
            <span key="fr">
              {t("填寫頻率", "Frequency")}：{frequencyLabel(f.frequency)}
            </span>,
            <span key="rc">
              {t("填寫紀錄", "Records")} <b className="hc-num">{recordCount(code)}</b> {t("筆", "")}
            </span>,
            f.status !== "active" ? (
              <span key="st" className="hc-warn">
                {t("尚未啟用", "Not active")}
              </span>
            ) : null,
          ].filter(Boolean)
        : [<span key="x" className="hc-warn">{t("找不到這張表格", "Form not found")}</span>],
      kids: [],
    };
  };

  const titleNodes: Node[] = titles.rows
    .filter((tt) => tt.is_active)
    .map((tt) => {
      const posIds = positions.rows.filter((p) => p.job_title_id === tt.id && p.is_active).map((p) => p.id);
      if (posIds.length === 0) return null;
      const byResp = new Map<string, Set<string>>();
      for (const l of links.rows) if (posIds.includes(l.position_id)) byResp.set(l.responsibility_id, (byResp.get(l.responsibility_id) ?? new Set()).add(l.raci));
      const respNodes: Node[] = [...byResp.entries()]
        .map(([rid, roles]) => ({ r: resp.rows.find((x) => x.id === rid), roles }))
        .filter((x): x is { r: Row; roles: Set<string> } => !!x.r && x.r.is_active)
        .sort((a, b) => a.r.code.localeCompare(b.r.code))
        .map(({ r, roles }) => {
          const id = `${tt.id}/r-${r.id}`;
          const codes = respForms.rows.filter((x) => x.responsibility_id === r.id).map((x) => x.form_code as string).sort();
          return {
            id,
            title: nameOf(r),
            sub: `${r.code}${r.category ? "・" + nameOf(r, "category") : ""}`,
            level: 3 as const,
            lines: [
              <span key="ra">
                RACI：<b className="hc-num">{RACI_ORDER.filter((x) => roles.has(x)).join(" / ")}</b>
              </span>,
              <span key="fm">
                {codes.length ? (
                  <>
                    {t("用到表格", "Forms")} <b className="hc-num">{codes.length}</b> {t("張", "")}
                  </>
                ) : (
                  <span className="muted">{t("沒有設定表格", "No forms set")}</span>
                )}
              </span>,
            ],
            kids: codes.map((c) => formNode(id, c)),
          };
        });
      return {
        id: `t-${tt.id}`,
        title: nameOf(tt),
        sub: tt.code,
        level: 2 as const,
        lines: [
          <span key="p">
            {t("職位", "Positions")} <b className="hc-num">{posIds.length}</b>・{t("職責", "Responsibilities")} <b className="hc-num">{respNodes.length}</b>
          </span>,
        ],
        kids: respNodes,
      };
    })
    .filter((x): x is NonNullable<typeof x> => !!x);

  const root: Node = {
    id: "root",
    title: tenant.name,
    sub: t("職稱 → 職責 → 表格", "Title → Responsibility → Form"),
    level: 1,
    lines: [
      <span key="c">
        {t("職稱", "Titles")} <b className="hc-num">{titleNodes.length}</b>
      </span>,
    ],
    kids: titleNodes,
  };

  const toggle = (id: string) =>
    setClosed((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  function Branch({ n, top }: { n: Node; top?: boolean }) {
    const isClosed = closed.has(n.id);
    return (
      <div className={`hc-branch ${top ? "top" : ""}`}>
        {!top && <span className="hc-conn" />}
        <div className="hc-card">
          <div className={`hc-head lvl-${n.level}`} style={n.kids.length ? { cursor: "pointer" } : undefined} onClick={() => n.kids.length && toggle(n.id)} title={n.kids.length ? t("點一下展開或收合", "Click to expand or collapse") : undefined}>
            <div className="hc-title">
              {n.kids.length > 0 && <span aria-hidden>{isClosed ? "▸ " : "▾ "}</span>}
              {n.title}
            </div>
            <div className="hc-sub">{n.sub}</div>
          </div>
          <div className="hc-body">
            {n.lines.map((l, i) => (
              <div key={i}>{l}</div>
            ))}
            {isClosed && n.kids.length > 0 && <div className="muted">{t(`已收合 ${n.kids.length} 項`, `${n.kids.length} collapsed`)}</div>}
          </div>
        </div>
        {n.kids.length > 0 && !isClosed && <span className="hc-stub" />}
        {n.kids.length > 0 && !isClosed && (
          <div className="hc-kids">
            {n.kids.map((k) => (
              <Branch key={k.id} n={k} />
            ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <>
      <h1>{t("職責樹", "Duty tree")}</h1>
      <p className="muted">
        {t(
          "職稱 → 工作職責 → 會用到的表格。職責與 RACI 來自「職責」頁的設定，表格來自「職責 → 用到的表格」；點職稱或職責的標題列可以展開或收合。",
          "Job title → responsibilities → forms. Responsibilities and RACI come from the Responsibilities page; forms come from Responsibilities → Forms used. Click a title or responsibility header to expand or collapse."
        )}
      </p>
      {loadError && <p className="error">{loadError}</p>}
      <div className="toolbar">
        <button onClick={() => setClosed(new Set())}>{t("全部展開", "Expand all")}</button>
        <button onClick={() => setClosed(new Set(titleNodes.map((x) => x.id).concat(titleNodes.flatMap((x) => x.kids.map((k) => k.id)))))}>{t("全部收合", "Collapse all")}</button>
        <div className="seg" role="group" aria-label={t("排列方向", "Layout")}>
          <button aria-pressed={dir === "v"} className={dir === "v" ? "primary" : ""} onClick={() => setDir("v")}>
            {t("垂直排列", "Vertical")}
          </button>
          <button aria-pressed={dir === "h"} className={dir === "h" ? "primary" : ""} onClick={() => setDir("h")}>
            {t("水平排列", "Horizontal")}
          </button>
        </div>
      </div>
      <ZoomBox>
        <div className={`hc ${dir}`}>
          <Branch n={root} top />
        </div>
      </ZoomBox>
    </>
  );
}
