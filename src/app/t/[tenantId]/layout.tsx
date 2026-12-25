"use client";

import Link from "next/link";
import { useParams, usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { dbErrorMessage } from "@/lib/errors";
import { LangToggle, useI18n } from "@/lib/i18n";
import { ThemeToggle } from "@/lib/theme";
import { MemberRole, ROLE_LABELS, TenantContext, TenantInfo, rolePermissions } from "@/lib/tenant";

type Tab = { href: string; zh: string; en: string };
type Group = { zh: string; en: string; tabs: Tab[] };

const GROUPS: Group[] = [
  { zh: "總覽", en: "Overview", tabs: [{ href: "", zh: "總覽", en: "Overview" }] },
  {
    zh: "組織與職務", en: "Organization",
    tabs: [
      { href: "/departments", zh: "部門", en: "Departments" },
      { href: "/processes", zh: "製程", en: "Processes" },
      { href: "/job-titles", zh: "職稱", en: "Job titles" },
      { href: "/job-grades", zh: "職級", en: "Job grades" },
      { href: "/positions", zh: "職位", en: "Positions" },
    ],
  },
  {
    zh: "人員", en: "People",
    tabs: [
      { href: "/employees", zh: "員工與任職", en: "Employees" },
      { href: "/me", zh: "我的資料", en: "My profile" },
      { href: "/leave", zh: "請假與換班", en: "Leave & swaps" },
      { href: "/process-owners", zh: "製程負責人", en: "Process owners" },
    ],
  },
  {
    zh: "組織圖", en: "Charts",
    tabs: [
      { href: "/org", zh: "組織圖", en: "Org chart" },
      { href: "/org-cards", zh: "組織卡片圖", en: "Org cards" },
      { href: "/headcount", zh: "部門人數圖", en: "Headcount" },
      { href: "/duty-tree", zh: "職責樹", en: "Duty tree" },
    ],
  },
  {
    zh: "職責與表格", en: "Duties & forms",
    tabs: [
      { href: "/responsibilities", zh: "職責", en: "Responsibilities" },
      { href: "/forms", zh: "表格", en: "Forms" },
      { href: "/form-fill", zh: "填寫表格", en: "Fill in" },
    ],
  },
  {
    zh: "生產資源", en: "Production",
    tabs: [
      { href: "/equipment", zh: "機械設備", en: "Equipment" },
      { href: "/equipment-dashboard", zh: "設備儀表板", en: "Equipment dashboard" },
      { href: "/work-cells", zh: "作業單元", en: "Work cells" },
      { href: "/buildings", zh: "廠房與樓層", en: "Buildings & floors" },
      { href: "/capacity-units", zh: "產能單位", en: "Capacity units" },
      { href: "/shifts", zh: "班制與班表", en: "Shifts" },
      { href: "/power", zh: "電費與面積", en: "Power & area" },
    ],
  },
  {
    zh: "績效與能力", en: "Performance",
    tabs: [
      { href: "/competencies", zh: "能力", en: "Competencies" },
      { href: "/kpis", zh: "KPI", en: "KPIs" },
    ],
  },
  {
    zh: "制度與核准", en: "Rules",
    tabs: [
      { href: "/policies", zh: "制度變數", en: "Policies" },
      { href: "/approvals", zh: "核准紀錄", en: "Approvals" },
      { href: "/governance", zh: "制度檢查", en: "Checks" },
    ],
  },
  { zh: "設定", en: "Settings", tabs: [{ href: "/members", zh: "成員", en: "Members" }] },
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
  const isActive = (tab: Tab) => (tab.href === "" ? pathname === base : pathname === base + tab.href || pathname.startsWith(base + tab.href + "/"));
  const curGroup = GROUPS.find((g) => g.tabs.some(isActive)) ?? GROUPS[0];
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
            <ThemeToggle />{" "}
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
          <nav className="tabs groups" aria-label={t("主要功能", "Main sections")}>
            {GROUPS.map((g) => (
              <Link key={g.zh} href={base + g.tabs[0].href} className={g === curGroup ? "active" : ""}>
                {t(g.zh, g.en)}
              </Link>
            ))}
          </nav>
          {curGroup.tabs.length > 1 && (
            <nav className="tabs sub" aria-label={t("子功能", "Sub sections")}>
              {curGroup.tabs.map((tab) => (
                <Link key={tab.href} href={base + tab.href} className={isActive(tab) ? "active" : ""}>
                  {t(tab.zh, tab.en)}
                </Link>
              ))}
            </nav>
          )}
        </div>
      </header>
      <main className="page">{children}</main>
    </TenantContext.Provider>
  );
}
