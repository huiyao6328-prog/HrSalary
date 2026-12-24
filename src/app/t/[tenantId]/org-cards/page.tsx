"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { holdersByPosition } from "@/lib/assign";
import { dbErrorMessage } from "@/lib/errors";
import { Check, checklistText, parseChecklist } from "@/lib/checklist";
import { useI18n } from "@/lib/i18n";
import { supabase } from "@/lib/supabase";
import { useTenant } from "@/lib/tenant";
import { Row, today, useRows } from "@/lib/useRows";

type Field = "dept" | "title" | "name" | "resp" | "checklist";

type Ctx = {
  children: Map<string, Row[]>;
  holders: ReturnType<typeof holdersByPosition>;
  depts: Row[];
  titles: Row[];
  employees: Row[];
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
  const all = [positions, depts, titles, assignments, employees];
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
  const ctx: Ctx = {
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
      await Promise.all([positions.reload(), assignments.reload()]);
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
      <div className="hc-scroll">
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
      </div>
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
  const checklist: Check[] = Array.isArray(p.daily_checklist) ? p.daily_checklist : [];
  const duty = nameOf(p, "duty_text");
  const isEditing = ctx.editing?.id === p.id;
  const click = () => ctx.canEdit && !ctx.editing && ctx.startEdit(p.id, "dept");

  if (isEditing) return <EditCard p={p} lvl={lvl} ctx={ctx} focus={ctx.editing!.focus} holderId={hs.find((h) => h.primary)?.employee.id ?? ""} checklist={checklist} />;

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
            <ul>
              {checklist.map((c, i) => (
                <li key={i}>
                  <span className={`oc-tag ${c.p}`}>{c.p === "am" ? t("上班", "Start") : t("下班", "End")}</span>
                  {c.t}
                </li>
              ))}
            </ul>
          ) : (
            <span className="muted">{t("尚未填寫", "Not filled in")}</span>
          )
        )}
      </div>
    </div>
  );
}

function EditCard({ p, lvl, ctx, focus, holderId, checklist }: { p: Row; lvl: number; ctx: Ctx; focus: Field; holderId: string; checklist: Check[] }) {
  const { t, nameOf } = useI18n();
  const [dept, setDept] = useState<string>(p.department_id ?? "");
  const [title, setTitle] = useState<string>(p.job_title_id ?? "");
  const [emp, setEmp] = useState<string>(holderId);
  const [resp, setResp] = useState<string>(p.duty_text ?? "");
  const [respEn, setRespEn] = useState<string>(p.duty_text_en ?? "");
  const [list, setList] = useState<string>(checklistText(checklist));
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
        daily_checklist: parseChecklist(list),
      })
      .eq("id", p.id)
      .eq("tenant_id", p.tenant_id);
    if (error) {
      setBusy(false);
      return setMsg(dbErrorMessage(error));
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
        <label>
          {t("檢查表單（一行一項，行首 AM: 或 PM:）", "Checklist (one per line, prefix AM: or PM:)")}
          <textarea ref={(el) => { refs.current.checklist = el; }} rows={5} value={list} onChange={(e) => setList(e.target.value)} placeholder={"AM: 確認當日生產排程\nPM: 填寫當日產量"} />
        </label>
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
