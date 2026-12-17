"use client";

import { useEffect, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import { dbErrorMessage } from "@/lib/errors";

type Tenant = { id: string; name: string; slug: string };

const SLUG_PATTERN = /^[a-z0-9][a-z0-9-]{0,38}[a-z0-9]$/;


export default function Home() {
  const [session, setSession] = useState<Session | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [tenants, setTenants] = useState<Tenant[]>([]);
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);

  async function loadTenants() {
    const { data, error } = await supabase.from("tenants").select("id,name,slug").order("created_at");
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
    setMsg(error ? dbErrorMessage(error) : "註冊成功，請登入（若啟用信箱驗證，請先到信箱確認）。");
  }

  async function createTenant() {
    const trimmedName = name.trim();
    const trimmedSlug = slug.trim();
    if (!trimmedName) return setMsg("請輸入公司名稱。");
    if (!SLUG_PATTERN.test(trimmedSlug))
      return setMsg("代碼只能用英文小寫、數字和連字號（-），長度 2–40，且開頭與結尾不能是連字號。");
    setBusy(true);
    const { error } = await supabase.rpc("create_tenant", {
      p_name: trimmedName,
      p_slug: trimmedSlug,
      p_template_code: "printing_packaging",
    });
    setBusy(false);
    if (error) setMsg(dbErrorMessage(error));
    else {
      setName("");
      setSlug("");
      setMsg("");
      loadTenants();
    }
  }

  if (!session) {
    return (
      <main className="narrow">
        <h1>HrSalary 登入</h1>
        <p>
          <input placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </p>
        <p>
          <input type="password" placeholder="密碼" value={password} onChange={(e) => setPassword(e.target.value)} />
        </p>
        <button onClick={signIn}>登入</button> <button onClick={signUp}>註冊</button>
        {msg && <p className="error">{msg}</p>}
      </main>
    );
  }

  return (
    <main className="narrow">
      <h1>我的公司</h1>
      <button onClick={() => supabase.auth.signOut()}>登出</button>
      <ul className="plain">
        {tenants.length === 0 && <li className="muted">你還沒有加入任何公司。</li>}
        {tenants.map((t) => (
          <li key={t.id}>
            <Link href={`/t/${t.id}`}>{t.name}</Link> <span className="muted">({t.slug})</span>
          </li>
        ))}
      </ul>
      <h2>建立新公司</h2>
      <p>
        <input placeholder="公司名稱" value={name} onChange={(e) => setName(e.target.value)} />
      </p>
      <p>
        <input placeholder="代碼（英文小寫，例如 koufu）" value={slug} onChange={(e) => setSlug(e.target.value)} />
      </p>
      <button onClick={createTenant} disabled={busy}>
        {busy ? "建立中…" : "建立（套用印刷包裝模板）"}
      </button>
      {msg && <p className="error">{msg}</p>}
    </main>
  );
}
