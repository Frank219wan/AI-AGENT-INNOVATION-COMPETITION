"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { useI18n } from "@/lib/i18n/context";
import { LanguageToggle } from "@/lib/i18n/language-toggle";
import { HomeLink } from "@/components/home-link";
import { msg } from "@/lib/i18n/translate";
import { useStudent, useStudentAction } from "../hooks/use-student";
import { formatTime } from "../utilities/time";
import { Icon, type IconName } from "./icon";
import styles from "../student.module.css";

const links: { href: string; label: string; icon: IconName }[] = [
  { href: "/student", label: msg("Home"), icon: "home" },
  { href: "/student/ticket", label: msg("My Ticket"), icon: "ticket" },
  { href: "/student/assistant", label: msg("AI Assistant"), icon: "spark" },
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
  const recovery = useStudentAction();
  const { t, tm } = useI18n();
  const nav = links.map((link) => (
    <Link
      key={link.href}
      href={href(link.href)}
      aria-current={pathname === link.href ? "page" : undefined}
      className={pathname === link.href ? styles.navActive : styles.navLink}
    >
      <Icon name={link.icon} />
      <span>{t(link.label)}</span>
      {link.icon === "spark" && <small>AI</small>}
    </Link>
  ));
  return (
    <div className={styles.app}>
      <a className={styles.skipLink} href="#student-main">
        {t("Skip to content")}
      </a>
      <aside className={styles.sidebar}>
        <Link href={href("/student")} className={styles.brand}>
          <span className={styles.logoMark}>
            <Icon name="box" size={26} />
          </span>
          <span>
            ParcelFlow<span className={styles.brandAi}>AI</span>
            <small>{t("YOUR CAMPUS. IN FLOW.")}</small>
          </span>
        </Link>
        <div className={styles.workspaceLabel}>{t("STUDENT SPACE")}</div>
        <nav aria-label={t("Student navigation")} className={styles.desktopNav}>
          {nav}
        </nav>
        <div className={styles.sidebarNote}>
          <span className={styles.miniSpark}>
            <Icon name="spark" />
          </span>
          <strong>{t("A little less waiting.")}</strong>
          <p>
            {t("A little more campus life.")}
            <br />
            {t("Plan your pickup with AI.")}
          </p>
          <Link href={href("/student/assistant")}>
            {t("Meet your assistant")} <Icon name="arrow" size={16} />
          </Link>
        </div>
        <div className={styles.sidebarFooter}>
          <Icon name="shield" size={17} />
          <span>
            {t("No account needed")}
            <small>{t("One browser. One active ticket.")}</small>
          </span>
        </div>
      </aside>
      <div className={styles.workspace}>
        <header className={styles.topbar}>
          <span className={styles.breadcrumb}>
            {t("Student space")} <span>/</span>{" "}
            {t(links.find((link) => link.href === pathname)?.label ?? "Home")}
          </span>
          <span className={styles.topActions}>
            <HomeLink />
            <LanguageToggle />
            <span className={styles.demoBadge}>
              <span /> {demo ? t("Synthetic demo") : t("Student space")}
            </span>
          </span>
        </header>
        <div className={styles.mobileBrand}>
          <Link href={href("/student")} className={styles.brand}>
            <span className={styles.logoMark}>
              <Icon name="box" />
            </span>
            <span>
              ParcelFlow<span className={styles.brandAi}>AI</span>
            </span>
          </Link>
          <span className={styles.topActions}>
            <HomeLink />
            <LanguageToggle />
            <span className={styles.demoBadge}>
              {demo ? t("DEMO") : t("STUDENT")}
            </span>
          </span>
        </div>
        <main id="student-main" className={styles.main}>
          {confirmedWrite && (
            <div className={styles.warningBanner} role="status">
              {confirmedWrite.status === "cancelled"
                ? t("Cancellation confirmed for {ticket}.", {
                    ticket: confirmedWrite.displayNumber,
                  })
                : t("Ticket {ticket} is confirmed.", {
                    ticket: confirmedWrite.displayNumber,
                  })}{" "}
              {t(
                "Queue updates are temporarily unverified. Your confirmed result is preserved; retry refresh if needed.",
              )}
            </div>
          )}
          {uncertainWrite && (
            <div className={styles.warningBanner} role="status">
              {tm(uncertainWrite)}{" "}
              {t("No success has been assumed. Do not request another ticket.")}{" "}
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
                {recovery.busy
                  ? t("Recovering…")
                  : api.retryPending
                    ? t("Retry same request")
                    : t("Retry recovery")}
              </button>
            </div>
          )}
          {recovery.error && (
            <p className={styles.errorBanner} role="alert">
              {tm(recovery.error)}
            </p>
          )}
          {error && (
            <div className={styles.errorBanner} role="alert">
              <span>
                {tm(error)} {snapshot && t("Displayed data may be stale.")}
              </span>
              <button onClick={() => void sync.refresh()} disabled={loading}>
                {t("Retry refresh")}
              </button>
            </div>
          )}
          {!connected && (
            <div className={styles.warningBanner} role="status">
              {demo
                ? t(
                    "Connection interrupted. Data may be stale. Visible ticket pages refresh every 10 seconds.",
                  )
                : t(
                    "Live Realtime is not connected. Use HTTP refresh; visible ticket pages poll every 10 seconds. No simulated events are presented as live updates.",
                  )}
            </div>
          )}
          {demo && snapshot && !snapshot.persistenceAvailable && (
            <div className={styles.warningBanner}>
              {t(
                "Browser storage is unavailable. This synthetic ticket lasts only for this session; refresh recovery is unavailable.",
              )}
            </div>
          )}
          {children}
          <footer className={styles.pageFooter}>
            <span>{t("Made for the moments between classes.")}</span>
            <span>{t("ParcelFlow AI · Campus collection")}</span>
          </footer>
          {demo && (
            <details className={styles.demoControls}>
              <summary>
                {t("Synthetic demo controls")}{" "}
                <span>
                  {snapshot ? formatTime(snapshot.asOf) : t("Loading")} MYT
                </span>
              </summary>
              <p>
                {t(
                  "Local synthetic snapshots only. No real queue, AI provider or credentials. The demo clock progresses independently of your system time.",
                )}
              </p>
              <form
                action={pathname}
                method="get"
                className={styles.scenarioForm}
              >
                <label>
                  {t("Scenario")}{" "}
                  <select
                    aria-label={t("Demo scenario")}
                    name="demo"
                    defaultValue={demo.scenario}
                  >
                    {demo.scenarios.map((value) => (
                      <option key={value} value={value}>
                        {value.replaceAll("-", " ")}
                      </option>
                    ))}
                  </select>
                </label>
                <button type="submit">{t("Load snapshot")}</button>
              </form>
              <div>
                <button onClick={() => demo.setConnected(!connected)}>
                  {connected ? t("Disconnect demo") : t("Reconnect demo")}
                </button>
                <button onClick={() => demo.sendHint()}>
                  {t("Send update hint")}
                </button>
                <button
                  onClick={() => {
                    demo.reset();
                  }}
                >
                  {t("Reset this scenario")}
                </button>
              </div>
            </details>
          )}
        </main>
      </div>
      <nav
        aria-label={t("Mobile student navigation")}
        className={styles.mobileNav}
      >
        {nav}
      </nav>
    </div>
  );
}
