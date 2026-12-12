"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { useI18n } from "@/lib/i18n/context";
import { msg } from "@/lib/i18n/translate";
import { useStudent, useStudentAction } from "../hooks/use-student";
import type { StudentTicketStatus } from "../types";
import { formatClock, hoursLabel } from "../utilities/time";
import { Icon } from "./icon";
import {
  EstimateNote,
  Freshness,
  LoadingState,
  StationAnnouncement,
} from "./common";
import styles from "../student.module.css";

const descriptions: Record<
  StudentTicketStatus,
  { title: string; detail: string }
> = {
  waiting: {
    title: msg("You’re in the flow."),
    detail: msg("Keep this page handy. Your place is saved in this browser."),
  },
  called: {
    title: msg("It’s your turn."),
    detail: msg(
      "Please head to the collection counter. Staff will verify your parcel.",
    ),
  },
  completed: {
    title: msg("All picked up."),
    detail: msg("Your collection is complete. Enjoy the rest of your day."),
  },
  skipped: {
    title: msg("Your turn was missed."),
    detail: msg(
      "This ticket cannot be restored. Get a new ticket during opening hours.",
    ),
  },
  cancelled: {
    title: msg("Plans change. That’s okay."),
    detail: msg(
      "Your ticket is cancelled. Join again during opening hours when you’re ready.",
    ),
  },
  expired: {
    title: msg("A fresh start next time."),
    detail: msg(
      "This ticket expired at closing. It cannot be used on another day. Return during the next opening period for a new ticket.",
    ),
  },
};
export function StudentTicketPage() {
  const { snapshot, api, href, demo } = useStudent();
  const [linkNotice, setLinkNotice] = useState<string | null>(null);
  const action = useStudentAction();
  const dialog = useRef<HTMLDialogElement>(null);
  const { t, tm } = useI18n();
  if (!snapshot) return <LoadingState />;
  const { ticket, queue, activeTicket, estimate } = snapshot;
  if (!ticket)
    return (
      <section className={styles.emptyState}>
        <span className={styles.emptyIcon}>
          <Icon name="ticket" size={40} />
        </span>
        <p className={styles.eyebrow}>{t("YOUR CAMPUS PASS")}</p>
        <h1>{t("Your next pickup starts here.")}</h1>
        <p>
          {demo
            ? t("No synthetic ticket is saved in this browser yet.")
            : t(
                "No active ticket was recovered. If your ticket is terminal or your cookie was lost, reopen your private link.",
              )}
          <br />
          {t("Join during opening hours and we’ll keep your place.")}
        </p>
        <Link href={href("/student")} className={styles.primaryButton}>
          {t("Check the queue")} <Icon name="arrow" />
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
          <p className={styles.eyebrow}>{t("YOUR CAMPUS PASS")}</p>
          <h1>
            {t("My Ticket")}
            <span className={styles.headingDot}>.</span>
          </h1>
          <p>{t("A clear place in line. A little peace of mind.")}</p>
        </div>
        <span className={styles.outlineBadge}>
          <Icon name="shield" size={16} />{" "}
          {activeTicket && activeTicket.id === ticket.id
            ? snapshot.persistenceAvailable
              ? t("Saved in this browser")
              : t("Saved for this session only")
            : ticket.status === "waiting" || ticket.status === "called"
              ? t("Private ticket link")
              : t("Last ticket · inactive")}
        </span>
      </div>
      {near && (
        <div className={styles.approachAlert} role="status">
          <Icon name="spark" />
          <div>
            <strong>
              {ticket.peopleAhead === 0
                ? t("You’re next in line.")
                : t("Your turn is getting close.")}
            </strong>
            <p>
              {ticket.peopleAhead === 0
                ? t(
                    "Wait for your number to be called. You have not been called yet.",
                  )
                : t(
                    "Only {count} people ahead. Stay nearby and keep this page open.",
                    { count: ticket.peopleAhead ?? 0 },
                  )}
            </p>
          </div>
        </div>
      )}
      <div className={styles.ticketGrid}>
        <section
          className={`${styles.ticketCard} ${styles[ticket.status]}`}
          aria-label={t("Your ticket")}
          data-ticket-id={ticket.id}
        >
          <div className={styles.ticketCardTop}>
            <span>
              <Icon name="box" size={20} /> ParcelFlow AI
            </span>
            <span className={styles.ticketStatus}>{t(ticket.status)}</span>
          </div>
          <div className={styles.ticketMain}>
            <span className={styles.sectionLabel}>
              {t("YOUR TICKET NUMBER")}
            </span>
            <strong data-testid="ticket-number" className={styles.ticketNumber}>
              {ticket.displayNumber}
            </strong>
            <h2>{t(description.title)}</h2>
            <p>
              {ticket.status === "waiting" && !snapshot.persistenceAvailable
                ? t(
                    "Keep this page open. This ticket is stored only for this session; refresh recovery is unavailable.",
                  )
                : !demo &&
                    ticket.status === "waiting" &&
                    activeTicket?.id !== ticket.id
                  ? t(
                      "Keep your private link safe. Reopen that link to recover this ticket if you refresh or leave this page.",
                    )
                  : t(description.detail)}
            </p>
          </div>
          <div className={styles.ticketTear} />
          <div className={styles.ticketDetails}>
            <span>
              {t("Collection point")}
              <strong>{queue.stationName}</strong>
            </span>
            <span>
              {t("Operating date")}
              <strong>{ticket.operatingDate}</strong>
            </span>
          </div>
          <div className={styles.ticketBarcode} aria-hidden="true" />
          <p className={styles.barcodeCaption}>
            {demo
              ? t("SYNTHETIC CAMPUS PASS · NOT A PARCEL RECEIPT")
              : t("QUEUE TICKET · NOT A PARCEL RECEIPT")}
          </p>
        </section>
        <section className={styles.ticketSide}>
          <div className={styles.whiteCard}>
            <div className={styles.cardHeading}>
              <h2>{t("Your queue, at a glance")}</h2>
              <Icon name="wifi" />
            </div>
            <StationAnnouncement />
            <div className={styles.ticketMetrics}>
              <div>
                <span>{t("Now serving")}</span>
                <strong>{queue.currentlyCalled ?? "—"}</strong>
              </div>
              <div>
                <span>{t("People ahead")}</span>
                <strong>
                  {ticket.status === "waiting" ? ticket.peopleAhead : "—"}
                </strong>
              </div>
              <div>
                <span>{t("Estimated time to call")}</span>
                <strong>
                  {ticket.status === "waiting"
                    ? t("~{minutes} min", { minutes: estimate.minutes })
                    : ticket.status === "called"
                      ? t("Your turn")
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
              <strong>{t("A quick heads-up")}</strong>
              <p>
                {t(
                  "Daily pickup: {hours}, Kuala Lumpur time. Unfinished tickets expire at {closes}. There’s no overnight queue.",
                  {
                    hours: hoursLabel(snapshot.hours),
                    closes: formatClock(snapshot.hours.closes),
                  },
                )}
              </p>
            </div>
          </div>
          {action.error && (
            <p role="alert" className={styles.inlineError}>
              {tm(action.error)}
            </p>
          )}
          {ticket.status === "waiting" ? (
            <button
              className={styles.cancelButton}
              disabled={action.busy}
              onClick={() => dialog.current?.showModal()}
            >
              {t("Cancel my ticket")}
            </button>
          ) : (
            <Link href={href("/student")} className={styles.secondaryButton}>
              {t("Back to the queue")} <Icon name="arrow" size={18} />
            </Link>
          )}
          {api.privateTicketLink?.(ticket.id) && (
            <button
              className={styles.secondaryButton}
              onClick={() => {
                const link = api.privateTicketLink?.(ticket.id);
                if (!navigator.clipboard) {
                  setLinkNotice(
                    t(
                      "Clipboard access is unavailable. Keep this page open; the private link was not copied.",
                    ),
                  );
                  return;
                }
                if (link)
                  void navigator.clipboard.writeText(link).then(
                    () =>
                      setLinkNotice(
                        t(
                          "Private link copied. Keep it private; it grants access to this ticket.",
                        ),
                      ),
                    () =>
                      setLinkNotice(
                        t(
                          "Clipboard access failed. Keep this page open; the private link was not copied.",
                        ),
                      ),
                  );
              }}
            >
              {t("Copy private ticket link")}
            </button>
          )}
          {linkNotice && <p role="status">{linkNotice}</p>}
          <Link
            href={href("/student/assistant")}
            className={styles.ticketAssistant}
          >
            <Icon name="spark" />
            <span>
              {t("Need help planning your pickup?")}
              <strong>{t("Ask your AI Assistant")}</strong>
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
        <h2 id="cancel-heading">{t("Leave the queue?")}</h2>
        <p>
          {t(
            "Cancel ticket {ticket}? You’ll lose this place. You can get a new ticket during opening hours.",
            { ticket: ticket.displayNumber },
          )}
        </p>
        <div>
          <button
            className={styles.secondaryButton}
            onClick={() => dialog.current?.close()}
          >
            {t("Keep my ticket")}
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
            {action.busy ? t("Cancelling…") : t("Yes, cancel ticket")}
          </button>
        </div>
      </dialog>
    </>
  );
}
