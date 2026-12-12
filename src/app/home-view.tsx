"use client";

import Link from "next/link";
import { useI18n } from "@/lib/i18n/context";
import { LanguageToggle } from "@/lib/i18n/language-toggle";
import { msg } from "@/lib/i18n/translate";
import { HomeArt } from "./home-art";
import styles from "./home.module.css";

export type StationStatus = {
  stationName: string;
  operatingStatus: "open" | "closed" | "paused";
  waitingCount: number;
  currentlyCalled: string | null;
  window: { open: string; close: string } | null;
};

const statusLabels = {
  open: msg("Open for pickup"),
  paused: msg("Ticket issuance paused"),
  closed: msg("Closed for today"),
} as const;

export function HomeView({ status }: { status: StationStatus | null }) {
  const { t } = useI18n();

  const features = [
    {
      title: t("Personal Collection Agent"),
      body: t(
        "Students ask in plain language. The agent checks the live queue, suggests when to come, and can request a ticket once the student confirms.",
      ),
    },
    {
      title: t("Operations Agent"),
      body: t(
        "Staff get a live view of the queue, delay alerts and draft announcements that only go out after a staff member approves them.",
      ),
    },
    {
      title: t("A person confirms every write"),
      body: t(
        "Agents read and suggest. Issuing a ticket or publishing an announcement always waits for a human confirmation.",
      ),
    },
  ];

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <span className={styles.brand}>
          <span className={styles.logo} aria-hidden="true">
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.7"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="m12 3 9 5v8l-9 5-9-5V8l9-5Zm0 0v9m-9-4 9 4 9-4m-9 4v9M7.5 5.5l9 5" />
            </svg>
          </span>
          ParcelFlow AI
        </span>
        <LanguageToggle />
      </header>

      <main className={styles.main}>
        <section className={styles.hero}>
          <p className={styles.eyebrow}>
            {t("AI agents for a campus parcel station")}
          </p>
          <h1 className={styles.title}>
            {t("Pick up parcels without standing in line.")}
          </h1>
          <p className={styles.lead}>
            {t(
              "ParcelFlow AI runs one shared queue for the campus parcel station. Students take a digital ticket and get notified when it is their turn; staff call, skip and complete tickets from one console.",
            )}
          </p>
        </section>

        <section className={styles.entries} aria-label={t("Choose your role")}>
          <Link
            href="/student"
            className={`${styles.entry} ${styles.student}`}
            data-testid="home-student-link"
          >
            <span className={styles.entryRole}>{t("For students")}</span>
            <span className={styles.entryTitle}>{t("Student Space")}</span>
            <span className={styles.entryBody}>
              {t(
                "Get a queue ticket, follow your place in line live, or ask the Personal Collection Agent.",
              )}
            </span>
            <span className={styles.entryBottom}>
              <span className={styles.entryCta}>
                {t("Open Student Space")} <span aria-hidden="true">→</span>
              </span>
              <span className={styles.entryArt}>
                <HomeArt scene="student" />
              </span>
            </span>
          </Link>
          <Link
            href="/staff"
            className={`${styles.entry} ${styles.staff}`}
            data-testid="home-staff-link"
          >
            <span className={styles.entryRole}>{t("For station staff")}</span>
            <span className={styles.entryTitle}>{t("Staff Console")}</span>
            <span className={styles.entryBody}>
              {t(
                "Call the next ticket, manage the queue and station hours, and review the Operations Agent's suggestions.",
              )}
            </span>
            <span className={styles.entryBottom}>
              <span className={styles.entryCta}>
                {t("Open Staff Console")} <span aria-hidden="true">→</span>
              </span>
              <span className={styles.entryArt}>
                <HomeArt scene="staff" />
              </span>
            </span>
          </Link>
        </section>

        <section
          className={styles.status}
          aria-label={t("Live station status")}
          data-testid="home-status"
        >
          <h2 className={styles.statusHeading}>{t("Live station status")}</h2>
          {status ? (
            <dl className={styles.statusGrid}>
              <div>
                <dt>{t("Station")}</dt>
                <dd>{status.stationName}</dd>
              </div>
              <div>
                <dt>{t("Status")}</dt>
                <dd>
                  <span
                    className={`${styles.dot} ${styles[status.operatingStatus]}`}
                    aria-hidden="true"
                  />
                  {t(statusLabels[status.operatingStatus])}
                </dd>
              </div>
              <div>
                <dt>{t("Hours")}</dt>
                <dd>
                  {status.window
                    ? t("{open}–{close} daily (Malaysia time)", status.window)
                    : "—"}
                </dd>
              </div>
              <div>
                <dt>{t("Waiting")}</dt>
                <dd>{status.waitingCount}</dd>
              </div>
              <div>
                <dt>{t("Now serving")}</dt>
                <dd>{status.currentlyCalled ?? "—"}</dd>
              </div>
            </dl>
          ) : (
            <p className={styles.muted}>
              {t(
                "Live status is not available right now. Open Student Space for the latest queue.",
              )}
            </p>
          )}
        </section>

        <section className={styles.features}>
          <h2 className={styles.featuresHeading}>{t("How it works")}</h2>
          <ul className={styles.featureList}>
            {features.map((feature) => (
              <li key={feature.title} className={styles.feature}>
                <h3>{feature.title}</h3>
                <p>{feature.body}</p>
              </li>
            ))}
          </ul>
        </section>
      </main>

      <footer className={styles.footer}>
        {t("ParcelFlow AI · XMUM AI Agent Competition 2026")}
      </footer>
    </div>
  );
}
