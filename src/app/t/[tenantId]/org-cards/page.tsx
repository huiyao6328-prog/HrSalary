"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { holdersByPosition } from "@/lib/assign";
import { dbErrorMessage } from "@/lib/errors";
import Link from "next/link";
import { frequencyLabel } from "@/lib/forms";
import { ZoomBox } from "@/components/ZoomBox";
import { useI18n } from "@/lib/i18n";
import { supabase } from "@/lib/supabase";
import { useTenant } from "@/lib/tenant";
import { Row, today, useRows } from "@/lib/useRows";

type PosForm = { code: string; timing: "am" | "pm" | "any"; fromDuty: boolean; form: Row | undefined; items: number; doneToday: boolean };

type Field = "dept" | "title" | "name" | "resp" | "checklist";

type Ctx = {
  children: Map<string, Row[]>;
  holders: ReturnType<typeof holdersByPosition>;
  depts: Row[];
  titles: Row[];
  employees: Row[];
  /** 位置 id → 要填的表格（職位直接指定＋職責用到的） */
  formsOf: (positionId: string) => PosForm[];
  allForms: Row[];
  directOf: (positionId: string) => Row[];
  base: string;
  open: Set<string>;
  toggleOpen: (key: string) => void;
  editing: { id: string; focus: Field } | null;
  startEdit: (id: string, focus: Field) => void;
  stopEdit: () => void;
  menu: (e: React.MouseEvent, id: string) => void;
  canEdit: boolean;
  reload: () => Promise<void>;
};

