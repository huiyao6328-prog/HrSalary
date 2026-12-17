"use client";

import { useEffect, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabase";

type Tenant = { id: string; name: string; slug: string };

export default function Home() {
  const [session, setSession] = useState<Session | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [tenants, setTenants] = useState<Tenant[]>([]);
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [msg, setMsg] = useState("");

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);

  async function loadTenants() {
    const { data, error } = await supabase.from("tenants").select("id,name,slug").order("created_at");
    if (error) setMsg(error.message);
    else setTenants(data ?? []);
  }

  useEffect(() => {
    if (session) loadTenants();
  }, [session]);

  async function signIn() {
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    setMsg(error ? error.message : "");
  }

  async function signUp() {
    const { error } = await supabase.auth.signUp({ email, password });
    setMsg(error ? error.message : "註冊成功，請登入（若啟用信箱驗證，請先到信箱確認）。");
  }

  async function createTenant() {
    const { error } = await supabase.rpc("create_tenant", {
      p_name: name,
      p_slug: slug,
      p_template_code: "printing_packaging",
    });
    if (error) setMsg(error.message);
    else {
      setName("");
      setSlug("");
      setMsg("");
      loadTenants();
    }
  }

  if (!session) {
    return (
      <main>
        <h1>HrSalary 登入</h1>
        <p>
          <input placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </p>
        <p>
          <input type="password" placeholder="密碼" value={password} onChange={(e) => setPassword(e.target.value)} />
        </p>
        <button onClick={signIn}>登入</button> <button onClick={signUp}>註冊</button>
        <p style={{ color: "crimson" }}>{msg}</p>
      </main>
    );
  }

  return (
    <main>
      <h1>我的公司</h1>
      <button onClick={() => supabase.auth.signOut()}>登出</button>
      <ul>
        {tenants.map((t) => (
          <li key={t.id}>
            {t.name} ({t.slug})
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
      <button onClick={createTenant}>建立（套用印刷包裝模板）</button>
      <p style={{ color: "crimson" }}>{msg}</p>
    </main>
  );
}
