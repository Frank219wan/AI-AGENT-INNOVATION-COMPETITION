"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { useStudent, useStudentAction } from "../hooks/use-student";
import { Icon } from "./icon";
import { EstimateNote, Freshness, LoadingState } from "./common";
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
  useEffect(() => {
    if (!uncertainWrite) requestKey.current = null;
  }, [uncertainWrite]);
  if (!snapshot) return <LoadingState />;
  const { queue, activeTicket, estimate } = snapshot;
  const closed = queue.operatingStatus === "closed";
  const paused = queue.operatingStatus === "paused";
  const status = closed
    ? "Closed for today"
    : paused
      ? "Issuance paused"
      : "Open for pickup";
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
            <span /> CAMPUS LIFE, UNINTERRUPTED
          </p>
          <h1>
            Your pickup.
            <br />
            <em>On your time.</em>
          </h1>
          <p className={styles.heroDescription}>
            Less time in line. More time for what’s next.
            <br className={styles.desktopBreak} /> Your campus parcel pickup, a
            little smarter.
          </p>
        </div>
        <div className={styles.heroArt} aria-hidden="true">
          <span className={styles.orbit} />
          <span className={styles.orbitTwo} />
          <div className={styles.floatingCheck}>
            <Icon name="check" size={18} /> A smoother pickup
          </div>
          <div className={styles.parcelArt}>
            <Icon name="box" size={96} />
          </div>
          <span className={styles.artSpark}>✦</span>
          <span className={styles.artCaption}>GOOD THINGS ARE ON THE WAY</span>
        </div>
      </section>
      <div className={styles.homeGrid}>
        <section className={styles.stationCard} aria-labelledby="station-title">
          <div className={styles.cardHeading}>
            <div>
              <span className={styles.sectionLabel}>
                <Icon name="pin" size={15} /> YOUR COLLECTION POINT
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
            <Icon name="clock" size={15} /> Daily, {hoursLabel(snapshot.hours)}{" "}
            <span>· Kuala Lumpur time</span>
          </p>
          <div className={styles.queueStage}>
            <div>
              <span className={styles.sectionLabel}>NOW SERVING</span>
              <strong className={styles.servingNumber}>
                {queue.currentlyCalled ?? "—"}
              </strong>
              <span className={styles.subtle}>
                {closed
                  ? "We’ll see you at the next opening."
                  : "One shared queue. One service counter."}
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
                People waiting
                <strong>
                  {queue.waitingCount.toString().padStart(2, "0")}
                </strong>
              </span>
            </div>
            <div>
              <Icon name="clock" />
              <span>
                Estimated time to call
                <strong>
                  {closed ? "—" : `~${estimate.minutes}`}
                  <small>{!closed && " min"}</small>
                </strong>
              </span>
            </div>
          </div>
          {activeTicket ? (
            <Link
              href={href("/student/ticket")}
              className={styles.primaryButton}
            >
              <Icon name="ticket" /> View my ticket ·{" "}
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
              {action.busy ? "Getting your ticket…" : "Get a Ticket"}
              <Icon name="arrow" />
            </button>
          )}
          <p className={styles.buttonHint}>
            {closed
              ? `Ticketing opens daily at ${formatClock(snapshot.hours.opens)}. No overnight queue.`
              : paused
                ? queue.pauseReason
                : snapshot.persistenceAvailable
                  ? demo
                    ? "No sign-up. Your synthetic ticket stays in this browser."
                    : "No sign-up. Recovery uses this site's secure browser cookie."
                  : "No sign-up. Ticket is kept for this session only."}
          </p>
          <EstimateNote />
          <Freshness />
        </section>
        <aside className={styles.assistantPromo}>
          <div className={styles.promoTop}>
            <span className={styles.sparkTile}>
              <Icon name="spark" size={27} />
            </span>
            <span className={styles.promoPill}>YOUR PICKUP CO-PILOT</span>
          </div>
          <h2>
            Good timing.
            <br />A little AI thinking.
          </h2>
          <p>
            Class at three? Plans after? Find a pickup moment that fits your
            day.
          </p>
          <div className={styles.previewBubble}>
            “I have class until 3:30 PM.
            <br />
            When should I pick up?”
          </div>
          <div className={styles.previewAnswer}>
            <Icon name="spark" size={18} />
            <p>Let’s look at the queue and closing time together.</p>
          </div>
          <Link
            href={href("/student/assistant")}
            className={styles.assistantButton}
          >
            Ask AI Pickup Assistant <Icon name="arrow" size={18} />
          </Link>
          <span className={styles.promoFootnote}>
            {demo
              ? "Synthetic conversations. You’re always in control."
              : "Live Personal Agent integration is not yet available."}
          </span>
        </aside>
      </div>
      <section className={styles.stepsSection}>
        <div className={styles.stepsHeading}>
          <h2>A calmer way to collect.</h2>
          <span>Three simple steps. More room in your day.</span>
        </div>
        <div className={styles.steps}>
          <div>
            <span>01</span>
            <h3>Join from anywhere</h3>
            <p>Get one ticket during opening hours.</p>
          </div>
          <div>
            <span>02</span>
            <h3>Keep your day moving</h3>
            <p>Check your place. We’ll flag when you’re close.</p>
          </div>
          <div>
            <span>03</span>
            <h3>Head over when called</h3>
            <p>Staff will verify your parcel at the counter.</p>
          </div>
        </div>
      </section>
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