export default function OrgCardsPage() {
  const tenant = useTenant();
  const { t } = useI18n();
  const [dir, setDir] = useState<"v" | "h">("v");
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState<{ id: string; focus: Field } | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; id: string } | null>(null);
  const positions = useRows("job_positions", tenant.id, [{ column: "code" }]);
  const depts = useRows("departments", tenant.id, [{ column: "sort_order" }, { column: "code" }]);
  const titles = useRows("job_titles", tenant.id, [{ column: "code" }]);
  const assignments = useRows("employee_assignments", tenant.id);
  const employees = useRows("employees", tenant.id, [{ column: "employee_no" }]);
  const posForms = useRows("position_forms", tenant.id, [{ column: "form_code" }]);
  const forms = useRows("forms", tenant.id, [{ column: "code" }, { column: "version", ascending: false }]);
  const formItems = useRows("form_items", tenant.id);
  const records = useRows("form_records", tenant.id);
  const respForms = useRows("responsibility_forms", tenant.id);
  const posResp = useRows("position_responsibilities", tenant.id);
  const all = [positions, depts, titles, assignments, employees, posForms, forms, formItems, records, respForms, posResp];
  const loadError = all.map((x) => x.error).find(Boolean);

  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    const key = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("click", close);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("click", close);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
      window.removeEventListener("keydown", key);
    };
  }, [menu]);

  if (all.some((x) => x.loading)) return <p className="muted">{t("載入中…", "Loading…")}</p>;

  const active = positions.rows.filter((p) => p.is_active);
  const byId = new Map(active.map((p) => [p.id, p]));
  const children = new Map<string, Row[]>();
  const roots: Row[] = [];
  for (const p of active) {
    const parent = p.reports_to_position_id && byId.get(p.reports_to_position_id);
    if (parent) children.set(parent.id, [...(children.get(parent.id) ?? []), p]);
    else roots.push(p);
  }
  const live = (code: string) =>
    forms.rows.find((f) => f.code === code && f.status === "active") ?? forms.rows.find((f) => f.code === code);
  const formsOf = (pid: string): PosForm[] => {
    const out = new Map<string, PosForm>();
    const add = (code: string, timing: PosForm["timing"], fromDuty: boolean) => {
      if (out.has(code)) return;
      const f = live(code);
      const ids = new Set(forms.rows.filter((x) => x.code === code).map((x) => x.id));
      out.set(code, {
        code,
        timing,
        fromDuty,
        form: f,
        items: f ? formItems.rows.filter((i) => i.form_id === f.id).length : 0,
        doneToday: records.rows.some((r) => ids.has(r.form_id) && r.filled_on === today()),
      });
    };
    for (const d of posForms.rows.filter((x) => x.position_id === pid)) add(d.form_code, d.timing, false);
    const rids = new Set(posResp.rows.filter((x) => x.position_id === pid).map((x) => x.responsibility_id));
    for (const r of respForms.rows.filter((x) => rids.has(x.responsibility_id))) add(r.form_code, "any", true);
    return [...out.values()];
  };
  const ctx: Ctx = {
    formsOf,
    allForms: forms.rows,
    directOf: (pid) => posForms.rows.filter((x) => x.position_id === pid),
    base: `/t/${tenant.id}`,
    children,
    holders: holdersByPosition(assignments.rows, employees.rows, today()),
    depts: depts.rows,
    titles: titles.rows,
    employees: employees.rows.filter((e) => e.status === "active"),
    open,
    toggleOpen: (k) =>
      setOpen((s) => {
        const n = new Set(s);
        if (n.has(k)) n.delete(k);
        else n.add(k);
        return n;
      }),
    editing,
    startEdit: (id, focus) => {
      setMenu(null);
      setEditing({ id, focus });
    },
    stopEdit: () => setEditing(null),
    menu: (e, id) => {
      e.preventDefault();
      if (!tenant.canEdit) return;
      setMenu({ x: e.clientX, y: e.clientY, id });
    },
    canEdit: tenant.canEdit,
    reload: async () => {
      await Promise.all([positions.reload(), assignments.reload(), posForms.reload()]);
    },
  };

  return (
    <>
      <h1>{t("組織卡片圖", "Org cards")}</h1>
      <p className="muted">
        {t(
          "依職位的直屬上級畫成樹狀卡片。左鍵點卡片的標題或姓名可編輯整張卡片；右鍵可選要編輯的欄位。「工作責任」「檢查表單」可各自展開收合。卡片的姓名來自「員工與任職」，改姓名會把那位員工調到這個職位（今天起）。",
          "Position cards drawn from reporting lines. Left-click a card's header or name to edit the whole card; right-click to pick a field. Duties and checklist expand separately. Names come from Employees; changing the name transfers that employee to this position from today."
        )}
      </p>
      {loadError && <p className="error">{loadError}</p>}
      <div className="toolbar">
        <div className="oc-legend">
          <span><i className="dot l1" />{t("第 1 層", "Level 1")}</span>
          <span><i className="dot l2" />{t("第 2 層", "Level 2")}</span>
          <span><i className="dot l3" />{t("第 3 層以下", "Level 3+")}</span>
        </div>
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
          {roots.length === 0 ? (
            <p className="muted">{t("還沒有職位。", "No positions yet.")}</p>
          ) : roots.length === 1 ? (
            <Branch p={roots[0]} depth={1} path={[]} ctx={ctx} top />
          ) : (
            <div className="hc-branch top">
              <div className="hc-kids" style={{ borderLeft: 0 }}>
                {roots.map((r) => (
                  <Branch key={r.id} p={r} depth={1} path={[]} ctx={ctx} top />
                ))}
              </div>
            </div>
          )}
        </div>
      </ZoomBox>
      {menu && <ContextMenu x={menu.x} y={menu.y} onPick={(f) => ctx.startEdit(menu.id, f)} />}
    </>
  );
}

function ContextMenu({ x, y, onPick }: { x: number; y: number; onPick: (f: Field) => void }) {
  const { t } = useI18n();
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ x, y });
  // 選單超出視窗右側或底部時往左、往上收回
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    setPos({ x: Math.max(4, Math.min(x, window.innerWidth - r.width - 4)), y: Math.max(4, Math.min(y, window.innerHeight - r.height - 4)) });
  }, [x, y]);
  const items: [Field, string][] = [
    ["dept", t("編輯部門", "Edit department")],
    ["title", t("編輯職稱", "Edit title")],
    ["name", t("編輯姓名", "Edit name")],
    ["resp", t("編輯工作責任", "Edit duties")],
    ["checklist", t("編輯檢查表單", "Edit checklist")],
  ];
  return (
    <div ref={ref} className="oc-menu" style={{ left: pos.x, top: pos.y }} onClick={(e) => e.stopPropagation()} onContextMenu={(e) => e.preventDefault()}>
      {items.map(([f, label]) => (
        <button key={f} onClick={() => onPick(f)}>
          {label}
        </button>
      ))}
    </div>
  );
}

