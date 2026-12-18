"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";

export type Lang = "zh" | "en";

const STORAGE_KEY = "hrsalary.lang";

// 非 React 的程式（例如錯誤訊息翻譯）讀取目前語言用。由 I18nProvider 維護。
let currentLang: Lang = "zh";
export const getLang = () => currentLang;

/** 依目前語言回傳中文或英文；給非元件程式使用 */
export const tr = (zh: string, en: string) => (currentLang === "en" ? en : zh);

/** 非元件程式用的資料名稱：英文模式優先用 `${key}_en` */
export function localName(row: Record<string, any> | null | undefined, key = "name"): string {
  if (!row) return "";
  const en = row[`${key}_en`];
  return currentLang === "en" && typeof en === "string" && en.trim() ? en : row[key] ?? "";
}

type Ctx = { lang: Lang; setLang: (l: Lang) => void };
const I18nContext = createContext<Ctx>({ lang: "zh", setLang: () => {} });

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<Lang>("zh");

  useEffect(() => {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (saved === "en" || saved === "zh") {
      currentLang = saved;
      setLangState(saved);
    }
  }, []);

  useEffect(() => {
    document.documentElement.lang = lang === "en" ? "en" : "zh-Hant";
  }, [lang]);

  const setLang = useCallback((l: Lang) => {
    currentLang = l;
    window.localStorage.setItem(STORAGE_KEY, l);
    setLangState(l);
  }, []);

  return <I18nContext.Provider value={{ lang, setLang }}>{children}</I18nContext.Provider>;
}

export function useI18n() {
  const { lang, setLang } = useContext(I18nContext);
  const t = useCallback((zh: string, en: string) => (lang === "en" ? en : zh), [lang]);
  /**
   * 資料的顯示名稱：英文模式優先用 name_en，沒有就退回 name。
   * 資料庫加上 name_en 欄位之前，英文模式也會顯示原本的 name。
   */
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const nameOf = useCallback((row: Record<string, any> | null | undefined, key = "name") => localName(row, key), [lang]);
  return { lang, setLang, t, nameOf };
}

export function LangToggle() {
  const { lang, setLang } = useI18n();
  return (
    <button onClick={() => setLang(lang === "en" ? "zh" : "en")} title={lang === "en" ? "切換為中文" : "Switch to English"}>
      {lang === "en" ? "中文" : "English"}
    </button>
  );
}
