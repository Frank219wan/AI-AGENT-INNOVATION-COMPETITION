"use client";
import Link from "next/link";
import { useRef, useState } from "react";
import { useStudent, useStudentAction } from "../hooks/use-student";
import { LocaleSwitcher, useLocale } from "../i18n/provider";
import type { MessageKey } from "../i18n/types";
import { Icon } from "./icon";
import {
  EstimateNote,
  Freshness,
  LoadingState,
  StationAnnouncement,
} from "./common";
import styles from "../student.module.css";
export function StudentTicketPage() {
  const { snapshot, api, href, demo } = useStudent();
  const { t, date, feedback, clock } = useLocale();
  const [linkNotice, setLinkNotice] = useState<MessageKey | null>(null);
  const action = useStudentAction();
  const dialog = useRef<HTMLDialogElement>(null);
  if (!snapshot) return <LoadingState />;
  const { ticket, queue, activeTicket, estimate } = snapshot;
  if (!ticket)
    return (
      <section className={styles.emptyState}>
        <Icon name="ticket" size={36} />
        <h1>{t("ticket.empty.title")}</h1>
        <p>{t(demo ? "ticket.empty.demo" : "ticket.empty.live")}</p>
        <Link href={href("/student")} className={styles.primaryButton}>
          {t("ticket.queue")}
          <Icon name="arrow" size={18} />
        </Link>
      </section>
    );
  const near =
    ticket.status === "waiting" &&
    ticket.peopleAhead !== null &&
    ticket.peopleAhead <= 3;
  return (
    <>
      <div className={styles.pageHeading}>
        <h1>{t("nav.ticket")}</h1>
        <p>
          {activeTicket?.id === ticket.id
            ? t(
                snapshot.persistenceAvailable
                  ? "ticket.saved"
                  : "ticket.memory",
              )
            : t(
                ticket.status === "waiting" || ticket.status === "called"
                  ? "ticket.private"
                  : "ticket.inactive",
              )}
        </p>
      </div>
      {near && (
        <div className={styles.approachAlert} role="status">
          <Icon name="users" size={22} />
          <div>
            <strong>
              {t(ticket.peopleAhead === 0 ? "ticket.next" : "ticket.near")}
            </strong>
            <p>
              {ticket.peopleAhead === 0
                ? t("ticket.next.detail")
                : t("ticket.near.detail", { count: ticket.peopleAhead! })}
            </p>
          </div>
        </div>
      )}
      <div className={styles.ticketGrid}>
        <section
          className={styles.ticketCard}
          data-status={ticket.status}
          aria-label={t("ticket.region")}
          data-ticket-id={ticket.id}
        >
          <div className={styles.ticketCardTop}>
            <span>
              <Icon name="box" size={20} />
              ParcelFlow AI
            </span>
            <span className={styles.ticketStatus}>
              <Icon
                name={
                  ticket.status === "waiting"
                    ? "clock"
                    : ticket.status === "called"
                      ? "ticket"
                      : ticket.status === "completed"
                        ? "check"
                        : "info"
                }
                size={16}
              />
              {t(`ticket.${ticket.status}`)}
            </span>
          </div>
          <div className={styles.ticketMain}>
            <span className={styles.label}>{t("ticket.number")}</span>
            <strong data-testid="ticket-number" className={styles.ticketNumber}>
              {ticket.displayNumber}
            </strong>
            {ticket.status === "waiting" && (
              <dl className={styles.ticketInlineMetrics}>
                <div>
                  <dt>{t("queue.wait")}</dt>
                  <dd>~{t("duration.minutes", { count: estimate.minutes })}</dd>
                </div>
                <div>
                  <dt>{t("queue.ahead")}</dt>
                  <dd>{ticket.peopleAhead ?? "—"}</dd>
                </div>
              </dl>
            )}
            <h2>{t(`ticket.${ticket.status}.title`)}</h2>
            <p>
              {ticket.status === "waiting" && !snapshot.persistenceAvailable
                ? t("ticket.memory.detail")
                : !demo &&
                    ticket.status === "waiting" &&
                    activeTicket?.id !== ticket.id
                  ? t("ticket.private.detail")
                  : t(`ticket.${ticket.status}.detail`)}
            </p>
          </div>
          <dl className={styles.ticketDetails}>
            <div>
              <dt>{t("station")}</dt>
              <dd>{queue.stationName}</dd>
            </div>
            <div>
              <dt>{t("ticket.date")}</dt>
              <dd>{date(ticket.operatingDate)}</dd>
            </div>
          </dl>
          <p className={styles.ticketCaption}>
            {t(demo ? "ticket.caption.demo" : "ticket.caption.live")}
          </p>
        </section>
        <section className={styles.ticketSide}>
          <h2>{t("ticket.overview")}</h2>
          <StationAnnouncement />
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
          {ticket.status === "waiting" && <EstimateNote />}
          <Freshness />
          <p className={styles.closingNote}>
            <Icon name="clock" size={16} />
            {t("closing", { closes: clock(snapshot.hours.closes) })}
          </p>
          {action.error && (
            <p role="alert" className={styles.inlineError}>
              {feedback(action.error)}
            </p>
          )}
          <div className={styles.ticketActions}>
            {ticket.status === "waiting" ? (
              <button
                className={styles.cancelButton}
                disabled={action.busy}
                onClick={() => dialog.current?.showModal()}
              >
                {t("ticket.cancel")}
              </button>
            ) : (
              <Link href={href("/student")} className={styles.secondaryButton}>
                {t("ticket.back")}
                <Icon name="arrow" size={18} />
              </Link>
            )}
            {api.privateTicketLink?.(ticket.id) && (
              <button
                className={styles.secondaryButton}
                onClick={() => {
                  const link = api.privateTicketLink?.(ticket.id);
                  if (!navigator.clipboard) {
                    setLinkNotice("link.failed");
                    return;
                  }
                  if (link)
                    void navigator.clipboard.writeText(link).then(
                      () => setLinkNotice("link.copied"),
                      () => setLinkNotice("link.failed"),
                    );
                }}
              >
                {t("link.copy")}
              </button>
            )}
          </div>
          {linkNotice && (
            <p role="status" className={styles.smallNote}>
              {t(linkNotice)}
            </p>
          )}
          <Link href={href("/student/assistant")} className={styles.textLink}>
            {t("assistant.entry")}
            <Icon name="arrow" size={16} />
          </Link>
        </section>
      </div>
      <dialog
        ref={dialog}
        className={styles.dialog}
        aria-labelledby="cancel-heading"
      >
        <div className={styles.dialogTop}>
          <LocaleSwitcher />
        </div>
        <h2 id="cancel-heading">{t("cancel.title")}</h2>
        <p>{t("cancel.detail", { number: ticket.displayNumber })}</p>
        <div className={styles.dialogActions}>
          <button
            className={styles.secondaryButton}
            onClick={() => dialog.current?.close()}
          >
            {t("cancel.keep")}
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
            {t(action.busy ? "cancel.busy" : "cancel.yes")}
          </button>
        </div>
      </dialog>
    </>
  );
}