function Branch({ p, depth, path, ctx, top }: { p: Row; depth: number; path: string[]; ctx: Ctx; top?: boolean }) {
  const kids = (ctx.children.get(p.id) ?? []).filter((c) => !path.includes(c.id) && c.id !== p.id);
  return (
    <div className={`hc-branch ${top ? "top" : ""}`}>
      {!top && <span className="hc-conn" />}
      <Card p={p} lvl={Math.min(depth, 3)} ctx={ctx} />
      {kids.length > 0 && <span className="hc-stub" />}
      {kids.length > 0 && (
        <div className="hc-kids">
          {kids.map((k) => (
            <Branch key={k.id} p={k} depth={depth + 1} path={[...path, p.id]} ctx={ctx} />
          ))}
        </div>
      )}
    </div>
  );
}

function Card({ p, lvl, ctx }: { p: Row; lvl: number; ctx: Ctx }) {
  const { t, nameOf } = useI18n();
  const dept = ctx.depts.find((d) => d.id === p.department_id);
  const title = ctx.titles.find((x) => x.id === p.job_title_id);
  const hs = ctx.holders.get(p.id) ?? [];
  const names = hs.map((h) => h.employee.full_name).join(t("、", ", "));
  const checklist = ctx.formsOf(p.id);
  const duty = nameOf(p, "duty_text");
  const isEditing = ctx.editing?.id === p.id;
  const click = () => ctx.canEdit && !ctx.editing && ctx.startEdit(p.id, "dept");

  if (isEditing) return <EditCard p={p} lvl={lvl} ctx={ctx} focus={ctx.editing!.focus} holderId={hs.find((h) => h.primary)?.employee.id ?? ""} />;

  const sec = (key: "resp" | "checklist", label: string, body: React.ReactNode) => {
    const k = `${p.id}:${key}`;
    const isOpen = ctx.open.has(k);
    return (
      <div className="oc-sec">
        <div className="oc-sec-head" onClick={(e) => { e.stopPropagation(); ctx.toggleOpen(k); }}>
          <span>{label}</span>
          <span className={`oc-arrow ${isOpen ? "open" : ""}`}>▶</span>
        </div>
        <div className={`oc-sec-body ${isOpen ? "open" : ""}`}>{body}</div>
      </div>
    );
  };

  return (
    <div className="oc-card" onContextMenu={(e) => ctx.menu(e, p.id)}>
      <div className={`oc-head lvl-${lvl}`} onClick={click} style={{ cursor: ctx.canEdit ? "pointer" : undefined }}>
        <div className="oc-dept">{dept ? nameOf(dept) : nameOf(p)}</div>
        <div className="oc-title">{title ? nameOf(title) : "—"}</div>
      </div>
      <div className="oc-body">
        <div className="oc-name" onClick={click} style={{ cursor: ctx.canEdit ? "pointer" : undefined }}>
          {names || <span className="muted">{t("（出缺）", "(vacant)")}</span>}
        </div>
        {sec("resp", t("工作責任", "Duties"), duty ? duty : <span className="muted">{t("尚未填寫", "Not filled in")}</span>)}
        {sec(
          "checklist",
          `${t("檢查表單", "Checklist")} (${checklist.length})`,
          checklist.length ? (
            <div>
              {checklist.map((c) => (
                <div key={c.code} className="oc-frm">
                  <div className="oc-frm-head">
                    <button type="button" className="oc-link" onClick={(e) => { e.stopPropagation(); ctx.toggleOpen(`${p.id}:f:${c.code}`); }}>
                      {c.timing !== "any" && <span className={`oc-tag ${c.timing}`}>{c.timing === "am" ? t("上班", "Start") : t("下班", "End")}</span>}
                      <b>{c.form ? nameOf(c.form) : c.code}</b>
                    </button>
                    {c.form?.status === "active" ? (
                      <span>
                        <span className={c.doneToday ? "oc-done" : "oc-todo"}>{c.doneToday ? "✔" : t("未填", "Open")}</span>{" "}
                        <Link className="oc-go" href={`${ctx.base}/form-fill?code=${encodeURIComponent(c.code)}`} onClick={(e) => e.stopPropagation()}>
                          {t("填寫", "Fill")}
                        </Link>
                      </span>
                    ) : (
                      <span className="oc-todo">{t("未啟用", "Inactive")}</span>
                    )}
                  </div>
                  <div className="oc-src">
                    {c.code} · {c.form ? frequencyLabel(c.form.frequency) : "—"} · {c.items} {t("項", "items")}
                    {c.fromDuty && ` · ${t("來自職責", "from duty")}`}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <span className="muted">{t("尚未指定表格", "No forms assigned")}</span>
          )
        )}
      </div>
    </div>
  );
}

function EditCard({ p, lvl, ctx, focus, holderId }: { p: Row; lvl: number; ctx: Ctx; focus: Field; holderId: string }) {
  const { t, nameOf } = useI18n();
  const [dept, setDept] = useState<string>(p.department_id ?? "");
  const [title, setTitle] = useState<string>(p.job_title_id ?? "");
  const [emp, setEmp] = useState<string>(holderId);
  const [resp, setResp] = useState<string>(p.duty_text ?? "");
  const [respEn, setRespEn] = useState<string>(p.duty_text_en ?? "");
  const direct = ctx.directOf(p.id);
  const fromDuty = new Set(ctx.formsOf(p.id).filter((f) => f.fromDuty).map((f) => f.code));
  const [sel, setSel] = useState<Record<string, "am" | "pm" | "any" | "">>(() => {
    const m: Record<string, "am" | "pm" | "any" | ""> = {};
    for (const d of direct) m[d.form_code] = d.timing;
    return m;
  });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const refs = useRef<Record<string, HTMLElement | null>>({});
  useEffect(() => {
    refs.current[focus]?.focus();
  }, [focus]);

  async function save() {
    if (!title) return setMsg(t("職稱不能空白。", "Job title is required."));
    setBusy(true);
    setMsg("");
    const { error } = await supabase
      .from("job_positions")
      .update({
        department_id: dept || null,
        job_title_id: title,
        duty_text: resp.trim() || null,
        duty_text_en: respEn.trim() || null,
      })
      .eq("id", p.id)
      .eq("tenant_id", p.tenant_id);
    if (error) {
      setBusy(false);
      return setMsg(dbErrorMessage(error));
    }
    // 表格對應：先刪掉取消勾選的，再新增或更新其餘的
    for (const d of direct) {
      if (!sel[d.form_code]) {
        const r = await supabase.from("position_forms").delete().eq("id", d.id);
        if (r.error) { setBusy(false); return setMsg(dbErrorMessage(r.error)); }
      }
    }
    for (const [code, timing] of Object.entries(sel)) {
      if (!timing) continue;
      const r = await supabase.from("position_forms").upsert({ tenant_id: p.tenant_id, position_id: p.id, form_code: code, timing }, { onConflict: "position_id,form_code" });
      if (r.error) { setBusy(false); return setMsg(dbErrorMessage(r.error)); }
    }
    if (emp && emp !== holderId) {
      const r = await supabase.rpc("transfer_employee", { p_employee_id: emp, p_position_id: p.id, p_effective_from: today(), p_reason: null });
      if (r.error) {
        setBusy(false);
        await ctx.reload();
        return setMsg(t("卡片內容已儲存，但姓名沒有更換：", "Card saved, but the name was not changed: ") + dbErrorMessage(r.error));
      }
    }
    setBusy(false);
    await ctx.reload();
    ctx.stopEdit();
  }

  const codes = [...new Set(ctx.allForms.map((f) => f.code as string))].sort();
  const opt = (rows: Row[], cur: string, label: (r: Row) => string) =>
    rows.filter((r) => r.is_active !== false || r.id === cur).map((r) => (
      <option key={r.id} value={r.id}>
        {label(r)}
      </option>
    ));

  return (
    <div className="oc-card editing" onContextMenu={(e) => e.preventDefault()}>
      <div className={`oc-head lvl-${lvl}`}>
        <div className="oc-dept">{t("編輯中", "Editing")}</div>
        <div className="oc-title">{p.code}</div>
      </div>
      <div className="oc-body oc-form">
        <label>
          {t("部門", "Department")}
          <select ref={(el) => { refs.current.dept = el; }} value={dept} onChange={(e) => setDept(e.target.value)}>
            <option value="">—</option>
            {opt(ctx.depts, dept, (d) => nameOf(d))}
          </select>
        </label>
        <label>
          {t("職稱", "Job title")}
          <select ref={(el) => { refs.current.title = el; }} value={title} onChange={(e) => setTitle(e.target.value)}>
            <option value="">—</option>
            {opt(ctx.titles, title, (x) => nameOf(x))}
          </select>
        </label>
        <label>
          {t("姓名（改選＝調任到此職位）", "Name (changing = transfer here)")}
          <select ref={(el) => { refs.current.name = el; }} value={emp} onChange={(e) => setEmp(e.target.value)}>
            <option value="">{t("（不變／出缺）", "(unchanged / vacant)")}</option>
            {ctx.employees.map((e) => (
              <option key={e.id} value={e.id}>
                {e.employee_no} {e.full_name}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t("工作責任", "Duties")}
          <textarea ref={(el) => { refs.current.resp = el; }} rows={3} value={resp} onChange={(e) => setResp(e.target.value)} />
        </label>
        <label>
          {t("工作責任（英文，選填）", "Duties (English, optional)")}
          <textarea rows={2} value={respEn} onChange={(e) => setRespEn(e.target.value)} />
        </label>
        <div ref={(el) => { refs.current.checklist = el; }} tabIndex={-1} className="oc-pick">
          <div className="oc-pick-title">{t("檢查表單（選這個職位要填的表格）", "Checklist forms (pick the forms for this position)")}</div>
          {codes.map((c) => {
            const f = ctx.allForms.filter((x) => x.code === c).sort((a, b) => b.version - a.version)[0];
            const duty = fromDuty.has(c);
            const cur = duty && !sel[c] ? "any" : sel[c] ?? "";
            return (
              <div key={c} className="oc-pick-row">
                <input type="checkbox" checked={duty || !!cur} disabled={duty} onChange={(e) => setSel({ ...sel, [c]: e.target.checked ? "any" : "" })} aria-label={c} />
                <span>{f ? nameOf(f) : c} <span className="muted">{c}</span>{duty && <span className="oc-tag am">{t("來自職責", "from duty")}</span>}</span>
                <select disabled={duty || !cur} value={cur || "any"} onChange={(e) => setSel({ ...sel, [c]: e.target.value as "am" | "pm" | "any" })}>
                  <option value="am">{t("上班", "Start")}</option>
                  <option value="pm">{t("下班", "End")}</option>
                  <option value="any">{t("不限", "Any")}</option>
                </select>
              </div>
            );
          })}
          {!codes.length && <span className="muted">{t("還沒有表格，請先到「表格」建立。", "No forms yet. Create one under Forms.")}</span>}
        </div>
        {msg && <p className="error">{msg}</p>}
        <div className="actions">
          <button className="primary" disabled={busy} onClick={save}>
            {t("儲存", "Save")}
          </button>
          <button disabled={busy} onClick={ctx.stopEdit}>
            {t("取消", "Cancel")}
          </button>
        </div>
      </div>
    </div>
  );
}
