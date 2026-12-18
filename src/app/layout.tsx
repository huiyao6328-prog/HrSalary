import "./globals.css";
import { I18nProvider } from "@/lib/i18n";

export const metadata = { title: "HrSalary" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-Hant">
      <body>
        <I18nProvider>{children}</I18nProvider>
      </body>
    </html>
  );
}
