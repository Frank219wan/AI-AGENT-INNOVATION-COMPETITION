import { zh, zhPatterns } from "./zh";

export type Locale = "en" | "zh";
export const LOCALES: readonly Locale[] = ["en", "zh"];
export const DEFAULT_LOCALE: Locale = "en";
export const LOCALE_COOKIE = "pf_locale";
export type MessageVars = Record<string, string | number>;

export function parseLocale(value: string | null | undefined): Locale {
  return value === "zh" ? "zh" : DEFAULT_LOCALE;
}

export function htmlLang(locale: Locale) {
  return locale === "zh" ? "zh-CN" : "en";
}

/** Marks a static English string for translation without translating it yet. */
export const msg = <T extends string>(text: T) => text;

function fill(template: string, vars?: MessageVars) {
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (match, key: string) =>
    key in vars ? String(vars[key]) : match,
  );
}

/**
 * English source text is the key. Chinese falls back to English when a key is
 * missing, so an untranslated string never breaks the page.
 */
export function translate(locale: Locale, text: string, vars?: MessageVars) {
  return fill(locale === "zh" ? (zh[text] ?? text) : text, vars);
}

/**
 * Translates a runtime message (API/service error text) that was produced in
 * English. Unknown text, including LLM output, is returned unchanged.
 */
export function translateMessage(locale: Locale, message: string): string {
  if (locale === "en" || !message) return message;
  const exact = zh[message];
  if (exact) return exact;
  for (const [pattern, render] of zhPatterns) {
    const match = pattern.exec(message);
    if (match) return render(match, (part) => translateMessage(locale, part));
  }
  return message;
}
