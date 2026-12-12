"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { HomeLink } from "@/components/home-link";
import { useStudent, useStudentAction } from "../hooks/use-student";
import { LocaleSwitcher, useLocale } from "../i18n/provider";
import type { MessageKey } from "../i18n/types";
import { Icon, type IconName } from "./icon";
import styles from "../student.module.css";
import { isMessageKey } from "../i18n/core";
const links: { href: string; key: MessageKey; icon: IconName }[] = [
  { href: "/student", key: "nav.home", icon: "home" },
  { href: "/student/ticket", key: "nav.ticket", icon: "ticket" },
];
export function StudentShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const {
    snapshot,
    sync,
    connected,
    loading,
    error,
    demo,
    confirmedWrite,
    uncertainWrite,
    api,
    href,
  } = useStudent();
  const { t, feedback, time } = useLocale();
  const recovery = useStudentAction();
  function scenarioLabel(value: string) {
    const key = "scenario." + value;
    return isMessageKey(key) ? t(key) : t("demo.scenario");
  }
  const nav = links.map((link) => (
    <Link
      key={link.href}
      href={href(link.href)}
      aria-current={pathname === link.href ? "page" : undefined}
      className={pathname === link.href ? styles.navActive : styles.navLink}
    >
      <Icon name={link.icon} size={20} />
      <span>{t(link.key)}</span>
    </Link>
  ));
  return (
    <div className={styles.app}>
      <a className={styles.skipLink} href="#student-main">
        {t("skip")}
      </a>
      <header className={styles.header}>
        <div className={styles.headerInner}>
          <Link href={href("/student")} className={styles.brand}>
            <span className={styles.brandMark}>
              <Icon name="box" size={22} />
            </span>
            ParcelFlow <span>AI</span>
          </Link>
          <nav aria-label={t("nav.desktop")} className={styles.desktopNav}>
            {nav}
          </nav>
          <HomeLink />
          <LocaleSwitcher />
        </div>
      </header>
      <main id="student-main" className={styles.main}>
        {demo && (
          <p className={styles.demoLabel}>
            <span />
            {t("demo.label")}
          </p>
        )}
        {confirmedWrite && (
          <div className={styles.warningBanner} role="status">
            {t(
              confirmedWrite.status === "cancelled"
                ? "write.cancel"
                : "write.issue",
              { number: confirmedWrite.displayNumber },
            )}{" "}
            {t("write.unverified")}
          </div>
        )}
        {uncertainWrite && (
          <div className={styles.warningBanner} role="status">
            <span>
              {feedback(uncertainWrite)} {t("write.unknown")}
            </span>
            <button
              disabled={loading || recovery.busy}
              onClick={() => {
                if (api.retryPending)
                  void recovery.run(async () =>
                    sync.acceptTicket(await api.retryPending!()),
                  );
                else void sync.refresh();
              }}
            >
              {t(
                recovery.busy
                  ? "retry.busy"
                  : api.retryPending
                    ? "retry.same"
                    : "retry.recovery",
              )}
            </button>
          </div>
        )}
        {recovery.error && (
          <p className={styles.errorBanner} role="alert">
            {feedback(recovery.error)}
          </p>
        )}
        {error && (
          <div className={styles.errorBanner} role="alert">
            <span>
              {feedback(error)} {snapshot && t("freshness.stale")}
            </span>
            <button onClick={() => void sync.refresh()} disabled={loading}>
              {t("retry.read")}
            </button>
          </div>
        )}
        {!connected && (
          <p className={styles.connectionNotice} role="status">
            <Icon name="wifi" size={16} />
            {t(demo ? "connection.offline" : "connection.live")}
          </p>
        )}
        {demo && snapshot && !snapshot.persistenceAvailable && (
          <p className={styles.warningBanner}>{t("storage.memory")}</p>
        )}
        {children}
        <footer className={styles.pageFooter}>{t("footer")}</footer>
        {demo && (
          <details className={styles.demoControls}>
            <summary>
              {t("demo.controls")}{" "}
              <span>{snapshot ? time(snapshot.asOf) : t("loading")} MYT</span>
            </summary>
            <p>{t("demo.description")}</p>
            <form
              action={pathname}
              method="get"
              className={styles.scenarioForm}
            >
              <label>
                {t("demo.scenario")}{" "}
                <select
                  aria-label={t("demo.scenario")}
                  name="demo"
                  defaultValue={demo.scenario}
                >
                  {demo.scenarios.map((value) => (
                    <option key={value} value={value}>
                      {scenarioLabel(value)}
                    </option>
                  ))}
                </select>
              </label>
              <button type="submit">{t("demo.load")}</button>
            </form>
            <div className={styles.demoActions}>
              <button onClick={() => demo.setConnected(!connected)}>
                {t(connected ? "demo.disconnect" : "demo.reconnect")}
              </button>
              <button onClick={() => demo.sendHint()}>{t("demo.hint")}</button>
              <button onClick={() => demo.reset()}>{t("demo.reset")}</button>
            </div>
          </details>
        )}
      </main>
      <nav aria-label={t("nav.mobile")} className={styles.mobileNav}>
        {nav}
      </nav>
    </div>
  );
}
