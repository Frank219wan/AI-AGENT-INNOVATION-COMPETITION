"use client";
import { useStudent } from "../hooks/use-student";
import { useLocale } from "../i18n/provider";
import { Icon } from "./icon";
import styles from "../student.module.css";
export function LoadingState() {
  const { error, loading } = useStudent();
  const { t } = useLocale();
  return (
    <section className={styles.emptyState} role="status">
      <Icon name={error ? "wifi" : "clock"} size={28} />
      <h1>{t(error && !loading ? "unavailable" : "loading")}</h1>
      <p>{t(error && !loading ? "unavailable.detail" : "loading.detail")}</p>
    </section>
  );
}
export function Freshness() {
  const { snapshot, loading, connected, sync, demo } = useStudent();
  const { t, time } = useLocale();
  return (
    <div className={styles.freshness}>
      <div>
        <span className={styles.connection}>
          <i className={connected ? styles.onlineDot : styles.offlineDot} />
          {t(
            demo
              ? connected
                ? "connection.demo"
                : "connection.demo.offline"
              : connected
                ? "connection.realtime"
                : "connection.http",
          )}
        </span>
        {snapshot && (
          <time dateTime={snapshot.asOf}>
            {t("freshness.updated", { time: time(snapshot.asOf) })}
          </time>
        )}
      </div>
      <button
        type="button"
        aria-label={t("refresh")}
        disabled={loading}
        onClick={() => void sync.refresh()}
      >
        <Icon name="refresh" size={16} />
        {t(loading ? "refresh.busy" : "refresh.short")}
      </button>
    </div>
  );
}
export function EstimateNote() {
  const { snapshot } = useStudent();
  const { t } = useLocale();
  return (
    <details className={styles.estimateNote}>
      <summary>{t("estimate.title")}</summary>
      <p>
        {t("estimate.basis")}{" "}
        {t("estimate.note", { count: snapshot?.estimate.sampleSize ?? 0 })}
      </p>
    </details>
  );
}
// Latest station announcement, published by staff only after they confirmed
// the exact text. Staff wording is shown verbatim, never translated or edited.
export function StationAnnouncement() {
  const { snapshot } = useStudent();
  const { t } = useLocale();
  const text = snapshot?.queue.announcement?.trim();
  if (!text) return null;
  return (
    <aside
      className={styles.announcement}
      role="note"
      aria-label={t("announcement.station")}
    >
      <Icon name="spark" size={16} />
      <p>
        <strong>{t("announcement.station")}</strong>
        <span>{text}</span>
      </p>
    </aside>
  );
}
