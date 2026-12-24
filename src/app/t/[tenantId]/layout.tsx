"use client";

import Link from "next/link";
import { useParams, usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { dbErrorMessage } from "@/lib/errors";
import { LangToggle, useI18n } from "@/lib/i18n";
import { MemberRole, ROLE_LABELS, TenantContext, TenantInfo, rolePermissions } from "@/lib/tenant";

const TABS = [
  { href: "", zh: "總覽", en: "Overview" },
  { href: "/departments", zh: "部門", en: "Departments" },
  { href: "/processes", zh: "製程", en: "Processes" },
  { href: "/job-titles", zh: "職稱", en: "Job titles" },
  { href: "/job-grades", zh: "職級", en: "Job grades" },
  { href: "/positions", zh: "職位", en: "Positions" },
  { href: "/employees", zh: "員工與任職", en: "Employees" },
  { href: "/equipment", zh: "機械設備", en: "Equipment" },
  { href: "/work-cells", zh: "作業單元", en: "Work cells" },
  { href: "/shifts", zh: "班制與班表", en: "Shifts" },
  { href: "/power", zh: "電費與面積", en: "Power & area" },
  { href: "/org", zh: "組織圖", en: "Org chart" },
  { href: "/org-cards", zh: "組織卡片圖", en: "Org cards" },
  { href: "/headcount", zh: "部門人數圖", en: "Headcount" },
  { href: "/process-owners", zh: "製程負責人", en: "Process owners" },
  { href: "/competencies", zh: "能力", en: "Competencies" },
  { href: "/responsibilities", zh: "職責", en: "Responsibilities" },
  { href: "/forms", zh: "表格", en: "Forms" },
  { href: "/form-fill", zh: "填寫表格", en: "Fill in" },
  { href: "/duty-tree", zh: "職責樹", en: "Duty tree" },
  { href: "/kpis", zh: "KPI", en: "KPIs" },
  { href: "/policies", zh: "制度變數", en: "Policies" },
  { href: "/approvals", zh: "核准紀錄", en: "Approvals" },
  { href: "/members", zh: "成員", en: "Members" },
  { href: "/governance", zh: "制度檢查", en: "Checks" },
];

export default function TenantLayout({ children }: { children: React.ReactNode }) {
  const { tenantId } = useParams<{ tenantId: string }>();
  const pathname = usePathname();
  const router = useRouter();
  const [tenant, setTenant] = useState<TenantInfo | null>(null);
  const [error, setError] = useState("");
  const { t, nameOf } = useI18n();

  useEffect(() => {
    (async () => {
      const { data: s } = await supabase.auth.getSession();
      const uid = s.session?.user.id;
      if (!uid) return router.replace("/");
      const [t, m] = await Promise.all([
        supabase.from("tenants").select("*").eq("id", tenantId).maybeSingle(),
        supabase.from("tenant_members").select("role").eq("tenant_id", tenantId).eq("user_id", uid).maybeSingle(),
      ]);
      if (t.error || m.error) return setError(dbErrorMessage(t.error ?? m.error));
      if (!t.data || !m.data) return setError("not_member");
      const role = m.data.role as MemberRole;
      setTenant({ ...t.data, role, userId: uid, ...rolePermissions(role) });
    })();
  }, [tenantId, router]);

  if (error)
    return (
      <main className="narrow">
        <p className="error">
          {error === "not_member" ? t("找不到這家公司，或你不是這家公司的成員。", "Company not found, or you're not a member.") : error}
        </p>
        <Link href="/">{t("← 回到公司列表", "← Back to companies")}</Link>
      </main>
    );
  if (!tenant) return <main className="narrow muted">{t("載入中…", "Loading…")}</main>;

  const base = `/t/${tenantId}`;
  return (
    <TenantContext.Provider value={tenant}>
      <header className="topbar">
        <div className="inner">
          <div className="row">
            <div>
              <Link href="/">{t("公司列表", "Companies")}</Link> {t("／", "/")} <b>{nameOf(tenant)}</b>{" "}
              <span className="badge info">{t(...ROLE_LABELS[tenant.role])}</span>
              {!tenant.canEdit && <span className="muted">{t("（唯讀）", " (read-only)")}</span>}
            </div>
            <span>
            <LangToggle />{" "}
            <button
              onClick={async () => {
                await supabase.auth.signOut();
                router.replace("/");
              }}
            >
              {t("登出", "Sign out")}
            </button>
            </span>
          </div>
          <nav className="tabs">
            {TABS.map((tab) => {
              const href = base + tab.href;
              const active = tab.href === "" ? pathname === base : pathname.startsWith(href);
              return (
                <Link key={tab.href} href={href} className={active ? "active" : ""}>
                  {t(tab.zh, tab.en)}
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
