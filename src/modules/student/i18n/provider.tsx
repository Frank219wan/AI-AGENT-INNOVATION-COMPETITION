"use client";
import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { createLocaleStore, formatDate, formatTime, translate } from "./core";
import type { Locale, Translate } from "./types";
import { translateFeedback } from "./feedback";
import { useI18n } from "@/lib/i18n/context";
import { LOCALE_COOKIE } from "@/lib/i18n/translate";
import { DEFAULT_HOURS } from "../utilities/time";
import type { StationHours } from "../types";
import styles from "../student.module.css";
const Context = createContext<{
  locale: Locale;
  setLocale(locale: Locale): void;
} | null>(null);
export function StudentLocaleProvider({ children }: { children: ReactNode }) {
  const { locale: sharedLocale, setLocale: setSharedLocale } = useI18n();
  const [store] = useState(() => {
    let storage: Storage | null = null;
    try {
      if (typeof window !== "undefined") storage = window.localStorage;
    } catch {
      /* Private browsing/storage denial. */
    }
    return createLocaleStore(storage);
  });
  // The team cookie/context is authoritative. Migrate a pre-integration student
  // preference only when no team preference exists, without remounting runtime.
  useEffect(() => {
    if (
      !document.cookie
        .split(";")
        .some((part) => part.trim().startsWith(`${LOCALE_COOKIE}=`))
    )
      setSharedLocale(store.getSnapshot() === "zh-CN" ? "zh" : "en");
  }, [setSharedLocale, store]);
  const locale: Locale = sharedLocale === "zh" ? "zh-CN" : "en";
  function setLocale(next: Locale) {
    store.setLocale(next);
    setSharedLocale(next === "zh-CN" ? "zh" : "en");
  }
  return (
    <Context.Provider value={{ locale, setLocale }}>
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
  const clock = (value: string) =>
    formatTime(`2026-01-01T${value}:00+08:00`, context.locale);
  return {
    ...context,
    t,
    time: (value: string) => formatTime(value, context.locale),
    date: (value: string) => formatDate(value, context.locale),
    feedback: (message: string) => translateFeedback(message, context.locale),
    clock,
    hours: (value: StationHours = DEFAULT_HOURS) =>
      `${clock(value.opens)}–${clock(value.closes)}`,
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
