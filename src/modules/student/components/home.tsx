"use client";
import Link from "next/link";
import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { useStudent, useStudentAction } from "../hooks/use-student";
import { useLocale } from "../i18n/provider";
import { Icon } from "./icon";
import {
  EstimateNote,
  Freshness,
  LoadingState,
  StationAnnouncement,
} from "./common";
import { IssueConfirmation } from "./issue-confirmation";
import { FloatingAssistant } from "./floating-assistant";
import { ParcelSketch } from "./parcel-sketch";
import { StudentError } from "../types";
import styles from "../student.module.css";
export function StudentHome() {
  const { snapshot, api, uncertainWrite, href, demo } = useStudent();
  const { t, clock, hours } = useLocale();
  const action = useStudentAction();
  const requestKey = useRef<string | null>(null);
  const confirmation = useRef<HTMLDialogElement>(null);
  const router = useRouter();
  useEffect(() => {
    if (!uncertainWrite) requestKey.current = null;
  }, [uncertainWrite]);
  if (!snapshot) return <LoadingState />;
  const { queue, activeTicket, estimate, hours: reviewedHours } = snapshot;
  const closed = queue.operatingStatus === "closed",
    paused = queue.operatingStatus === "paused";
  function issue() {
    void action.write(
      async () => {
        const latest = await api.read();
        if (latest.activeTicket)
          throw new StudentError(
            "CONFLICT",
            "You already have an active ticket. Close this sheet and open My Ticket.",
          );
        if (latest.queue.operatingStatus !== "open")
          throw new StudentError(
            latest.queue.operatingStatus === "paused"
              ? "ISSUANCE_PAUSED"
              : "STATION_CLOSED",
            "Ticketing is no longer open. No issue request was sent.",
          );
        if (
          latest.queue.stationId !== queue.stationId ||
          latest.queue.operatingDate !== queue.operatingDate ||
          latest.hours.opens !== reviewedHours.opens ||
          latest.hours.closes !== reviewedHours.closes
        )
          throw new StudentError(
            "PROPOSAL_CHANGED",
            "The station or operating date changed. Review a fresh confirmation.",
          );
        requestKey.current ??= `student-direct-${crypto.randomUUID()}`;
        return api.issue({
          stationId: queue.stationId,
          idempotencyKey: requestKey.current,
        });
      },
      () => {
        requestKey.current = null;
        confirmation.current?.close();
        router.push(href("/student/ticket"));
      },
    );
  }
  return (
    <>
      <div className={styles.pageHeading}>
        <h1>{t("home.title")}</h1>
        <p>{t("home.subtitle")}</p>
      </div>
      <div className={styles.homeCards}>
        <section
          className={`${styles.homeCard} ${styles.stationCard}`}
          aria-labelledby="station-title"
        >
          <div className={styles.cardSketch}>
            <ParcelSketch variant="station" />
          </div>
          <div className={styles.stationHeading}>
            <div>
              <p className={styles.label}>{t("station")}</p>
              <h2 id="station-title">{queue.stationName}</h2>
            </div>
            <span
              className={
                closed
                  ? styles.closedBadge
                  : paused
                    ? styles.pausedBadge
                    : styles.openBadge
              }
            >
              <i />
              {t(`status.${queue.operatingStatus}`)}
            </span>
          </div>
          <p className={styles.hours}>
            <Icon name="clock" size={16} />
            {t("hours", { hours: hours(snapshot.hours) })}
          </p>
          <StationAnnouncement />
        </section>
        <section
          className={`${styles.homeCard} ${styles.waitCard}`}
          aria-label={t("queue.wait")}
        >
          <div className={styles.cardSketch}>
            <ParcelSketch variant="wait" />
          </div>
          <div className={styles.waitHero}>
            <span>{t("queue.wait")}</span>
            <strong>
              {closed ? "—" : `~${estimate.minutes}`}
              <small>{!closed && t("duration.unit")}</small>
            </strong>
          </div>
          <EstimateNote />
        </section>
        <section
          className={`${styles.homeCard} ${styles.metricsCard}`}
          aria-label={t("queue.waiting")}
        >
          <div className={styles.cardSketch}>
            <ParcelSketch variant="queue" />
          </div>
          <dl className={styles.queueMetrics}>
            <div>
              <dt>{t("queue.waiting")}</dt>
              <dd>{queue.waitingCount}</dd>
            </div>
            <div>
              <dt>{t("queue.serving")}</dt>
              <dd>{queue.currentlyCalled ?? "—"}</dd>
            </div>
          </dl>
        </section>
        <section
          className={`${styles.homeCard} ${styles.actionCard}`}
          aria-label={t("home.issue")}
        >
          <div className={styles.cardSketch}>
            <ParcelSketch variant="pickup" />
          </div>
          {activeTicket ? (
            <Link
              href={href("/student/ticket")}
              className={styles.primaryButton}
            >
              <Icon name="ticket" size={20} />
              {t("home.view", { number: activeTicket.displayNumber })}
              <Icon name="arrow" size={18} />
            </Link>
          ) : (
            <button
              className={styles.primaryButton}
              onClick={() => {
                action.clearError();
                if (!confirmation.current?.open)
                  confirmation.current?.showModal();
              }}
              disabled={
                closed || paused || action.busy || Boolean(uncertainWrite)
              }
            >
              <Icon name="ticket" size={20} />
              {t(action.busy ? "home.issue.busy" : "home.issue")}
              <Icon name="arrow" size={18} />
            </button>
          )}
          <p className={styles.buttonHint}>
            {closed
              ? t("home.closed", { opens: clock(snapshot.hours.opens) })
              : paused
                ? demo &&
                  queue.pauseReason ===
                    "The counter is temporarily catching up."
                  ? t("demo.pauseReason")
                  : queue.pauseReason
                : snapshot.persistenceAvailable
                  ? t(demo ? "home.saved.demo" : "home.saved.live")
                  : t("home.saved.memory")}
          </p>
          <p className={styles.closingNote}>
            <Icon name="clock" size={16} />
            {t("closing", { closes: clock(snapshot.hours.closes) })}
          </p>
        </section>
      </div>
      <section className={styles.journey} aria-labelledby="journey-title">
        <div className={styles.journeyHeading}>
          <h2 id="journey-title">{t("journey.title")}</h2>
        </div>
        <div className={styles.journeyGrid}>
          {(
            [
              ["journey.join", "journey.join.detail", "ticket"],
              ["journey.move", "journey.move.detail", "clock"],
              ["journey.collect", "journey.collect.detail", "box"],
            ] as const
          ).map(([title, detail, icon], index) => (
            <article className={styles.journeyCard} key={title}>
              <span className={styles.journeyIcon}>
                <Icon name={icon} size={23} />
              </span>
              <span className={styles.journeyNumber}>0{index + 1}</span>
              <h3>{t(title)}</h3>
              <p>{t(detail)}</p>
            </article>
          ))}
        </div>
      </section>
      <Freshness />
      <FloatingAssistant href={href("/student/assistant")} />
      <IssueConfirmation
        dialogRef={confirmation}
        snapshot={snapshot}
        busy={action.busy}
        error={action.error}
        uncertain={Boolean(uncertainWrite)}
        onConfirm={issue}
        onClose={action.clearError}
      />
    </>
  );
}
