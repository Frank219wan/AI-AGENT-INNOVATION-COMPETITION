"use client";

import { useI18n } from "./context";

export function LanguageToggle({ className }: { className?: string }) {
  const { locale, setLocale } = useI18n();
  const next = locale === "zh" ? "en" : "zh";
  return (
    <button
      type="button"
      className={`pf-lang-toggle${className ? ` ${className}` : ""}`}
      data-testid="language-toggle"
      aria-label={locale === "zh" ? "Switch to English" : "切换到中文"}
      title={locale === "zh" ? "Switch to English" : "切换到中文"}
      onClick={() => setLocale(next)}
    >
      <span aria-hidden="true">{locale === "zh" ? "EN" : "中文"}</span>
    </button>
  );
}
