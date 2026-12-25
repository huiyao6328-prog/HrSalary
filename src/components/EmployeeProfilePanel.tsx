"use client";

import { useCallback, useEffect, useState } from "react";
import { dbErrorMessage } from "@/lib/errors";
import { useI18n } from "@/lib/i18n";
import { supabase } from "@/lib/supabase";
import { useTenant } from "@/lib/tenant";

const CONTACT: [string, string, string, number][] = [
  ["personal_email", "個人 Email", "Personal email", 22],
  ["mobile", "手機", "Mobile", 13],
  ["phone", "市話", "Phone", 13],
  ["address", "通訊地址", "Mailing address", 30],
  ["emergency_name", "緊急聯絡人", "Emergency contact", 12],
  ["emergency_relation", "關係", "Relation", 8],
  ["emergency_phone", "緊急聯絡電話", "Emergency phone", 13],
];
const PERSONAL: [string, string, string, number][] = [
  ["birth_date", "出生日期", "Birth date", 12],
  ["nationality", "國籍", "Nationality", 10],
  ["registered_address", "戶籍地址", "Registered address", 30],
];
type Rec = Record<string, string | null>;

/** 聯絡資料與個人資料（各自存在 employee_contact／employee_personal，由資料庫 RLS 決定誰讀得到） */
export default function EmployeeProfilePanel({ employeeId }: { employeeId: string }) {
  const tenant = useTenant();
  const { t } = useI18n();
  const [contact, setContact] = useState<Rec | null | undefined>(undefined);
  const [personal, setPersonal] = useState<Rec | null | undefined>(undefined);
  const [edit, setEdit] = useState(false);
  const [form, setForm] = useState<Rec>({});
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const [c, p] = await Promise.all([
      supabase.from("employee_contact").select("*").eq("employee_id", employeeId).eq("tenant_id", tenant.id).maybeSingle(),
      supabase.from("employee_personal").select("*").eq("employee_id", employeeId).eq("tenant_id", tenant.id).maybeSingle(),
    ]);
    if (c.error || p.error) setMsg(dbErrorMessage((c.error ?? p.error)!));
    setContact((c.data as Rec | null) ?? null);
    setPersonal((p.data as Rec | null) ?? null);
  }, [employeeId, tenant.id]);
  useEffect(() => {
    load();
  }, [load]);

  const canWrite = tenant.canEdit;
  const gl = (g: string | null | undefined) => (g === "male" ? t("男", "Male") : g === "female" ? t("女", "Female") : g === "other" ? t("其他", "Other") : "");

  async function save() {
    setBusy(true);
    setMsg("");
    const pick = (cols: string[]) => Object.fromEntries(cols.map((k) => [k, (form[k] ?? "").toString().trim() || null]));
    const c = await supabase
      .from("employee_contact")
      .upsert({ employee_id: employeeId, tenant_id: tenant.id, ...pick(CONTACT.map((x) => x[0])) }, { onConflict: "employee_id" });
    const p = c.error
      ? c
      : await supabase
          .from("employee_personal")
          .upsert({ employee_id: employeeId, tenant_id: tenant.id, ...pick(PERSONAL.map((x) => x[0])), gender: form.gender || null }, { onConflict: "employee_id" });
    setBusy(false);
    if (p.error) return setMsg(dbErrorMessage(p.error));
    setEdit(false);
    await load();
  }

  if (contact === undefined || personal === undefined) return null;
  // 沒有任何一筆可讀，也不是可編輯的角色：什麼都不顯示
  if (!canWrite && !contact && !personal) return null;

  const show = (r: Rec | null, k: string) => (r?.[k] as string) || "—";
  return (
    <div className="card" style={{ margin: "8px 0" }}>
      <b>{t("聯絡與個人資料", "Contact and personal details")}</b>{" "}
      <span className="badge info">
        {canWrite ? t("擁有者、管理者、人資可編輯", "Editable by owner, admin and HR") : personal ? t("本人", "Yours") : t("唯讀：你負責的部門", "Read-only: your department")}
      </span>
      {msg && <p className="error">{msg}</p>}
      {edit ? (
        <>
          <div className="frows">
            <div className="frow">
              {CONTACT.map(([k, zh, en, w]) => (
                <label key={k} style={{ width: `calc(${w}ch + 28px)` }}>
                  <span className="f-label">{t(zh, en)}</span>
                  <input value={form[k] ?? ""} onChange={(e) => setForm({ ...form, [k]: e.target.value })} />
                </label>
              ))}
            </div>
            <div className="frow">
              <label style={{ width: "calc(8ch + 28px)" }}>
                <span className="f-label">{t("性別", "Gender")}</span>
                <select value={form.gender ?? ""} onChange={(e) => setForm({ ...form, gender: e.target.value })}>
                  <option value="">—</option>
                  <option value="male">{t("男", "Male")}</option>
                  <option value="female">{t("女", "Female")}</option>
                  <option value="other">{t("其他", "Other")}</option>
                </select>
              </label>
              {PERSONAL.map(([k, zh, en, w]) => (
                <label key={k} style={{ width: `calc(${w}ch + 28px)` }}>
                  <span className="f-label">{t(zh, en)}</span>
                  <input type={k === "birth_date" ? "date" : "text"} value={form[k] ?? ""} onChange={(e) => setForm({ ...form, [k]: e.target.value })} />
                </label>
              ))}
            </div>
          </div>
          <div className="actions">
            <button className="primary" disabled={busy} onClick={save}>{t("儲存", "Save")}</button>
            <button disabled={busy} onClick={() => setEdit(false)}>{t("取消", "Cancel")}</button>
          </div>
        </>
      ) : (
        <>
          <table>
            <tbody>
              {CONTACT.map(([k, zh, en]) => (
                <tr key={k}><td className="muted" style={{ width: 140 }}>{t(zh, en)}</td><td>{show(contact, k)}</td></tr>
              ))}
              {personal && (
                <>
                  <tr><td className="muted">{t("性別", "Gender")}</td><td>{gl(personal.gender) || "—"}</td></tr>
                  {PERSONAL.map(([k, zh, en]) => (
                    <tr key={k}><td className="muted">{t(zh, en)}</td><td>{show(personal, k)}</td></tr>
                  ))}
                </>
              )}
            </tbody>
          </table>
          {canWrite && (
            <div className="actions">
              <button
                onClick={() => {
                  setForm({ ...(contact ?? {}), ...(personal ?? {}) });
                  setEdit(true);
                }}
              >
                {t("修改", "Edit")}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
