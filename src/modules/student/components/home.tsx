"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { useI18n } from "@/lib/i18n/context";
import { useStudent, useStudentAction } from "../hooks/use-student";
import { Icon } from "./icon";
import {
  EstimateNote,
  Freshness,
  LoadingState,
  StationAnnouncement,
} from "./common";
import { IssueConfirmation } from "./issue-confirmation";
import { StudentError } from "../types";
import { formatClock, hoursLabel } from "../utilities/time";
import styles from "../student.module.css";

export function StudentHome() {
  const { snapshot, api, uncertainWrite, href, demo } = useStudent();
  const action = useStudentAction();
  const requestKey = useRef<string | null>(null);
  const confirmation = useRef<HTMLDialogElement>(null);
  const router = useRouter();
  const { t, tm } = useI18n();
  useEffect(() => {
    if (!uncertainWrite) requestKey.current = null;
  }, [uncertainWrite]);
  if (!snapshot) return <LoadingState />;
  const { queue, activeTicket, estimate } = snapshot;
  const closed = queue.operatingStatus === "closed";
  const paused = queue.operatingStatus === "paused";
  const status = closed
    ? t("Closed for today")
    : paused
      ? t("Issuance paused")
      : t("Open for pickup");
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
          latest.queue.operatingDate !== queue.operatingDate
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
      <section className={styles.hero}>
        <div>
          <p className={styles.eyebrow}>
            <span /> {t("CAMPUS LIFE, UNINTERRUPTED")}
          </p>
          <h1>
            {t("Your pickup.")}
            <br />
            <em>{t("On your time.")}</em>
          </h1>
          <p className={styles.heroDescription}>
            {t("Less time in line. More time for what’s next.")}
            <br className={styles.desktopBreak} />{" "}
            {t("Your campus parcel pickup, a little smarter.")}
          </p>
        </div>
        <div className={styles.heroArt} aria-hidden="true">
          <span className={styles.orbit} />
          <span className={styles.orbitTwo} />
          <div className={styles.floatingCheck}>
            <Icon name="check" size={18} /> {t("A smoother pickup")}
          </div>
          <div className={styles.parcelArt}>
            <Icon name="box" size={96} />
          </div>
          <span className={styles.artSpark}>✦</span>
          <span className={styles.artCaption}>
            {t("GOOD THINGS ARE ON THE WAY")}
          </span>
        </div>
      </section>
      <div className={styles.homeGrid}>
        <section className={styles.stationCard} aria-labelledby="station-title">
          <div className={styles.cardHeading}>
            <div>
              <span className={styles.sectionLabel}>
                <Icon name="pin" size={15} /> {t("YOUR COLLECTION POINT")}
              </span>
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
              {status}
            </span>
          </div>
          <p className={styles.hours}>
            <Icon name="clock" size={15} />{" "}
            {t("Daily, {hours}", { hours: hoursLabel(snapshot.hours) })}{" "}
            <span>{t("· Kuala Lumpur time")}</span>
          </p>
          <StationAnnouncement />
          <div className={styles.queueStage}>
            <div>
              <span className={styles.sectionLabel}>{t("NOW SERVING")}</span>
              <strong className={styles.servingNumber}>
                {queue.currentlyCalled ?? "—"}
              </strong>
              <span className={styles.subtle}>
                {closed
                  ? t("We’ll see you at the next opening.")
                  : t("One shared queue. One service counter.")}
              </span>
            </div>
            <div className={styles.queueMiniArt} aria-hidden="true">
              <span />
              <span />
              <span className={styles.queuePerson} />
              <span />
              <span />
            </div>
          </div>
          <div className={styles.metrics}>
            <div>
              <Icon name="users" />
              <span>
                {t("People waiting")}
                <strong>
                  {queue.waitingCount.toString().padStart(2, "0")}
                </strong>
              </span>
            </div>
            <div>
              <Icon name="clock" />
              <span>
                {t("Estimated time to call")}
                <strong>
                  {closed ? "—" : `~${estimate.minutes}`}
                  <small>{!closed && ` ${t("min")}`}</small>
                </strong>
              </span>
            </div>
          </div>
          {activeTicket ? (
            <Link
              href={href("/student/ticket")}
              className={styles.primaryButton}
            >
              <Icon name="ticket" /> {t("View my ticket")} ·{" "}
              {activeTicket.displayNumber}
              <Icon name="arrow" />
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
              <Icon name="ticket" />
              {action.busy ? t("Getting your ticket…") : t("Get a Ticket")}
              <Icon name="arrow" />
            </button>
          )}
          <p className={styles.buttonHint}>
            {closed
              ? t("Ticketing opens daily at {time}. No overnight queue.", {
                  time: formatClock(snapshot.hours.opens),
                })
              : paused
                ? queue.pauseReason
                : snapshot.persistenceAvailable
                  ? demo
                    ? t(
                        "No sign-up. Your synthetic ticket stays in this browser.",
                      )
                    : t(
                        "No sign-up. Recovery uses this site's secure browser cookie.",
                      )
                  : t("No sign-up. Ticket is kept for this session only.")}
          </p>
          <EstimateNote />
          <Freshness />
        </section>
        <aside className={styles.assistantPromo}>
          <div className={styles.promoTop}>
            <span className={styles.sparkTile}>
              <Icon name="spark" size={27} />
            </span>
            <span className={styles.promoPill}>
              {t("YOUR PICKUP CO-PILOT")}
            </span>
          </div>
          <h2>
            {t("Good timing.")}
            <br />
            {t("A little AI thinking.")}
          </h2>
          <p>
            {t(
              "Class at three? Plans after? Find a pickup moment that fits your day.",
            )}
          </p>
          <div className={styles.previewBubble}>
            {t("“I have class until 3:30 PM.")}
            <br />
            {t("When should I pick up?”")}
          </div>
          <div className={styles.previewAnswer}>
            <Icon name="spark" size={18} />
            <p>{t("Let’s look at the queue and closing time together.")}</p>
          </div>
          <Link
            href={href("/student/assistant")}
            className={styles.assistantButton}
          >
            {t("Ask AI Pickup Assistant")} <Icon name="arrow" size={18} />
          </Link>
          <span className={styles.promoFootnote}>
            {demo
              ? t("Synthetic conversations. You’re always in control.")
              : t("Live Personal Agent integration is not yet available.")}
          </span>
        </aside>
      </div>
      <section className={styles.stepsSection}>
        <div className={styles.stepsHeading}>
          <h2>{t("A calmer way to collect.")}</h2>
          <span>{t("Three simple steps. More room in your day.")}</span>
        </div>
        <div className={styles.steps}>
          <div>
            <span>01</span>
            <h3>{t("Join from anywhere")}</h3>
            <p>{t("Get one ticket during opening hours.")}</p>
          </div>
          <div>
            <span>02</span>
            <h3>{t("Keep your day moving")}</h3>
            <p>{t("Check your place. We’ll flag when you’re close.")}</p>
          </div>
          <div>
            <span>03</span>
            <h3>{t("Head over when called")}</h3>
            <p>{t("Staff will verify your parcel at the counter.")}</p>
          </div>
        </div>
      </section>
      <IssueConfirmation
        dialogRef={confirmation}
        snapshot={snapshot}
        busy={action.busy}
        error={action.error && tm(action.error)}
        uncertain={Boolean(uncertainWrite)}
        onConfirm={issue}
        onClose={action.clearError}
      />
    </>
  );
}
