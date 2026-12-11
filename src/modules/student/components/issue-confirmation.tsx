"use client";

import type { RefObject } from "react";
import type { StudentSnapshot } from "../types";
import { formatClock } from "../utilities/time";
import { Icon } from "./icon";
import styles from "../student.module.css";

export function IssueConfirmation({
  dialogRef,
  snapshot,
  busy,
  error,
  uncertain,
  onConfirm,
  onClose,
}: {
  dialogRef: RefObject<HTMLDialogElement | null>;
  snapshot: StudentSnapshot;
  busy: boolean;
  error: string | null;
  uncertain: boolean;
  onConfirm(): void;
  onClose(): void;
}) {
  const { queue, activeTicket, estimate } = snapshot;
  const open = queue.operatingStatus === "open";
  return (
    <dialog
      ref={dialogRef}
      className={styles.issueDialog}
      aria-labelledby="issue-confirm-heading"
      aria-describedby="issue-confirm-warning"
      onCancel={(event) => {
        if (busy) event.preventDefault();
      }}
      onClose={onClose}
      onKeyDown={(event) => {
        if (event.key !== "Tab") return;
        const controls =
          event.currentTarget.querySelectorAll<HTMLButtonElement>(
            "button:not(:disabled)",
          );
        const first = controls[0];
        const last = controls[controls.length - 1];
        if (
          (!event.shiftKey && document.activeElement === last) ||
          (event.shiftKey && document.activeElement === first)
        ) {
          event.preventDefault();
          (event.shiftKey ? last : first)?.focus();
        }
      }}
      onClick={(event) => {
        if (!busy && event.target === event.currentTarget) {
          const box = event.currentTarget.getBoundingClientRect();
          if (
            event.clientX < box.left ||
            event.clientX > box.right ||
            event.clientY < box.top ||
            event.clientY > box.bottom
          )
            dialogRef.current?.close();
        }
      }}
    >
      <div className={styles.issueDialogTop}>
        <span className={styles.issueDialogIcon}>
          <Icon name="ticket" size={28} />
        </span>
        <button
          type="button"
          className={styles.issueClose}
          aria-label="Close ticket confirmation"
          disabled={busy}
          onClick={() => dialogRef.current?.close()}
        >
          ×
        </button>
      </div>
      <p className={styles.eyebrow}>YOUR NEXT PICKUP</p>
      <h2 id="issue-confirm-heading">Ready to join the queue?</h2>
      <p>
        Review the queue before taking a ticket. Nothing is issued until you
        confirm.
      </p>
      <div className={styles.issueStation}>
        <strong>{queue.stationName}</strong>
        <span>
          {open
            ? "Open for pickup"
            : queue.operatingStatus === "paused"
              ? "Ticketing paused"
              : "Station closed"}
        </span>
      </div>
      <div className={styles.issueNumbers}>
        <div>
          <small>People waiting</small>
          <strong>{queue.waitingCount}</strong>
        </div>
        <div>
          <small>Estimated time to call</small>
          <strong>{open ? `~${estimate.minutes} min` : "Unavailable"}</strong>
        </div>
      </div>
      <p className={styles.issueClosing} id="issue-confirm-warning">
        <Icon name="clock" size={20} />
        <span>
          Closes at{" "}
          <strong>
            {formatClock(snapshot.hours.closes)} · Kuala Lumpur time
          </strong>
          . Unfinished waiting or called tickets expire at closing and do not
          carry over to another day. Estimates exclude travel and your own
          service time.
        </span>
      </p>
      {activeTicket && (
        <p role="status">
          You already have active ticket {activeTicket.displayNumber}. Close
          this sheet and open My Ticket; no new request will be sent.
        </p>
      )}
      {!open && (
        <p role="status">
          Ticketing changed while you were reviewing. No ticket can be issued
          now.
        </p>
      )}
      {uncertain && (
        <p role="status">
          The previous request needs recovery. Close this sheet and use Retry
          same request; do not request another ticket.
        </p>
      )}
      {error && (
        <p role="alert" className={styles.inlineError}>
          {error}
        </p>
      )}
      <div className={styles.issueActions}>
        <button
          type="button"
          className={styles.issueNotNow}
          disabled={busy}
          onClick={() => dialogRef.current?.close()}
        >
          Not Now
        </button>
        <button
          type="button"
          className={styles.issueConfirm}
          disabled={busy || !open || Boolean(activeTicket) || uncertain}
          onClick={onConfirm}
        >
          {busy ? "Getting your ticket…" : "Confirm & Get Ticket"}
        </button>
      </div>
    </dialog>
  );
}
