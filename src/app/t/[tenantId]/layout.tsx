"use client";

import Link from "next/link";
import { useParams, usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { dbErrorMessage } from "@/lib/errors";
import { MemberRole, ROLE_LABELS, TenantContext, TenantInfo, rolePermissions } from "@/lib/tenant";

const TABS = [
  { href: "", label: "總覽" },
  { href: "/departments", label: "部門" },
  { href: "/processes", label: "製程" },
  { href: "/job-titles", label: "職稱" },
  { href: "/job-grades", label: "職級" },
  { href: "/positions", label: "職位" },
  { href: "/employees", label: "員工與任職" },
  { href: "/process-owners", label: "製程負責人" },
];

export default function TenantLayout({ children }: { children: React.ReactNode }) {
  const { tenantId } = useParams<{ tenantId: string }>();
  const pathname = usePathname();
  const router = useRouter();
  const [tenant, setTenant] = useState<TenantInfo | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    (async () => {
      const { data: s } = await supabase.auth.getSession();
      const uid = s.session?.user.id;
      if (!uid) return router.replace("/");
      const [t, m] = await Promise.all([
        supabase.from("tenants").select("id,name,slug").eq("id", tenantId).maybeSingle(),
        supabase.from("tenant_members").select("role").eq("tenant_id", tenantId).eq("user_id", uid).maybeSingle(),
      ]);
      if (t.error || m.error) return setError(dbErrorMessage(t.error ?? m.error));
      if (!t.data || !m.data) return setError("找不到這家公司，或你不是這家公司的成員。");
      const role = m.data.role as MemberRole;
      setTenant({ ...t.data, role, ...rolePermissions(role) });
    })();
  }, [tenantId, router]);

  if (error)
    return (
      <main className="narrow">
        <p className="error">{error}</p>
        <Link href="/">← 回到公司列表</Link>
      </main>
    );
  if (!tenant) return <main className="narrow muted">載入中…</main>;

  const base = `/t/${tenantId}`;
  return (
    <TenantContext.Provider value={tenant}>
      <header className="topbar">
        <div className="inner">
          <div className="row">
            <div>
              <Link href="/">公司列表</Link> ／ <b>{tenant.name}</b>{" "}
              <span className="badge info">{ROLE_LABELS[tenant.role]}</span>
              {!tenant.canEdit && <span className="muted">（唯讀）</span>}
            </div>
            <button
              onClick={async () => {
                await supabase.auth.signOut();
                router.replace("/");
              }}
            >
              登出
            </button>
          </div>
          <nav className="tabs">
            {TABS.map((t) => {
              const href = base + t.href;
              const active = t.href === "" ? pathname === base : pathname.startsWith(href);
              return (
                <Link key={t.href} href={href} className={active ? "active" : ""}>
                  {t.label}
                </Link>
              );
            })}
          </nav>
        </div>
      </header>
      <main className="page">{children}</main>
    </TenantContext.Provider>
  );
}
