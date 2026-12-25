"use client";

import { useEffect, useState } from "react";
import { useI18n } from "@/lib/i18n";

/** 風格：顏色、字型大小、圓角、疏密一起換。定義在 globals.css 的 :root[data-theme=...]。 */
export const THEMES = [
  { id: "green", zh: "標準綠", en: "Standard green" },
  { id: "blue", zh: "簡潔藍（緊湊）", en: "Clean blue (compact)" },
  { id: "graphite", zh: "專業灰（小字、直角）", en: "Graphite (small, sharp)" },
  { id: "soft", zh: "柔和青（大字、圓角）", en: "Soft teal (large, round)" },
  { id: "dark", zh: "深色", en: "Dark" },
] as const;

export const THEME_KEY = "hr-theme";
export type ThemeId = (typeof THEMES)[number]["id"];

export function applyTheme(id: string) {
  const ok = THEMES.some((x) => x.id === id) ? id : "green";
  if (ok === "green") document.documentElement.removeAttribute("data-theme");
  else document.documentElement.setAttribute("data-theme", ok);
}

export function ThemeToggle() {
  const { t } = useI18n();
  const [id, setId] = useState<string>("green");
  useEffect(() => {
    try {
      setId(localStorage.getItem(THEME_KEY) || "green");
    } catch {}
  }, []);
  return (
    <select
      className="theme-select"
      aria-label={t("風格", "Theme")}
      title={t("切換整體風格", "Change the overall look")}
      value={id}
      onChange={(e) => {
        setId(e.target.value);
        applyTheme(e.target.value);
        try {
          localStorage.setItem(THEME_KEY, e.target.value);
        } catch {}
      }}
    >
      {THEMES.map((x) => (
        <option key={x.id} value={x.id}>
          {t("風格：", "Theme: ")}
          {t(x.zh, x.en)}
        </option>
      ))}
    </select>
  );
}
