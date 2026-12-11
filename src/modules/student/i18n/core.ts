import { en } from "./en";
import { zhCN } from "./zh-CN";
import type { Catalog, Locale, MessageKey, Parameters } from "./types";
export const catalogs: Record<Locale, Catalog> = { en, "zh-CN": zhCN };
export const LOCALE_KEY = "parcelflow.student.locale.v1";
export function translate(
  locale: Locale,
  key: MessageKey,
  values: Parameters = {},
) {
  const message = catalogs[locale][key];
  const template =
    typeof message === "string"
      ? message
      : message[
          new Intl.PluralRules(locale).select(Number(values.count)) === "one"
            ? "one"
            : "other"
        ];
  return template.replace(/\{(\w+)\}/g, (_, parameter: string) => {
    if (!(parameter in values))
      throw new Error(`Missing translation parameter: ${key}.${parameter}`);
    return typeof values[parameter] === "number"
      ? new Intl.NumberFormat(locale).format(values[parameter])
      : values[parameter];
  });
}
export function formatTime(value: string, locale: Locale) {
  return new Intl.DateTimeFormat(locale, {
    timeZone: "Asia/Kuala_Lumpur",
    hour: "numeric",
    minute: "2-digit",
    hour12: locale === "en",
  }).format(new Date(value));
}
export function formatDate(value: string, locale: Locale) {
  return new Intl.DateTimeFormat(locale, {
    timeZone: "Asia/Kuala_Lumpur",
    year: "numeric",
    month: "short",
    day: "numeric",
  }).format(new Date(`${value}T12:00:00+08:00`));
}
export function createLocaleStore(
  storage: Pick<Storage, "getItem" | "setItem"> | null,
) {
  let locale: Locale = "en";
  try {
    if (storage?.getItem(LOCALE_KEY) === "zh-CN") locale = "zh-CN";
  } catch {
    /* Current-session switching still works. */
  }
  const listeners = new Set<() => void>();
  return {
    getSnapshot: () => locale,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    setLocale(next: Locale) {
      if (locale === next) return;
      locale = next;
      try {
        storage?.setItem(LOCALE_KEY, next);
      } catch {
        /* Non-secret preference only; retain memory. */
      }
      listeners.forEach((listener) => listener());
    },
  };
}

export function isMessageKey(value: string): value is MessageKey {
  return Object.hasOwn(en, value);
}
