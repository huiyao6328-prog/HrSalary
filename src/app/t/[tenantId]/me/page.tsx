"use client";

import { useEffect, useState } from "react";
import { dbErrorMessage } from "@/lib/errors";
import { useI18n } from "@/lib/i18n";
import { supabase } from "@/lib/supabase";
import { useTenant } from "@/lib/tenant";
import { Row } from "@/lib/useRows";

const FIELDS: { key: string; zh: string; en: string; w: number }[] = [
  { key: "personal_email", zh: "個人 Email", en: "Personal email", w: 24 },
  { key: "mobile", zh: "手機", en: "Mobile", w: 14 },
  { key: "phone", zh: "市話", en: "Phone", w: 14 },
  { key: "address", zh: "通訊地址", en: "Mailing address", w: 36 },
  { key: "registered_address", zh: "戶籍地址", en: "Registered address", w: 36 },
  { key: "emergency_name", zh: "緊急聯絡人", en: "Emergency contact", w: 14 },
  { key: "emergency_relation", zh: "關係", en: "Relation", w: 8 },
  { key: "emergency_phone", zh: "緊急聯絡電話", en: "Emergency phone", w: 14 },
];

/** 我的資料：員工本人只能改自己的聯絡資料，其餘欄位唯讀（資料庫函式也只收這幾個欄位） */
export default function MyProfilePage() {
  const tenant = useTenant();
  const { t } = useI18n();
  const [emp, setEmp] = useState<Row | null | undefined>(undefined);
  const [form, setForm] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState("");
  const [ok, setOk] = useState(false);
  const [busy, setBusy] = useState(false);

  async function load() {
    const { data, error } = await supabase.from("employees").select("*").eq("tenant_id", tenant.id).eq("user_id", tenant.userId).maybeSingle();
    if (error) {
      setMsg(dbErrorMessage(error));
      return setEmp(null);
    }
    setEmp((data as Row | null) ?? null);
    const f: Record<string, string> = {};
    let c: Row | null = null;
    if (data) {
      const r = await supabase.from("employee_contact").select("*").eq("employee_id", (data as Row).id).maybeSingle();
      if (r.error) setMsg(dbErrorMessage(r.error));
      c = (r.data as Row | null) ?? null;
    }
    for (const x of FIELDS) f[x.key] = (c?.[x.key] as string) ?? "";
    setForm(f);
  }
  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tenant.id, tenant.userId]);

  async function save() {
    setBusy(true);
    setMsg("");
    setOk(false);
    const { error } = await supabase.rpc("update_my_contact", { p_tenant: tenant.id, p_fields: form });
    setBusy(false);
    if (error) return setMsg(dbErrorMessage(error));
    setOk(true);
    await load();
  }

  if (emp === undefined) return <p className="muted">{t("載入中…", "Loading…")}</p>;

  return (
    <>
      <h1>{t("我的資料", "My profile")}</h1>
      {!emp ? (
        <p className="muted">
          {t(
            "你的登入帳號還沒有對應到員工。請擁有者或管理員到「設定 → 成員」的「成員進階設定」把帳號對應到你的員工資料。",
            "Your account is not linked to an employee yet. An owner or admin can link it under Settings → Members → Member links."
          )}
        </p>
      ) : (
        <>
          <p className="muted">
            {t(
              "姓名、部門、職位、到職日等由人資維護。你只能修改下面的聯絡資料。",
              "Name, department, position and hire date are maintained by HR. You can only change the contact details below."
            )}
          </p>
          <div className="card">
            <p>
              <b>{emp.employee_no} {emp.full_name}</b>
              {emp.english_name ? <span className="muted"> · {emp.english_name}</span> : null}
              {emp.hire_date ? <span className="muted"> · {t("到職", "Hired")} {emp.hire_date}</span> : null}
            </p>
            <div className="frows">
              <div className="frow">
                {FIELDS.map((f) => (
                  <label key={f.key} style={{ width: `calc(${f.w}ch + 28px)` }}>
                    <span className="f-label">{t(f.zh, f.en)}</span>
                    <input value={form[f.key] ?? ""} onChange={(e) => setForm({ ...form, [f.key]: e.target.value })} />
                  </label>
                ))}
              </div>
            </div>
            {msg && <p className="error">{msg}</p>}
            {ok && <p className="muted">{t("已儲存。", "Saved.")}</p>}
            <div className="actions">
              <button className="primary" disabled={busy} onClick={save}>{t("儲存", "Save")}</button>
            </div>
          </div>
        </>
      )}
    </>
  );
}
