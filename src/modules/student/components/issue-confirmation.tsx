"use client";
import type { RefObject } from "react";
import type { StudentSnapshot } from "../types";
import { LocaleSwitcher, useLocale } from "../i18n/provider";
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
  const { t, feedback, clock } = useLocale();
  const open = queue.operatingStatus === "open";
  return (
    <dialog
      ref={dialogRef}
      className={styles.issueDialog}
      aria-labelledby="issue-confirm-heading"
      aria-describedby="issue-confirm-warning"
      onCancel={(e) => {
        if (busy) e.preventDefault();
      }}
      onClose={onClose}
      onKeyDown={(e) => {
        if (e.key !== "Tab") return;
        const controls = e.currentTarget.querySelectorAll<HTMLButtonElement>(
          "button:not(:disabled)",
        );
        const first = controls[0],
          last = controls[controls.length - 1];
        if (
          (!e.shiftKey && document.activeElement === last) ||
          (e.shiftKey && document.activeElement === first)
        ) {
          e.preventDefault();
          (e.shiftKey ? last : first)?.focus();
        }
      }}
      onClick={(e) => {
        if (!busy && e.target === e.currentTarget) {
          const b = e.currentTarget.getBoundingClientRect();
          if (
            e.clientX < b.left ||
            e.clientX > b.right ||
            e.clientY < b.top ||
            e.clientY > b.bottom
          )
            dialogRef.current?.close();
        }
      }}
    >
      <div className={styles.dialogTop}>
        <LocaleSwitcher />
        <button
          type="button"
          className={styles.closeButton}
          aria-label={t("confirm.close")}
          disabled={busy}
          onClick={() => dialogRef.current?.close()}
        >
          ×
        </button>
      </div>
      <h2 id="issue-confirm-heading">{t("confirm.title")}</h2>
      <p>{t("confirm.detail")}</p>
      <div className={styles.confirmStation}>
        <strong>{queue.stationName}</strong>
        <span>{t(`status.${queue.operatingStatus}`)}</span>
      </div>
      <dl className={styles.queueMetrics}>
        <div>
          <dt>{t("queue.waiting")}</dt>
          <dd>{queue.waitingCount}</dd>
        </div>
        <div>
          <dt>{t("queue.wait")}</dt>
          <dd>
            {open
              ? `~${t("duration.minutes", { count: estimate.minutes })}`
              : "—"}
          </dd>
        </div>
      </dl>
      <p className={styles.dialogWarning} id="issue-confirm-warning">
        <Icon name="clock" size={20} />
        <span>
          {t("confirm.warning", { closes: clock(snapshot.hours.closes) })}
        </span>
      </p>
      {activeTicket && (
        <p role="status">
          {t("confirm.active", { number: activeTicket.displayNumber })}
        </p>
      )}
      {!open && <p role="status">{t("confirm.closed")}</p>}
      {uncertain && <p role="status">{t("confirm.unknown")}</p>}
      {error && (
        <p role="alert" className={styles.inlineError}>
          {feedback(error)}
        </p>
      )}
      <div className={styles.dialogActions}>
        <button
          type="button"
          className={styles.secondaryButton}
          disabled={busy}
          onClick={() => dialogRef.current?.close()}
        >
          {t("confirm.no")}
        </button>
        <button
          type="button"
          className={styles.primaryButton}
          disabled={busy || !open || Boolean(activeTicket) || uncertain}
          onClick={onConfirm}
        >
          {t(busy ? "home.issue.busy" : "confirm.yes")}
        </button>
      </div>
    </dialog>
  );
}
