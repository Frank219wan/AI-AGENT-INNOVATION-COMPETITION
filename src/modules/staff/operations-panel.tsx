import { useState } from "react";
import type { Announcement } from "@/lib/contracts/approvals";
import type { StaffQueueSnapshot } from "@/lib/contracts/queue";
import { COMPETITION_RULES } from "@/lib/business-rules";
import { Icon } from "./icons";
import { stationTime } from "./queue-panel";

const { congestion, waitEstimate } = COMPETITION_RULES.agent;
// Business Rules v1.2: hours come from the snapshot when the server sends them.
const hoursOf = (snapshot: StaffQueueSnapshot) =>
  snapshot.hours ?? {
    open: COMPETITION_RULES.station.openingTime,
    close: COMPETITION_RULES.station.closingTime,
  };

function getOperations(snapshot: StaffQueueSnapshot) {
  const count = snapshot.waitingCount;
  const notServing = snapshot.operatingStatus === "closed";
  const close = Date.parse(
    `${snapshot.operatingDate}T${hoursOf(snapshot).close}:00+08:00`,
  );
  const remaining = Math.max(
    0,
    Math.floor((close - Date.parse(snapshot.asOf)) / 60_000),
  );
  const capacity = notServing
    ? 0
    : Math.floor(remaining / waitEstimate.fallbackServiceMinutes);
  const risk = Math.max(
    0,
    count + Number(Boolean(snapshot.current)) - capacity,
  );
  const level =
    count >= congestion.criticalFromWaiting
      ? "Critical"
      : count >= congestion.highFromWaiting
        ? "High"
        : count >= congestion.normalFromWaiting
          ? "Normal"
          : "Low";
  return {
    risk,
    level,
    capacity,
    message: notServing
      ? "The station is closed."
      : risk > 0
        ? "The remaining shift may be too short to serve everyone. Review a closing notice."
        : count >= congestion.highFromWaiting
          ? "Keep an eye on the queue and review a notice if delays continue."
          : "The queue is within expected limits. Continue serving in arrival order.",
  };
}

function startDraft(snapshot: StaffQueueSnapshot, risk: number) {
  const { open, close } = hoursOf(snapshot);
  if (snapshot.operatingStatus === "closed") {
    return `The parcel station is closed. Please request a new ticket during the next shift from ${open} to ${close}.`;
  }
  return risk > 0
    ? `The parcel station closes at ${close}. Some tickets may expire before service. If yours expires, please request a new ticket during the next shift.`
    : `The parcel station closes at ${close}. Please have your ticket ready when called. Any unfinished tickets will expire at closing.`;
}

export function OperationsPreview({
  snapshot,
  onOpen,
}: {
  snapshot: StaffQueueSnapshot;
  onOpen: () => void;
}) {
  const { message, level } = getOperations(snapshot);
  return (
    <section className="pf-ops-preview">
      <div className="pf-ops-heading">
        <div className="pf-ops-icon">
          <Icon name="bot" size={23} />
        </div>
        <div>
          <h2>Operations Agent</h2>
          <small>{level} congestion · Demo</small>
        </div>
      </div>
      <p>{message}</p>
      <button className="pf-text-btn" onClick={onOpen}>
        View operations <Icon name="arrow" size={16} />
      </button>
    </section>
  );
}

export function OperationsPanel({
  snapshot,
  busy,
  published,
  onReview,
}: {
  snapshot: StaffQueueSnapshot;
  busy: boolean;
  published: Announcement[];
  onReview: (text: string) => void;
}) {
  const operations = getOperations(snapshot);
  const [draft, setDraft] = useState(() =>
    startDraft(snapshot, operations.risk),
  );
  return (
    <div className="pf-columns">
      <section className="pf-panel pf-pad">
        <h2>Announcement draft</h2>
        <p>Review the exact text before publishing it to the station.</p>
        <form
          className="pf-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (draft.trim()) onReview(draft);
          }}
        >
          <label htmlFor="pf-draft">Announcement text</label>
          <textarea
            id="pf-draft"
            rows={5}
            value={draft}
            maxLength={500}
            required
            onChange={(e) => setDraft(e.target.value)}
          />
          <small className="pf-char-count">{draft.length} / 500</small>
          <div className="pf-form-actions">
            <button
              type="button"
              className="pf-btn"
              disabled={busy}
              onClick={() => setDraft(startDraft(snapshot, operations.risk))}
            >
              <Icon name="sparkle" size={16} />
              Use suggested copy
            </button>
            <button
              className="pf-btn pf-primary"
              disabled={busy || !draft.trim()}
            >
              Review announcement <Icon name="arrow" size={16} />
            </button>
          </div>
        </form>
        <div className="pf-published">
          <h3>Published this session</h3>
          {published.length ? (
            <ol>
              {published.map((item) => (
                <li key={item.id}>
                  <time dateTime={item.publishedAt}>
                    {stationTime.format(new Date(item.publishedAt))}
                  </time>
                  <p>{item.text}</p>
                </li>
              ))}
            </ol>
          ) : (
            <p>No demo announcements published yet.</p>
          )}
        </div>
      </section>
      <section className="pf-panel pf-pad pf-insights">
        <div className="pf-ops-heading">
          <div className="pf-ops-icon">
            <Icon name="bot" size={23} />
          </div>
          <h2>Shift analysis</h2>
        </div>
        <dl>
          <div>
            <dt>Congestion</dt>
            <dd>{operations.level}</dd>
          </div>
          <div>
            <dt>Estimated remaining pickups</dt>
            <dd>{operations.capacity}</dd>
          </div>
          <div>
            <dt>At risk of expiring</dt>
            <dd>{operations.risk}</dd>
          </div>
          <div>
            <dt>Expired this shift</dt>
            <dd>{snapshot.counts.expired}</dd>
          </div>
        </dl>
        <p>{operations.message}</p>
        <small>
          Mock analysis uses an assumed {waitEstimate.fallbackServiceMinutes}{" "}
          min per pickup.
        </small>
      </section>
    </div>
  );
}
