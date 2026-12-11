import { useState } from "react";
import type { Announcement } from "@/lib/contracts/approvals";
import { getOperationsAnnouncementText } from "../operations-agent/recommendations";
import type { StaffOperationsReport } from "../operations-agent/staff-report";
import { Icon } from "./icons";
import { stationTime } from "./queue-panel";

const minutesFormat = new Intl.NumberFormat("en-GB", {
  maximumFractionDigits: 1,
});
const percentFormat = new Intl.NumberFormat("en-GB", {
  style: "percent",
  maximumFractionDigits: 1,
});

function formatMinutes(minutes: number | null) {
  if (minutes === null) return "Unavailable";
  if (minutes > 0 && minutes < 1) return "<1 min";
  return `${minutesFormat.format(minutes)} min`;
}

function formatCongestion(level: StaffOperationsReport["congestion"]["level"]) {
  return level.charAt(0).toUpperCase() + level.slice(1);
}

function getWaitContext(operations: StaffOperationsReport) {
  const { basis, sampleSize, caveat } = operations.waitEstimate;
  if (basis === "insufficient_data") return caveat;
  const samples = `${sampleSize} valid completion${sampleSize === 1 ? "" : "s"}`;
  const pace = formatMinutes(operations.metrics.servicePaceMinutes);
  return basis === "recent_service"
    ? `Median service pace is ${pace} per pickup from ${samples}.`
    : `Assumes ${pace} per pickup (${samples}).`;
}

export function OperationsPreview({
  operations,
  demo,
  onOpen,
}: {
  operations: StaffOperationsReport;
  demo: boolean;
  onOpen: () => void;
}) {
  const status =
    operations.operatingStatus === "unavailable"
      ? "Analysis unavailable"
      : operations.operatingStatus === "closed"
        ? "Station closed"
        : `${formatCongestion(operations.congestion.level)} congestion`;
  return (
    <section className="pf-ops-preview">
      <div className="pf-ops-heading">
        <div className="pf-ops-icon">
          <Icon name="bot" size={23} />
        </div>
        <div>
          <h2>Operations Agent</h2>
          <small>
            {status} · {demo ? "Demo" : "Live queue"}
          </small>
        </div>
      </div>
      <p>
        {operations.staffRecommendations[0] ??
          "The queue is within expected limits. Continue serving in arrival order."}
      </p>
      <button className="pf-text-btn" onClick={onOpen}>
        View operations <Icon name="arrow" size={16} />
      </button>
    </section>
  );
}

export function OperationsPanel({
  operations,
  demo,
  busy,
  published,
  onReview,
}: {
  operations: StaffOperationsReport;
  demo: boolean;
  busy: boolean;
  published: Announcement[];
  onReview: (text: string) => void;
}) {
  const { closing, congestion, history, metrics, shiftCounts, waitEstimate } =
    operations;
  const suggestion = getOperationsAnnouncementText(operations) ?? "";
  const [draft, setDraft] = useState(suggestion);
  const unavailable = operations.operatingStatus === "unavailable";
  const serving = waitEstimate.minutes !== null;
  const shiftTotals = unavailable ? null : shiftCounts;
  const atRisk =
    closing.estimatedUnservedWaiting + Number(closing.calledAtRisk);
  return (
    <div className="pf-columns">
      <section className="pf-panel pf-pad">
        <h2>Announcement draft</h2>
        <p>Review the exact text before publishing it to the station.</p>
        <form
          className="pf-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (!busy && draft.trim()) onReview(draft);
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
              disabled={busy || !suggestion}
              onClick={() => setDraft(suggestion)}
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
            <p>
              {demo
                ? "No demo announcements published yet."
                : "No announcements published in this session."}
            </p>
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
            <dd>
              {serving ? formatCongestion(congestion.level) : "Unavailable"}
            </dd>
          </div>
          <div>
            <dt>Estimated time to call</dt>
            <dd>{formatMinutes(waitEstimate.minutes)}</dd>
          </div>
          <div>
            <dt>Time until closing</dt>
            <dd>{formatMinutes(serving ? closing.remainingMinutes : null)}</dd>
          </div>
          <div>
            <dt>Estimated pickup slots for waiting tickets</dt>
            <dd>
              {unavailable ? "Unavailable" : closing.estimatedWaitingCapacity}
            </dd>
          </div>
          <div>
            <dt>At risk of expiring</dt>
            <dd>
              {unavailable ? "Unavailable" : atRisk}
              {closing.calledAtRisk && <small>Includes the current call</small>}
            </dd>
          </div>
          <div>
            <dt>Completed this shift</dt>
            <dd>{shiftTotals?.completed ?? "Unavailable"}</dd>
          </div>
          <div>
            <dt>Skipped this shift</dt>
            <dd>{shiftTotals?.skipped ?? "Unavailable"}</dd>
          </div>
          <div>
            <dt>Cancelled this shift</dt>
            <dd>{shiftTotals?.cancelled ?? "Unavailable"}</dd>
          </div>
          <div>
            <dt>Expired this shift</dt>
            <dd>{shiftTotals?.expired ?? "Unavailable"}</dd>
          </div>
          <div>
            <dt>Skip rate over {metrics.windowMinutes} min</dt>
            <dd>
              {metrics.skipRate === null
                ? "Unavailable"
                : percentFormat.format(metrics.skipRate)}
            </dd>
          </div>
        </dl>
        {operations.staffRecommendations.map((recommendation) => (
          <p key={recommendation}>{recommendation}</p>
        ))}
        <small>{getWaitContext(operations)}</small>
        {!demo && (
          <small>
            Live history includes up to 20 recent completed, skipped, cancelled,
            or expired tickets.
            {!history.windowComplete &&
              " The skip rate is unavailable because the window is incomplete."}
          </small>
        )}
      </section>
    </div>
  );
}
