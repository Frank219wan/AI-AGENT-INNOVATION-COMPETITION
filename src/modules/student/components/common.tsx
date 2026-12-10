"use client";

import { useStudent } from "../hooks/use-student";
import { formatTime } from "../utilities/time";
import { Icon } from "./icon";
import styles from "../student.module.css";

export function LoadingState() {
  return (
    <div className={styles.loadingState} role="status">
      <span className={styles.loader} />
      Connecting you to your campus queue…
    </div>
  );
}
export function Freshness() {
  const { snapshot, loading, connected, sync, demo } = useStudent();
  return (
    <div className={styles.freshness}>
      <span>
        <i className={connected ? styles.onlineDot : styles.offlineDot} />
        {demo ? "Demo updates " : "Updates "}
        {connected ? "connected" : "disconnected"}
        {snapshot && (
          <small>
            <time dateTime={snapshot.asOf}>
              Updated {formatTime(snapshot.asOf)} MYT
            </time>
          </small>
        )}
      </span>
      <button
        aria-label="Refresh queue"
        disabled={loading}
        onClick={() => void sync.refresh()}
      >
        <Icon name="refresh" size={16} />
        {loading ? "Refreshing" : "Refresh"}
      </button>
    </div>
  );
}
export function EstimateNote() {
  const { snapshot } = useStudent();
  return (
    <div className={styles.estimateNote}>
      <Icon name="clock" size={16} />
      <p>
        {snapshot?.estimate.basis}
        <span>
          {snapshot?.estimate.caveat} Sample size:{" "}
          {snapshot?.estimate.sampleSize}.
        </span>
      </p>
    </div>
  );
}
