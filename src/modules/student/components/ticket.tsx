"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { useStudent, useStudentAction } from "../hooks/use-student";
import type { StudentTicketStatus } from "../types";
import { formatClock, hoursLabel } from "../utilities/time";
import { Icon } from "./icon";
import { EstimateNote, Freshness, LoadingState } from "./common";
import styles from "../student.module.css";

const descriptions: Record<
  StudentTicketStatus,
  { title: string; detail: string }
> = {
  waiting: {
    title: "You’re in the flow.",
    detail: "Keep this page handy. Your place is saved in this browser.",
  },
  called: {
    title: "It’s your turn.",
    detail:
      "Please head to the collection counter. Staff will verify your parcel.",
  },
  completed: {
    title: "All picked up.",
    detail: "Your collection is complete. Enjoy the rest of your day.",
  },
  skipped: {
    title: "Your turn was missed.",
    detail:
      "This ticket cannot be restored. Get a new ticket during opening hours.",
  },
  cancelled: {
    title: "Plans change. That’s okay.",
    detail:
      "Your ticket is cancelled. Join again during opening hours when you’re ready.",
  },
  expired: {
    title: "A fresh start next time.",
    detail:
      "This ticket expired at closing. It cannot be used on another day. Return during the next opening period for a new ticket.",
  },
};
export function StudentTicketPage() {
  const { snapshot, api, href, demo } = useStudent();
  const [linkNotice, setLinkNotice] = useState<string | null>(null);
  const action = useStudentAction();
  const dialog = useRef<HTMLDialogElement>(null);
  if (!snapshot) return <LoadingState />;
  const { ticket, queue, activeTicket, estimate } = snapshot;
  if (!ticket)
    return (
      <section className={styles.emptyState}>
        <span className={styles.emptyIcon}>
          <Icon name="ticket" size={40} />
        </span>
        <p className={styles.eyebrow}>YOUR CAMPUS PASS</p>
        <h1>Your next pickup starts here.</h1>
        <p>
          {demo
            ? "No synthetic ticket is saved in this browser yet."
            : "No active ticket was recovered. If your ticket is terminal or your cookie was lost, reopen your private link."}
          <br />
          Join during opening hours and we’ll keep your place.
        </p>
        <Link href={href("/student")} className={styles.primaryButton}>
          Check the queue <Icon name="arrow" />
        </Link>
      </section>
    );
  const description = descriptions[ticket.status];
  const near =
    ticket.status === "waiting" &&
    ticket.peopleAhead !== null &&
    ticket.peopleAhead <= 3;
  return (
    <>
      <div className={styles.pageHeading}>
        <div>
          <p className={styles.eyebrow}>YOUR CAMPUS PASS</p>
          <h1>
            My Ticket<span className={styles.headingDot}>.</span>
          </h1>
          <p>A clear place in line. A little peace of mind.</p>
        </div>
        <span className={styles.outlineBadge}>
          <Icon name="shield" size={16} />{" "}
          {activeTicket && activeTicket.id === ticket.id
            ? snapshot.persistenceAvailable
              ? "Saved in this browser"
              : "Saved for this session only"
            : ticket.status === "waiting" || ticket.status === "called"
              ? "Private ticket link"
              : "Last ticket · inactive"}
        </span>
      </div>
      {near && (
        <div className={styles.approachAlert} role="status">
          <Icon name="spark" />
          <div>
            <strong>
              {ticket.peopleAhead === 0
                ? "You’re next in line."
                : "Your turn is getting close."}
            </strong>
            <p>
              {ticket.peopleAhead === 0
                ? "Wait for your number to be called. You have not been called yet."
                : `Only ${ticket.peopleAhead} people ahead. Stay nearby and keep this page open.`}
            </p>
          </div>
        </div>
      )}
      <div className={styles.ticketGrid}>
        <section
          className={`${styles.ticketCard} ${styles[ticket.status]}`}
          aria-label="Your ticket"
          data-ticket-id={ticket.id}
        >
          <div className={styles.ticketCardTop}>
            <span>
              <Icon name="box" size={20} /> ParcelFlow AI
            </span>
            <span className={styles.ticketStatus}>{ticket.status}</span>
          </div>
          <div className={styles.ticketMain}>
            <span className={styles.sectionLabel}>YOUR TICKET NUMBER</span>
            <strong data-testid="ticket-number" className={styles.ticketNumber}>
              {ticket.displayNumber}
            </strong>
            <h2>{description.title}</h2>
            <p>
              {ticket.status === "waiting" && !snapshot.persistenceAvailable
                ? "Keep this page open. This ticket is stored only for this session; refresh recovery is unavailable."
                : !demo &&
                    ticket.status === "waiting" &&
                    activeTicket?.id !== ticket.id
                  ? "Keep your private link safe. Reopen that link to recover this ticket if you refresh or leave this page."
                  : description.detail}
            </p>
          </div>
          <div className={styles.ticketTear} />
          <div className={styles.ticketDetails}>
            <span>
              Collection point<strong>{queue.stationName}</strong>
            </span>
            <span>
              Operating date<strong>{ticket.operatingDate}</strong>
            </span>
          </div>
          <div className={styles.ticketBarcode} aria-hidden="true" />
          <p className={styles.barcodeCaption}>
            {demo
              ? "SYNTHETIC CAMPUS PASS · NOT A PARCEL RECEIPT"
              : "QUEUE TICKET · NOT A PARCEL RECEIPT"}
          </p>
        </section>
        <section className={styles.ticketSide}>
          <div className={styles.whiteCard}>
            <div className={styles.cardHeading}>
              <h2>Your queue, at a glance</h2>
              <Icon name="wifi" />
            </div>
            <div className={styles.ticketMetrics}>
              <div>
                <span>Now serving</span>
                <strong>{queue.currentlyCalled ?? "—"}</strong>
              </div>
              <div>
                <span>People ahead</span>
                <strong>
                  {ticket.status === "waiting" ? ticket.peopleAhead : "—"}
                </strong>
              </div>
              <div>
                <span>Estimated time to call</span>
                <strong>
                  {ticket.status === "waiting"
                    ? `~${estimate.minutes} min`
                    : ticket.status === "called"
                      ? "Your turn"
                      : "—"}
                </strong>
              </div>
            </div>
            {ticket.status === "waiting" && <EstimateNote />}
            <Freshness />
          </div>
          <div className={styles.guidanceCard}>
            <Icon name="clock" />
            <div>
              <strong>A quick heads-up</strong>
              <p>
                Daily pickup: {hoursLabel(snapshot.hours)}, Kuala Lumpur time.
                Unfinished tickets expire at{" "}
                {formatClock(snapshot.hours.closes)}. There’s no overnight
                queue.
              </p>
            </div>
          </div>
          {action.error && (
            <p role="alert" className={styles.inlineError}>
              {action.error}
            </p>
          )}
          {ticket.status === "waiting" ? (
            <button
              className={styles.cancelButton}
              disabled={action.busy}
              onClick={() => dialog.current?.showModal()}
            >
              Cancel my ticket
            </button>
          ) : (
            <Link href={href("/student")} className={styles.secondaryButton}>
              Back to the queue <Icon name="arrow" size={18} />
            </Link>
          )}
          {api.privateTicketLink?.(ticket.id) && (
            <button
              className={styles.secondaryButton}
              onClick={() => {
                const link = api.privateTicketLink?.(ticket.id);
                if (!navigator.clipboard) {
                  setLinkNotice(
                    "Clipboard access is unavailable. Keep this page open; the private link was not copied.",
                  );
                  return;
                }
                if (link)
                  void navigator.clipboard.writeText(link).then(
                    () =>
                      setLinkNotice(
                        "Private link copied. Keep it private; it grants access to this ticket.",
                      ),
                    () =>
                      setLinkNotice(
                        "Clipboard access failed. Keep this page open; the private link was not copied.",
                      ),
                  );
              }}
            >
              Copy private ticket link
            </button>
          )}
          {linkNotice && <p role="status">{linkNotice}</p>}
          <Link
            href={href("/student/assistant")}
            className={styles.ticketAssistant}
          >
            <Icon name="spark" />
            <span>
              Need help planning your pickup?
              <strong>Ask your AI Assistant</strong>
            </span>
            <Icon name="chevron" size={18} />
          </Link>
        </section>
      </div>
      <dialog
        ref={dialog}
        className={styles.dialog}
        aria-labelledby="cancel-heading"
      >
        <span className={styles.emptyIcon}>
          <Icon name="ticket" size={28} />
        </span>
        <h2 id="cancel-heading">Leave the queue?</h2>
        <p>
          Cancel ticket {ticket.displayNumber}? You’ll lose this place. You can
          get a new ticket during opening hours.
        </p>
        <div>
          <button
            className={styles.secondaryButton}
            onClick={() => dialog.current?.close()}
          >
            Keep my ticket
          </button>
          <button
            className={styles.dangerButton}
            disabled={action.busy}
            onClick={() => {
              void action.write(async () => {
                try {
                  return await api.cancel({
                    ticketId: ticket.id,
                    expectedVersion: ticket.version,
                  });
                } finally {
                  dialog.current?.close();
                }
              });
            }}
          >
            {action.busy ? "Cancelling…" : "Yes, cancel ticket"}
          </button>
        </div>
      </dialog>
    </>
  );
}
