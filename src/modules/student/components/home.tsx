"use client";
import Link from "next/link";
import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { useStudent, useStudentAction } from "../hooks/use-student";
import { useLocale } from "../i18n/provider";
import { Icon } from "./icon";
import { EstimateNote, Freshness, LoadingState } from "./common";
import { IssueConfirmation } from "./issue-confirmation";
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
      <div className={styles.homeGrid}>
        <section
          className={styles.stationPanel}
          aria-labelledby="station-title"
        >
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
          <div className={styles.waitHero}>
            <span>{t("queue.wait")}</span>
            <strong>
              {closed ? "—" : `~${estimate.minutes}`}
              <small>{!closed && t("duration.unit")}</small>
            </strong>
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
          <EstimateNote />
          <p className={styles.closingNote}>
            <Icon name="clock" size={16} />
            {t("closing", { closes: clock(snapshot.hours.closes) })}
          </p>
        </section>
        <aside className={styles.homeAside}>
          <Link
            href={href("/student/assistant")}
            className={styles.assistantEntry}
          >
            <Icon name="spark" size={24} />
            <span>
              <strong>{t("assistant.entry")}</strong>
              <span>{t("assistant.entry.detail")}</span>
            </span>
            <Icon name="chevron" size={20} />
          </Link>
          <p className={styles.smallNote}>
            {t(demo ? "assistant.demoNote" : "assistant.liveNote")}
          </p>
        </aside>
      </div>
      <Freshness />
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
