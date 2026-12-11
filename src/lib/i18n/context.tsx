"use client";

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import {
  DEFAULT_LOCALE,
  LOCALE_COOKIE,
  htmlLang,
  translate,
  translateMessage,
  type Locale,
  type MessageVars,
} from "./translate";

interface I18nValue {
  locale: Locale;
  setLocale(locale: Locale): void;
  /** Translate English source text. */
  t(text: string, vars?: MessageVars): string;
  /** Translate an English runtime message (errors from services). */
  tm(message: string): string;
}

const I18nContext = createContext<I18nValue>({
  locale: DEFAULT_LOCALE,
  setLocale: () => {},
  t: (text, vars) => translate(DEFAULT_LOCALE, text, vars),
  tm: (message) => message,
});

export function I18nProvider({
  initialLocale,
  children,
}: {
  initialLocale: Locale;
  children: ReactNode;
}) {
  const [locale, setState] = useState<Locale>(initialLocale);
  const setLocale = useCallback((next: Locale) => {
    setState(next);
    document.cookie = `${LOCALE_COOKIE}=${next}; path=/; max-age=31536000; samesite=lax`;
    document.documentElement.lang = htmlLang(next);
  }, []);
  const value = useMemo<I18nValue>(
    () => ({
      locale,
      setLocale,
      t: (text, vars) => translate(locale, text, vars),
      tm: (message) => translateMessage(locale, message),
    }),
    [locale, setLocale],
  );
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n() {
  return useContext(I18nContext);
}
