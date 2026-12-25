"use client";

import { useRouter } from "next/navigation";
import { Fragment, useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { dbErrorMessage } from "@/lib/errors";
import { useInlineAsk } from "@/components/InlineAsk";
import { GridTable, GridTh, useGrid } from "@/components/DataGrid";
import { useI18n } from "@/lib/i18n";
import { MemberRole, ROLE_LABELS, useTenant } from "@/lib/tenant";
import { useRows } from "@/lib/useRows";

type Member = { user_id: string; email: string | null; role: MemberRole; created_at: string };

const ROLES: MemberRole[] = ["owner", "admin", "hr", "approver", "dept_manager", "viewer"];
const HIGH: MemberRole[] = ["owner", "admin"];

export default function MembersPage() {
  const tenant = useTenant();
  const router = useRouter();
  const { t } = useI18n();
  const [members, setMembers] = useState<Member[] | null>(null);
  const [form, setForm] = useState<{ email: string; role: MemberRole } | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [notice, setNotice] = useState("");
  const { ask, askRow } = useInlineAsk();

  const isOwner = tenant.role === "owner";
  const roleLabel = (r: MemberRole) => t(...ROLE_LABELS[r]);
  const ROLE_HELP: Record<MemberRole, string> = {
    owner: t("全部權限，可以管理擁有者與管理員", "Full access, including owners and admins"),
    admin: t("全部資料權限，可以管理人資、核准者、檢視者", "Full data access; manages HR, approvers and viewers"),
    hr: t("新增、修改資料與送審", "Adds and edits data, submits for approval"),
    approver: t("核准、退回、啟用版本", "Approves, rejects and activates versions"),
    dept_manager: t("管理被指定的部門（排班、核准請假與換班）；其餘等同檢視者", "Manages the departments assigned to them (rostering, approving leave and shift swaps); otherwise read-only"),
    viewer: t("只能查看", "Read-only"),
  };

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc("list_tenant_members", { p_tenant_id: tenant.id });
    if (error) {
      setMsg(dbErrorMessage(error));
      setMembers([]);
    } else setMembers((data ?? []) as Member[]);
  }, [tenant.id]);

  useEffect(() => {
    load();
  }, [load]);

  const grid = useGrid();
  const sortedMembers = members
    ? grid.sortRows(members, {
        email: (m) => m.email,
        role: (m) => ROLES.indexOf(m.role),
        joined: (m) => m.created_at,
      })
    : members;
  const ownerCount = members?.filter((m) => m.role === "owner").length ?? 0;
  /** 我能不能管理這位成員（與資料庫規則一致：admin 不能動 owner/admin，也不能改自己） */
  const canManage = (m: Member) => tenant.canManageMembers && (isOwner || !HIGH.includes(m.role)) && !(m.user_id === tenant.userId && !isOwner);
  /** 我能授予的角色 */
  const grantable = ROLES.filter((r) => isOwner || !HIGH.includes(r));
  const isLastOwner = (m: Member) => m.role === "owner" && ownerCount <= 1;

  async function run(fn: () => PromiseLike<{ error: any }>, ok: string, after?: () => void) {
    setBusy(true);
    setMsg("");
    setNotice("");
    const { error } = await fn();
    if (error) {
      setMsg(dbErrorMessage(error));
      await load();
      setBusy(false);
      return false;
    }
    setNotice(ok);
    if (after) after();
    else {
      await load();
      setBusy(false);
    }
    return true;
  }

  async function add() {
    if (!form) return;
    const email = form.email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return setMsg(t("請輸入正確的 email。", "Enter a valid email address."));
    const ok = await run(
      () => supabase.rpc("add_tenant_member", { p_tenant_id: tenant.id, p_email: email, p_role: form.role }),
      t(`已加入 ${email}（${roleLabel(form.role)}）。`, `Added ${email} as ${roleLabel(form.role)}.`)
    );
    if (ok) setForm(null);
  }

  async function changeRole(m: Member, role: MemberRole) {
    if (role === m.role) return;
    const self = m.user_id === tenant.userId;
    const who = m.email ?? t("這位成員", "this member");
    if (
      self &&
      !(await ask(
        m.user_id,
        t(
          `確定把自己的角色改成「${roleLabel(role)}」？改完後你可能無法再管理成員，需要請其他擁有者改回來。`,
          `Change your own role to ${roleLabel(role)}? You may lose the ability to manage members and need another owner to change it back.`
        ),
        { okLabel: t("確定改角色", "Change role"), danger: true }
      ))
    )
      return load();
    await run(
      () => supabase.rpc("set_tenant_member_role", { p_tenant_id: tenant.id, p_user_id: m.user_id, p_role: role }),
      t(`已把 ${who} 改為「${roleLabel(role)}」。`, `Changed ${who} to ${roleLabel(role)}.`),
      // 改了自己的角色，要重新載入整個公司畫面（分頁權限會變）
      self ? () => window.location.reload() : undefined
    );
  }

  async function remove(m: Member) {
    const self = m.user_id === tenant.userId;
    const who = m.email ?? t("這位成員", "this member");
    const text = self
      ? t("確定要離開這家公司？離開後就看不到公司資料，需要擁有者或管理員重新加入你。", "Leave this company? You will lose access until an owner or admin adds you again.")
      : t(`確定移除 ${who}？對方將無法再看到本公司資料。`, `Remove ${who}? They will lose access to this company.`);
    if (!(await ask(m.user_id, text, { okLabel: self ? t("離開公司", "Leave") : t("移除", "Remove"), danger: true }))) return;
    await run(
      () => supabase.rpc("remove_tenant_member", { p_tenant_id: tenant.id, p_user_id: m.user_id }),
      self ? t("你已離開這家公司。", "You left the company.") : t(`已移除 ${who}。`, `Removed ${who}.`),
      self ? () => router.replace("/") : undefined
    );
  }

  return (
    <>
      <h1>{t("成員", "Members")}</h1>
      <p className="muted">
        {t(
          "成員是可以登入並使用本公司資料的帳號（和「員工」不同）。只有擁有者能設定擁有者與管理員；公司至少要保留一位擁有者。",
          "Members are accounts that can sign in and use this company's data (not the same as employees). Only owners can grant owner or admin; a company always keeps at least one owner."
        )}
      </p>

      <div className="toolbar">
        {tenant.canManageMembers && !form && (
          <button className="primary" onClick={() => setForm({ email: "", role: "viewer" })}>
            ＋ {t("加入成員", "Add member")}
          </button>
        )}
      </div>

      {form && (
        <div className="card form">
          <h3>{t("加入成員", "Add member")}</h3>
          <div className="grid">
            <label>
              <span>
                Email<em className="req">*</em>
              </span>
              <input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="name@example.com" />
              <small className="muted">{t("對方必須先到登入頁註冊帳號。", "They must sign up on the login page first.")}</small>
            </label>
            <label>
              <span>
                {t("角色", "Role")}
                <em className="req">*</em>
              </span>
              <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as MemberRole })}>
                {grantable.map((r) => (
                  <option key={r} value={r}>
                    {roleLabel(r)}
                  </option>
                ))}
              </select>
              <small className="muted">{ROLE_HELP[form.role]}</small>
            </label>
          </div>
          <div className="actions">
            <button className="primary" onClick={add} disabled={busy}>
              {busy ? t("加入中…", "Adding…") : t("加入", "Add")}
            </button>
            <button
              onClick={() => {
                setForm(null);
                setMsg("");
              }}
              disabled={busy}
            >
              {t("取消", "Cancel")}
            </button>
          </div>
        </div>
      )}

      {msg && <p className="error">{msg}</p>}
      {notice && <p className="notice">{notice}</p>}

      <GridTable grid={grid}>
        <thead>
          <tr>
            <GridTh grid={grid} id="email">Email</GridTh>
            <GridTh grid={grid} id="role">{t("角色", "Role")}</GridTh>
            <GridTh grid={grid} id="joined">{t("加入日期", "Joined")}</GridTh>
            <GridTh grid={grid} id="__actions" sortable={false} resizable={false} />
          </tr>
        </thead>
        <tbody>
          {members === null && (
            <tr>
              <td colSpan={4} className="muted">
                {t("載入中…", "Loading…")}
              </td>
            </tr>
          )}
          {sortedMembers?.map((m) => {
            const self = m.user_id === tenant.userId;
            const manage = canManage(m);
            const lastOwner = isLastOwner(m);
            return (
              <Fragment key={m.user_id}>
              <tr>
                <td>
                  {m.email ?? <span className="muted">{t("（只有擁有者、管理員看得到）", "(visible to owners and admins only)")}</span>}{" "}
                  {self && <span className="badge info">{t("你", "You")}</span>}
                </td>
                <td>
                  {manage ? (
                    <select
                      aria-label={t("角色", "Role")}
                      style={{ minWidth: 110 }}
                      value={m.role}
                      disabled={busy}
                      onChange={(e) => changeRole(m, e.target.value as MemberRole)}
                      title={lastOwner ? t("最後一位擁有者不能降級", "The last owner can't be downgraded") : ROLE_HELP[m.role]}
                    >
                      {ROLES.filter((r) => grantable.includes(r) || r === m.role).map((r) => (
                        <option key={r} value={r} disabled={lastOwner && r !== "owner"}>
                          {roleLabel(r)}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <span title={ROLE_HELP[m.role]}>{roleLabel(m.role)}</span>
                  )}
                </td>
                <td>{m.created_at.slice(0, 10)}</td>
                <td className="row-actions">
                  {self ? (
                    <button onClick={() => remove(m)} disabled={busy || lastOwner} title={lastOwner ? t("你是最後一位擁有者，請先加入另一位擁有者", "You are the last owner; add another owner first") : ""}>
                      {t("離開公司", "Leave")}
                    </button>
                  ) : (
                    manage && (
                      <button onClick={() => remove(m)} disabled={busy || lastOwner}>
                        {t("移除", "Remove")}
                      </button>
                    )
                  )}
                </td>
              </tr>
              {askRow(m.user_id, 4)}
              </Fragment>
            );
          })}
        </tbody>
      </GridTable>

      {tenant.canManageMembers && members && <AccountLinks members={members} />}

      <h3>{t("角色說明", "Roles")}</h3>
      <table>
        <tbody>
          {ROLES.map((r) => (
            <tr key={r}>
              <td>
                <b>{roleLabel(r)}</b>
              </td>
              <td>{ROLE_HELP[r]}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

/** 成員進階設定：對應員工（登入帳號 ↔ 員工）、部門主管管哪些部門 */
function AccountLinks({ members }: { members: Member[] }) {
  const tenant = useTenant();
  const { t, nameOf } = useI18n();
  const employees = useRows("employees", tenant.id, [{ column: "employee_no" }]);
  const depts = useRows("departments", tenant.id, [{ column: "sort_order" }, { column: "code" }]);
  const mgrs = useRows("department_managers", tenant.id);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  async function link(userId: string, employeeId: string) {
    setBusy(true);
    setMsg("");
    const old = employees.rows.find((e) => e.user_id === userId);
    let error = null;
    if (old && old.id !== employeeId) ({ error } = await supabase.rpc("link_employee_user", { p_tenant: tenant.id, p_employee: old.id, p_user: null }));
    if (!error && employeeId) ({ error } = await supabase.rpc("link_employee_user", { p_tenant: tenant.id, p_employee: employeeId, p_user: userId }));
    setBusy(false);
    if (error) setMsg(dbErrorMessage(error));
    await employees.reload();
  }

  async function toggleDept(userId: string, deptId: string, on: boolean) {
    setBusy(true);
    setMsg("");
    const res = on
      ? await supabase.from("department_managers").insert({ tenant_id: tenant.id, department_id: deptId, user_id: userId })
      : await supabase.from("department_managers").delete().eq("tenant_id", tenant.id).eq("department_id", deptId).eq("user_id", userId);
    setBusy(false);
    if (res.error) setMsg(dbErrorMessage(res.error));
    await mgrs.reload();
  }

  return (
    <>
      <h3>{t("成員進階設定", "Member links")}</h3>
      <p className="muted">
        {t(
          "「對應員工」讓這個帳號能在「我的資料」修改自己的聯絡資料。「部門主管」要指定管哪些部門。",
          "Linking an account to an employee lets them edit their own contact details under My profile. Department managers need their departments assigned."
        )}
      </p>
      {(msg || employees.error || depts.error || mgrs.error) && <p className="error">{msg || employees.error || depts.error || mgrs.error}</p>}
      <table>
        <thead>
          <tr>
            <th>Email</th>
            <th>{t("角色", "Role")}</th>
            <th>{t("對應員工", "Linked employee")}</th>
            <th>{t("管理的部門", "Departments managed")}</th>
          </tr>
        </thead>
        <tbody>
          {members.map((m) => {
            const mine = employees.rows.find((e) => e.user_id === m.user_id);
            return (
              <tr key={m.user_id}>
                <td>{m.email ?? "—"}</td>
                <td>{t(...ROLE_LABELS[m.role])}</td>
                <td>
                  <select
                    aria-label={t("對應員工", "Linked employee")}
                    value={mine?.id ?? ""}
                    disabled={busy}
                    onChange={(e) => link(m.user_id, e.target.value)}
                  >
                    <option value="">{t("（未對應）", "(not linked)")}</option>
                    {employees.rows
                      .filter((e) => e.status === "active" && (!e.user_id || e.user_id === m.user_id))
                      .map((e) => (
                        <option key={e.id} value={e.id}>
                          {e.employee_no} {e.full_name}
                        </option>
                      ))}
                  </select>
                </td>
                <td>
                  {m.role === "dept_manager" ? (
                    <div style={{ display: "flex", flexWrap: "wrap", gap: "2px 14px" }}>
                      {depts.rows
                        .filter((d) => d.is_active)
                        .map((d) => {
                          const on = mgrs.rows.some((x) => x.user_id === m.user_id && x.department_id === d.id);
                          return (
                            <label key={d.id} style={{ display: "flex", gap: 4, alignItems: "center" }}>
                              <input type="checkbox" checked={on} disabled={busy} onChange={(e) => toggleDept(m.user_id, d.id, e.target.checked)} />
                              {nameOf(d)}
                            </label>
                          );
                        })}
                    </div>
                  ) : (
                    <span className="muted">—</span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </>
  );
}
