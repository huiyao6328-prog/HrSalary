"use client";

import { useEffect, useState } from "react";
import { GridTable, GridTh, useGrid } from "@/components/DataGrid";
import { dbErrorMessage } from "@/lib/errors";
import { answerText, frequencyLabel } from "@/lib/forms";
import { useI18n } from "@/lib/i18n";
import { versionLabel } from "@/lib/status";
import { supabase } from "@/lib/supabase";
import { useTenant } from "@/lib/tenant";
import { Row, today, useRows } from "@/lib/useRows";

type Answers = Record<string, string | boolean>;

export default function FormFillPage() {
  const tenant = useTenant();
  const { t, nameOf } = useI18n();
  const forms = useRows("forms", tenant.id, [{ column: "code" }, { column: "version", ascending: false }]);
  const items = useRows("form_items", tenant.id, [{ column: "sort_order" }]);
  const records = useRows("form_records", tenant.id, [{ column: "created_at", ascending: false }]);
  const equipment = useRows("equipment", tenant.id, [{ column: "code" }]);
  const [formId, setFormId] = useState("");
  const [filledOn, setFilledOn] = useState(today());
  const [equipmentId, setEquipmentId] = useState("");
  const [note, setNote] = useState("");
  const [ans, setAns] = useState<Answers>({});
  const [corrects, setCorrects] = useState<Row | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [ok, setOk] = useState("");
  const [users, setUsers] = useState<Record<string, string>>({});
  const loadError = forms.error || items.error || records.error;

  const canFill = ["owner", "admin", "hr", "approver"].includes(tenant.role);
  const active = forms.rows.filter((f) => f.status === "active");
  useEffect(() => {
    if (formId || !active.length) return;
    const code = new URLSearchParams(window.location.search).get("code");
    setFormId((active.find((f) => f.code === code) ?? active[0]).id);
  }, [active, formId]);
  const form = forms.rows.find((f) => f.id === formId);
  const formItems = items.rows.filter((i) => i.form_id === formId).sort((a, b) => a.sort_order - b.sort_order);

  useEffect(() => {
    supabase.rpc("list_tenant_members", { p_tenant_id: tenant.id }).then(({ data }) => {
      const m: Record<string, string> = {};
      for (const r of (data ?? []) as Row[]) m[r.user_id] = r.user_id === tenant.userId ? t("我", "Me") : r.email || String(r.user_id).slice(0, 8);
      setUsers(m);
    });
  }, [tenant.id]);

  function reset() {
    setAns({});
    setNote("");
    setCorrects(null);
    setMsg("");
  }

  function startCorrection(r: Row) {
    setFormId(r.form_id);
    setFilledOn(r.filled_on);
    setEquipmentId(r.equipment_id ?? "");
    setNote("");
    const a: Answers = {};
    for (const [k, v] of Object.entries(r.answers ?? {})) a[k] = typeof v === "boolean" ? v : String(v);
    setAns(a);
    setCorrects(r);
    setMsg("");
    setOk("");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function submit() {
    setMsg("");
    setOk("");
    const values: Record<string, unknown> = {};
    for (const i of formItems) {
      const v = ans[i.id];
      if (i.item_type === "check") values[i.id] = v === true;
      else if (v === undefined || v === "") continue;
      else values[i.id] = i.item_type === "number" ? Number(v) : v;
    }
    setBusy(true);
    const { error } = await supabase.rpc("submit_form_record", {
      p_form_id: formId,
      p_filled_on: filledOn,
      p_equipment: equipmentId || null,
      p_values: values,
      p_note: note.trim() || null,
      p_corrects: corrects?.id ?? null,
    });
    setBusy(false);
    if (error) return setMsg(dbErrorMessage(error));
    setOk(corrects ? t("更正已送出（原紀錄保留）。", "Correction submitted (the original is kept).") : t("已送出。", "Submitted."));
    reset();
    await records.reload();
  }

  const grid = useGrid();
  const corrected = new Set(records.rows.filter((r) => r.corrects_record_id).map((r) => r.corrects_record_id));
  const formOf = (id: string) => forms.rows.find((f) => f.id === id);
  const itemsOf = (id: string) => items.rows.filter((i) => i.form_id === id).sort((a, b) => a.sort_order - b.sort_order);
  const eqOf = (id: string | null) => equipment.rows.find((e) => e.id === id);
  const shown = records.rows.slice(0, 50);
  const sortedShown = grid.sortRows(shown, {
    date: (r) => r.filled_on,
    form: (r) => formOf(r.form_id)?.code,
    machine: (r) => eqOf(r.equipment_id)?.code,
    by: (r) => users[r.filled_by],
  });

  return (
    <>
      <h1>{t("填寫表格", "Fill in forms")}</h1>
      <p className="muted">
        {t(
          "只能填寫「使用中」的表格版本。送出後的紀錄不能修改或刪除；填錯請按該筆的「更正」，會新增一筆更正紀錄，原本的紀錄保留並標示為已更正。",
          "Only active form versions can be filled in. Submitted records can't be edited or deleted; to fix a mistake use Correct, which adds a new record and keeps the original, marked as corrected."
        )}
      </p>
      {loadError && <p className="error">{loadError}</p>}
      {ok && <p className="notice">{ok}</p>}

      {active.length === 0 ? (
        <p className="muted">{t("目前沒有使用中的表格。請到「表格」頁建立、核准並啟用。", "No active forms yet. Create, approve and activate one under Forms.")}</p>
      ) : !canFill ? (
        <p className="notice">{t("你的角色只能查看填寫紀錄，不能填寫。", "Your role can view records but not fill in forms.")}</p>
      ) : (
        <div className="card form-grid">
          {corrects && (
            <p className="notice" style={{ gridColumn: "1 / -1" }}>
              {t("正在更正", "Correcting")} {corrects.filled_on} {t("的紀錄。送出後原紀錄會保留。", "record. The original is kept after you submit.")}
            </p>
          )}
          <label>
            {t("表格", "Form")}
            <select value={formId} disabled={!!corrects} onChange={(e) => { setFormId(e.target.value); setAns({}); }}>
              {active.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.code} {nameOf(f)}・{versionLabel(f.version)}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t("填寫日期", "Date")}
            <input type="date" value={filledOn} onChange={(e) => setFilledOn(e.target.value)} />
          </label>
          <label>
            {t("機械（選填）", "Machine (optional)")}
            <select value={equipmentId} onChange={(e) => setEquipmentId(e.target.value)}>
              <option value="">—</option>
              {equipment.rows.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.code} {nameOf(e)}
                </option>
              ))}
            </select>
          </label>
          {form && <p className="muted" style={{ gridColumn: "1 / -1" }}>{t("填寫頻率：", "Frequency: ")}{frequencyLabel(form.frequency)}</p>}
          {formItems.map((i) => (
            <label key={i.id} className={i.item_type === "check" ? "check" : ""}>
              {i.item_type === "check" ? (
                <>
                  <input type="checkbox" checked={ans[i.id] === true} onChange={(e) => setAns({ ...ans, [i.id]: e.target.checked })} /> {nameOf(i, "label")}
                  {i.required && " *"}
                </>
              ) : (
                <>
                  {nameOf(i, "label")}
                  {i.required && " *"}
                  {i.item_type === "number" && i.unit ? `（${i.unit}）` : ""}
                  {i.item_type === "select" ? (
                    <select value={String(ans[i.id] ?? "")} onChange={(e) => setAns({ ...ans, [i.id]: e.target.value })}>
                      <option value="">—</option>
                      {(i.options ?? []).map((o: string) => (
                        <option key={o} value={o}>
                          {o}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type={i.item_type === "number" ? "number" : "text"}
                      step="any"
                      min={i.min_value ?? undefined}
                      max={i.max_value ?? undefined}
                      value={String(ans[i.id] ?? "")}
                      onChange={(e) => setAns({ ...ans, [i.id]: e.target.value })}
                    />
                  )}
                </>
              )}
            </label>
          ))}
          <label style={{ gridColumn: "1 / -1" }}>
            {corrects ? t("更正原因", "Reason for correction") : t("備註", "Note")}
            <input value={note} onChange={(e) => setNote(e.target.value)} />
          </label>
          {msg && <p className="error" style={{ gridColumn: "1 / -1" }}>{msg}</p>}
          <div className="actions" style={{ gridColumn: "1 / -1" }}>
            <button className="primary" disabled={busy || !formId} onClick={submit}>
              {corrects ? t("送出更正", "Submit correction") : t("送出", "Submit")}
            </button>
            {corrects && <button onClick={reset}>{t("取消更正", "Cancel correction")}</button>}
          </div>
        </div>
      )}

      <h2 style={{ marginTop: 28 }}>{t("填寫紀錄（最近 50 筆）", "Records (latest 50)")}</h2>
      <GridTable grid={grid}>
        <thead>
          <tr>
            <GridTh grid={grid} id="date">{t("日期", "Date")}</GridTh>
            <GridTh grid={grid} id="form">{t("表格", "Form")}</GridTh>
            <GridTh grid={grid} id="machine" size="min">{t("機械", "Machine")}</GridTh>
            <GridTh grid={grid} id="answers" sortable={false}>{t("內容", "Answers")}</GridTh>
            <GridTh grid={grid} id="by" size="auto">{t("填寫人", "By")}</GridTh>
            <GridTh grid={grid} id="__actions" sortable={false} resizable={false} />
          </tr>
        </thead>
        <tbody>
          {shown.length === 0 && (
            <tr>
              <td colSpan={6} className="muted">
                {t("還沒有填寫紀錄。", "No records yet.")}
              </td>
            </tr>
          )}
          {sortedShown.map((r) => {
            const f = formOf(r.form_id);
            const e = eqOf(r.equipment_id);
            return (
              <tr key={r.id} className={corrected.has(r.id) ? "inactive" : ""}>
                <td>{r.filled_on}</td>
                <td>
                  {f ? `${f.code} ${nameOf(f)}` : "?"}
                  {f && <div className="muted">{versionLabel(f.version)}</div>}
                </td>
                <td>{e ? e.code : "—"}</td>
                <td>
                  {itemsOf(r.form_id).map((i) => (
                    <div key={i.id}>
                      <span className="muted">{nameOf(i, "label")}：</span>
                      {answerText(i, (r.answers ?? {})[i.id])}
                    </div>
                  ))}
                  {r.note && <div className="muted">{t("備註：", "Note: ")}{r.note}</div>}
                  {r.corrects_record_id && <span className="badge info">{t("更正紀錄", "Correction")}</span>}
                  {corrected.has(r.id) && <span className="badge warn">{t("已被更正", "Corrected")}</span>}
                </td>
                <td>{users[r.filled_by] ?? "—"}</td>
                <td className="actions">
                  {canFill && !corrected.has(r.id) && f?.status === "active" && <button onClick={() => startCorrection(r)}>{t("更正", "Correct")}</button>}
                </td>
              </tr>
            );
          })}
        </tbody>
      </GridTable>
    </>
  );
}
