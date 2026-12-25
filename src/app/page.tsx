"use client";

import { useEffect, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import { dbErrorMessage } from "@/lib/errors";
import { ThemeToggle } from "@/lib/theme";
import { LangToggle, useI18n } from "@/lib/i18n";

type Tenant = { id: string; name: string; name_en?: string | null; slug: string };

const SLUG_PATTERN = /^[a-z0-9][a-z0-9-]{0,38}[a-z0-9]$/;


export default function Home() {
  const { t, nameOf } = useI18n();
  const [session, setSession] = useState<Session | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [tenants, setTenants] = useState<Tenant[]>([]);
  const [name, setName] = useState("");
  const [nameEn, setNameEn] = useState("");
  const [slug, setSlug] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);

  async function loadTenants() {
    const { data, error } = await supabase.from("tenants").select("*").order("created_at");
    if (error) setMsg(dbErrorMessage(error));
    else setTenants(data ?? []);
  }

  useEffect(() => {
    if (session) loadTenants();
  }, [session]);

  async function signIn() {
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    setMsg(error ? dbErrorMessage(error) : "");
  }

  async function signUp() {
    const { error } = await supabase.auth.signUp({ email, password });
    setMsg(error ? dbErrorMessage(error) : "");
    setNotice(
      error
        ? ""
        : t("註冊成功，請登入（若啟用信箱驗證，請先到信箱確認）。", "Signed up. Please sign in (confirm your email first if verification is on).")
    );
  }

  async function createTenant() {
    const trimmedName = name.trim();
    const trimmedSlug = slug.trim();
    if (!trimmedName) return setMsg(t("請輸入公司名稱。", "Enter a company name."));
    if (!SLUG_PATTERN.test(trimmedSlug))
      return setMsg(
        t(
          "代碼只能用英文小寫、數字和連字號（-），長度 2–40，且開頭與結尾不能是連字號。",
          "Code may use lowercase letters, digits and hyphens, 2–40 characters, not starting or ending with a hyphen."
        )
      );
    setBusy(true);
    const { error } = await supabase.rpc("create_tenant", {
      p_name: trimmedName,
      p_slug: trimmedSlug,
      p_template_code: "printing_packaging",
      p_name_en: nameEn.trim() || null,
    });
    setBusy(false);
    if (error) setMsg(dbErrorMessage(error));
    else {
      setName("");
      setNameEn("");
      setSlug("");
      setMsg("");
      loadTenants();
    }
  }

  if (!session) {
    return (
      <main className="narrow">
        <div className="toolbar" style={{ justifyContent: "space-between" }}>
          <h1>{t("HrSalary 登入", "Sign in to HrSalary")}</h1>
          <ThemeToggle /> <LangToggle />
        </div>
        <p>
          <input placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </p>
        <p>
          <input type="password" placeholder={t("密碼", "Password")} value={password} onChange={(e) => setPassword(e.target.value)} />
        </p>
        <button onClick={signIn}>{t("登入", "Sign in")}</button> <button onClick={signUp}>{t("註冊", "Sign up")}</button>
        {notice && <p className="notice">{notice}</p>}
        {msg && <p className="error">{msg}</p>}
      </main>
    );
  }

  return (
    <main className="narrow">
      <div className="toolbar" style={{ justifyContent: "space-between" }}>
        <h1>{t("我的公司", "My companies")}</h1>
        <span>
          <ThemeToggle /> <LangToggle /> <button onClick={() => supabase.auth.signOut()}>{t("登出", "Sign out")}</button>
        </span>
      </div>
      <ul className="plain">
        {tenants.length === 0 && <li className="muted">{t("你還沒有加入任何公司。", "You haven't joined any company yet.")}</li>}
        {tenants.map((tn) => (
          <li key={tn.id}>
            <Link href={`/t/${tn.id}`}>{nameOf(tn)}</Link> <span className="muted">({tn.slug})</span>
          </li>
        ))}
      </ul>
      <h2>{t("建立新公司", "Create a company")}</h2>
      <p>
        <input placeholder={t("公司名稱", "Company name")} value={name} onChange={(e) => setName(e.target.value)} />
      </p>
      <p>
        <input placeholder={t("英文名稱（選填）", "English name (optional)")} value={nameEn} onChange={(e) => setNameEn(e.target.value)} />
      </p>
      <p>
        <input placeholder={t("代碼（英文小寫，例如 koufu）", "Code (lowercase, e.g. koufu)")} value={slug} onChange={(e) => setSlug(e.target.value)} />
      </p>
      <button onClick={createTenant} disabled={busy}>
        {busy ? t("建立中…", "Creating…") : t("建立（套用印刷包裝模板）", "Create (printing & packaging template)")}
      </button>
      {msg && <p className="error">{msg}</p>}
    </main>
  );
}
