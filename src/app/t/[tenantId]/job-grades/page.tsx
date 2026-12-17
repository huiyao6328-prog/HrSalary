"use client";

import { useState } from "react";
import { supabase } from "@/lib/supabase";
import { dbErrorMessage } from "@/lib/errors";
import { useTenant } from "@/lib/tenant";
import { Row, addDays, useRows } from "@/lib/useRows";

type Status = "draft" | "pending" | "approved" | "active" | "archived";

const STATUS: Record<Status, { label: string; cls: string }> = {
  draft: { label: "草稿", cls: "" },
  pending: { label: "待核准", cls: "warn" },
  approved: { label: "已核准", cls: "info" },
  active: { label: "生效中", cls: "ok" },
  archived: { label: "已封存", cls: "" },
};

type Form = {
  mode: "create" | "edit" | "version";
  id?: string;
  base?: Row;
  code: string;
  name: string;
  level_order: string;
  description: string;
  effective_from: string;
  change_reason: string;
};

export default function JobGradesPage() {
  const tenant = useTenant();
  const { rows, error, reload } = useRows("job_grades", tenant.id, [
    { column: "level_order" },
    { column: "code" },
    { column: "version", ascending: false },
  ]);
  const [form, setForm] = useState<Form | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  const visible = rows.filter((r) => showArchived || r.status !== "archived");
  const archivedCount = rows.length - rows.filter((r) => r.status !== "archived").length;
  const sameCode = (r: Row) => rows.filter((x) => x.code === r.code);
  const hasOpenVersion = (r: Row) =>
    sameCode(r).some((x) => x.version > r.version && ["draft", "pending", "approved"].includes(x.status));

  async function run(action: () => PromiseLike<{ error: any; data?: any }>, opts: { expectRows?: boolean } = {}) {
    setBusy(true);
    setMsg("");
    const { error, data } = await action();
    if (error || (opts.expectRows && !data?.length)) {
      setBusy(false);
      setMsg(error ? dbErrorMessage(error) : "沒有權限執行此操作，或資料已不存在。");
      return false;
    }
    await reload();
    setBusy(false);
    return true;
  }

  type Action = "submit" | "approve" | "reject" | "activate" | "archive";
  const transition = (r: Row, action: Action, comment: string | null = null) =>
    run(() =>
      supabase.rpc("transition_config", { p_table: "job_grades", p_id: r.id, p_action: action, p_comment: comment })
    );

  async function submit(r: Row) {
    if (!r.effective_from) return setMsg(`「${r.code} 第 ${r.version} 版」還沒有生效日。生效日要在草稿階段設定，請先編輯。`);
    if (r.version > 1 && !r.change_reason) return setMsg("新版本請先填寫變更原因再送審。");
    await transition(r, "submit");
  }

  async function approve(r: Row) {
    const comment = window.prompt(`核准「${r.code} ${r.name}」第 ${r.version} 版。\n核准意見（可留空）：`, "");
    if (comment === null) return;
    await transition(r, "approve", comment.trim() || null);
  }

  async function reject(r: Row) {
    const comment = window.prompt(`退回「${r.code} ${r.name}」第 ${r.version} 版為草稿。\n退回原因：`, "");
    if (comment === null) return;
    if (!comment.trim()) return setMsg("請填寫退回原因。");
    await transition(r, "reject", comment.trim());
  }

  async function activate(r: Row) {
    const current = sameCode(r).find((x) => x.status === "active" && x.id !== r.id);
    if (current && current.effective_from && r.effective_from <= current.effective_from)
      return setMsg(`新版本的生效日必須晚於目前生效版本（${current.effective_from}）。`);
    const note = current
      ? `\n\n目前生效的第 ${current.version} 版會自動封存，結束日設為 ${addDays(r.effective_from, -1)}。`
      : "";
    if (!window.confirm(`確定啟用「${r.code} ${r.name}」第 ${r.version} 版？生效日 ${r.effective_from}。${note}`)) return;
    await transition(r, "activate");
  }

  async function archive(r: Row) {
    if (!window.confirm(`確定封存「${r.code} ${r.name}」第 ${r.version} 版？封存後不能再啟用。`)) return;
    await transition(r, "archive");
  }

  async function remove(r: Row) {
    if (!window.confirm(`確定刪除草稿「${r.code} ${r.name}」第 ${r.version} 版？`)) return;
    await run(() => supabase.from("job_grades").delete().eq("id", r.id).eq("tenant_id", tenant.id).select("id"), {
      expectRows: true,
    });
  }

  function openForm(mode: Form["mode"], r?: Row) {
    setMsg("");
    setForm({
      mode,
      id: mode === "edit" ? r?.id : undefined,
      base: r,
      code: r?.code ?? "",
      name: r?.name ?? "",
      level_order: r ? String(r.level_order) : "",
      description: r?.description ?? "",
      effective_from: mode === "version" ? "" : r?.effective_from ?? "",
      change_reason: mode === "version" ? "" : r?.change_reason ?? "",
    });
  }

  async function save() {
    if (!form) return;
    if (!form.code.trim() || !form.name.trim()) return setMsg("請填寫代碼和名稱。");
    if (!/^-?\d+$/.test(form.level_order.trim())) return setMsg("職級順序必須是整數。");
    if (form.mode === "version" && !form.change_reason.trim()) return setMsg("建立新版本必須填寫變更原因。");
    const payload = {
      name: form.name.trim(),
      level_order: Number(form.level_order),
      description: form.description.trim() || null,
      effective_from: form.effective_from || null,
      change_reason: form.change_reason.trim() || null,
    };
    let ok: boolean;
    if (form.mode === "edit") {
      ok = await run(
        () => supabase.from("job_grades").update(payload).eq("id", form.id!).eq("tenant_id", tenant.id).select("id"),
        { expectRows: true }
      );
    } else if (form.mode === "version") {
      ok = await run(() =>
        supabase.rpc("create_job_grade_version", {
          p_id: form.base!.id,
          p_name: payload.name,
          p_description: payload.description,
          p_effective_from: payload.effective_from,
          p_reason: payload.change_reason,
        })
      );
    } else {
      ok = await run(() =>
        supabase.from("job_grades").insert({ ...payload, tenant_id: tenant.id, code: form.code.trim(), version: 1, status: "draft" })
      );
    }
    if (ok) setForm(null);
  }

  const title =
    form?.mode === "create" ? "新增職級" : form?.mode === "edit" ? "編輯草稿" : `建立「${form?.code}」的新版本`;

  return (
    <>
      <h1>職級</h1>
      <p className="muted">
        職級會影響薪資，所以採版本管理：草稿 → 送審 → 核准 → 啟用。只有草稿可以修改或刪除；生效日要在草稿階段設定。
        要調整已生效的職級，請「建立新版本」，舊版本會在新版本啟用時自動封存。
      </p>
      {error && <p className="error">{error}</p>}

      <div className="toolbar">
        {tenant.canEdit && !form && (
          <button className="primary" onClick={() => openForm("create")}>
            ＋ 新增職級
          </button>
        )}
        {archivedCount > 0 && (
          <label className="muted">
            <input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} /> 顯示已封存（
            {archivedCount}）
          </label>
        )}
      </div>

      {form && (
        <div className="card form">
          <h3>{title}</h3>
          {form.mode === "version" && (
            <p className="muted">
              以第 {form.base!.version} 版為基礎，新版本為草稿，需送審核准後才會生效。
            </p>
          )}
          <div className="grid">
            <label>
              <span>
                代碼<em className="req">*</em>
              </span>
              <input value={form.code} disabled={form.mode !== "create"} onChange={(e) => setForm({ ...form, code: e.target.value })} placeholder="例如 JG11" />
            </label>
            <label>
              <span>
                名稱<em className="req">*</em>
              </span>
              <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </label>
            <label>
              <span>
                職級順序<em className="req">*</em>
              </span>
              <input
                type="number"
                value={form.level_order}
                disabled={form.mode === "version"}
                onChange={(e) => setForm({ ...form, level_order: e.target.value })}
              />
              <small className="muted">
                {form.mode === "version" ? "沿用原版本；建立後可在草稿中修改" : "數字越大職級越高"}
              </small>
            </label>
            <label>
              <span>生效日</span>
              <input type="date" value={form.effective_from} onChange={(e) => setForm({ ...form, effective_from: e.target.value })} />
              <small className="muted">送審前必填</small>
            </label>
            <label>
              <span>
                變更原因{form.mode === "version" && <em className="req">*</em>}
              </span>
              <input value={form.change_reason} onChange={(e) => setForm({ ...form, change_reason: e.target.value })} />
            </label>
            <label>
              <span>說明</span>
              <textarea rows={2} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
            </label>
          </div>
          <div className="actions">
            <button className="primary" onClick={save} disabled={busy}>
              {busy ? "儲存中…" : "儲存"}
            </button>
            <button onClick={() => setForm(null)} disabled={busy}>
              取消
            </button>
          </div>
        </div>
      )}

      {msg && <p className="error">{msg}</p>}

      <table>
        <thead>
          <tr>
            <th>代碼</th>
            <th>名稱</th>
            <th>順序</th>
            <th>版本</th>
            <th>狀態</th>
            <th>生效日</th>
            <th>結束日</th>
            <th>變更原因</th>
            <th>核准時間</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {visible.length === 0 && (
            <tr>
              <td colSpan={10} className="muted">
                目前沒有職級。可以到「總覽」套用產業模板，或直接新增。
              </td>
            </tr>
          )}
          {visible.map((r) => {
            const s = STATUS[r.status as Status];
            return (
              <tr key={r.id} className={r.status === "archived" ? "inactive" : ""}>
                <td>{r.code}</td>
                <td>
                  {r.name}
                  {r.description && <div className="muted">{r.description}</div>}
                </td>
                <td>{r.level_order}</td>
                <td>第 {r.version} 版</td>
                <td>
                  <span className={`badge ${s.cls}`}>{s.label}</span>
                </td>
                <td>{r.effective_from ?? <span className="muted">未設定</span>}</td>
                <td>{r.effective_to ?? "—"}</td>
                <td>{r.change_reason ?? "—"}</td>
                <td>{r.approved_at ? r.approved_at.slice(0, 10) : "—"}</td>
                <td className="row-actions">
                  {r.status === "draft" && tenant.canEdit && (
                    <>
                      <button disabled={busy} onClick={() => openForm("edit", r)}>
                        編輯
                      </button>
                      <button disabled={busy} onClick={() => submit(r)}>
                        送審
                      </button>
                      <button className="danger" disabled={busy} onClick={() => remove(r)}>
                        刪除
                      </button>
                    </>
                  )}
                  {r.status === "pending" && (
                    <>
                      {tenant.canApprove ? (
                        <>
                          <button disabled={busy} onClick={() => reject(r)}>
                            退回
                          </button>
                          <button className="primary" disabled={busy} onClick={() => approve(r)}>
                            核准
                          </button>
                        </>
                      ) : (
                        <span className="muted">等待核准</span>
                      )}
                    </>
                  )}
                  {r.status === "approved" && tenant.canApprove && (
                    <>
                      <button className="primary" disabled={busy} onClick={() => activate(r)}>
                        啟用
                      </button>
                      <button disabled={busy} onClick={() => archive(r)}>
                        封存
                      </button>
                    </>
                  )}
                  {r.status === "active" && (
                    <>
                      {tenant.canEdit && (
                        <button
                          disabled={busy || hasOpenVersion(r)}
                          title={hasOpenVersion(r) ? "已經有尚未啟用的新版本" : ""}
                          onClick={() => openForm("version", r)}
                        >
                          建立新版本
                        </button>
                      )}
                      {tenant.canApprove && (
                        <button disabled={busy} onClick={() => archive(r)}>
                          封存
                        </button>
                      )}
                    </>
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
