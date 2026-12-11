"use client";
import {
  createContext,
  useContext,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { createLocaleStore, formatDate, formatTime, translate } from "./core";
import type { Locale, Translate } from "./types";
import { translateFeedback } from "./feedback";
import styles from "../student.module.css";
const Context = createContext<{
  locale: Locale;
  setLocale(locale: Locale): void;
} | null>(null);
export function StudentLocaleProvider({ children }: { children: ReactNode }) {
  const [store] = useState(() => {
    let storage: Storage | null = null;
    try {
      if (typeof window !== "undefined") storage = window.localStorage;
    } catch {
      /* Private browsing/storage denial. */
    }
    return createLocaleStore(storage);
  });
  const locale = useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    () => "en" as const,
  );
  return (
    <Context.Provider value={{ locale, setLocale: store.setLocale }}>
      <div lang={locale} className={styles.localeRoot}>
        {children}
      </div>
    </Context.Provider>
  );
}
export function useLocale() {
  const context = useContext(Context);
  if (!context) throw new Error("StudentLocaleProvider is required.");
  const t: Translate = (key, values) => translate(context.locale, key, values);
  return {
    ...context,
    t,
    time: (value: string) => formatTime(value, context.locale),
    date: (value: string) => formatDate(value, context.locale),
    feedback: (message: string) => translateFeedback(message, context.locale),
  };
}
export function LocaleSwitcher() {
  const { locale, setLocale, t } = useLocale();
  return (
    <div
      className={styles.languageSwitch}
      role="group"
      aria-label={t("language.label")}
    >
      <button
        type="button"
        lang="en"
        aria-label="English"
        aria-pressed={locale === "en"}
        onClick={() => setLocale("en")}
      >
        EN
      </button>
      <button
        type="button"
        lang="zh-CN"
        aria-label="简体中文"
        aria-pressed={locale === "zh-CN"}
        onClick={() => setLocale("zh-CN")}
      >
        中文
      </button>
    </div>
  );
}
