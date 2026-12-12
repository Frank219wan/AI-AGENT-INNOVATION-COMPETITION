"use client";

import { useI18n } from "@/lib/i18n/context";
import { useStudent } from "../hooks/use-student";
import { formatTime } from "../utilities/time";
import { Icon } from "./icon";
import styles from "../student.module.css";

export function LoadingState() {
  const { error, loading } = useStudent();
  const { t } = useI18n();
  return (
    <div className={styles.loadingState} role="status">
      {loading && <span className={styles.loader} />}
      {!loading && error
        ? t(
            "Student service unavailable. Use Retry refresh above; no Mock fallback is active.",
          )
        : t("Connecting you to your campus queue…")}
    </div>
  );
}
export function Freshness() {
  const { snapshot, loading, connected, sync, demo } = useStudent();
  const { t } = useI18n();
  return (
    <div className={styles.freshness}>
      <span>
        <i className={connected ? styles.onlineDot : styles.offlineDot} />
        {demo
          ? connected
            ? t("Demo updates connected")
            : t("Demo updates disconnected")
          : connected
            ? t("Live updates connected")
            : t("HTTP updates · Realtime unavailable")}
        {snapshot && (
          <small>
            <time dateTime={snapshot.asOf}>
              {t("Updated {time} MYT", { time: formatTime(snapshot.asOf) })}
            </time>
          </small>
        )}
      </span>
      <button
        aria-label={t("Refresh queue")}
        disabled={loading}
        onClick={() => void sync.refresh()}
      >
        <Icon name="refresh" size={16} />
        {loading ? t("Refreshing") : t("Refresh")}
      </button>
    </div>
  );
}
export function EstimateNote() {
  const { snapshot } = useStudent();
  const { t, tm } = useI18n();
  return (
    <div className={styles.estimateNote}>
      <Icon name="clock" size={16} />
      <p>
        {tm(snapshot?.estimate.basis ?? "")}
        <span>
          {tm(snapshot?.estimate.caveat ?? "")}{" "}
          {t("Sample size: {count}.", {
            count: snapshot?.estimate.sampleSize ?? "—",
          })}
        </span>
      </p>
    </div>
  );
}
// Latest station announcement, published by staff only after they confirmed
// the exact text. Staff wording is shown verbatim, never translated or edited.
export function StationAnnouncement() {
  const { snapshot } = useStudent();
  const { t } = useI18n();
  const text = snapshot?.queue.announcement?.trim();
  if (!text) return null;
  return (
    <aside
      className={styles.announcement}
      role="note"
      aria-label={t("Station announcement")}
    >
      <Icon name="spark" size={16} />
      <p>
        <strong>{t("Station announcement")}</strong>
        <span>{text}</span>
      </p>
    </aside>
  );
}
