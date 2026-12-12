"use client";

import Link from "next/link";
import { useI18n } from "@/lib/i18n/context";

/** Small bilingual "Back to home" pill linking to the landing page at `/`. */
export function HomeLink({ className }: { className?: string }) {
  const { t } = useI18n();
  return (
    <Link
      href="/"
      className={`pf-home-link${className ? ` ${className}` : ""}`}
      data-testid="home-link"
      title={t("Back to home")}
      aria-label={t("Back to home")}
    >
      <svg
        aria-hidden="true"
        width="15"
        height="15"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M19 12H5m6-6-6 6 6 6" />
      </svg>
      <span className="pf-home-full">{t("Back to home")}</span>
      <span className="pf-home-short" aria-hidden="true">
        {t("Home")}
      </span>
    </Link>
  );
}
