import "./globals.css";
import { I18nProvider } from "@/lib/i18n";

export const metadata = { title: "HrSalary" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-Hant" suppressHydrationWarning>
      <head>
        {/* 開頁前先套用上次選的風格，避免閃一下預設色 */}
        <script dangerouslySetInnerHTML={{ __html: `try{var t=localStorage.getItem("hr-theme");if(t&&t!=="green")document.documentElement.setAttribute("data-theme",t)}catch(e){}` }} />
      </head>
      <body>
        <I18nProvider>{children}</I18nProvider>
      </body>
    </html>
  );
}
