import { useState } from "react";
import type {
  Announcement,
  CurrentAnnouncement,
} from "@/lib/contracts/approvals";
import { getOperationsAnnouncementText } from "../operations-agent/recommendations";
import type { StaffOperationsReport } from "../operations-agent/staff-report";
import { useI18n } from "@/lib/i18n/context";
import { msg, type MessageVars } from "@/lib/i18n/translate";
import { Icon } from "./icons";
import { stationTime } from "./queue-panel";

const minutesFormat = new Intl.NumberFormat("en-GB", {
  maximumFractionDigits: 1,
});
const percentFormat = new Intl.NumberFormat("en-GB", {
  style: "percent",
  maximumFractionDigits: 1,
});

type T = (text: string, vars?: MessageVars) => string;

const congestionLabels: Record<string, string> = {
  low: msg("Low"),
  normal: msg("Normal"),
  high: msg("High"),
  critical: msg("Critical"),
};

function formatMinutes(t: T, minutes: number | null) {
  if (minutes === null) return t("Unavailable");
  if (minutes > 0 && minutes < 1) return t("<1 min");
  return t("{minutes} min", { minutes: minutesFormat.format(minutes) });
}

function formatCongestion(
  t: T,
  level: StaffOperationsReport["congestion"]["level"],
) {
  return congestionLabels[level]
    ? t(congestionLabels[level])
    : level.charAt(0).toUpperCase() + level.slice(1);
}

function getWaitContext(
  t: T,
  tm: (message: string) => string,
  operations: StaffOperationsReport,
) {
  const { basis, sampleSize, caveat } = operations.waitEstimate;
  if (basis === "insufficient_data") return tm(caveat);
  const samples =
    sampleSize === 1
      ? t("1 valid completion")
      : t("{count} valid completions", { count: sampleSize });
  const pace = formatMinutes(t, operations.metrics.servicePaceMinutes);
  return basis === "recent_service"
    ? t("Median service pace is {pace} per pickup from {samples}.", {
        pace,
        samples,
      })
    : t("Assumes {pace} per pickup ({samples}).", { pace, samples });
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
  const { t, tm } = useI18n();
  const status =
    operations.operatingStatus === "unavailable"
      ? t("Analysis unavailable")
      : operations.operatingStatus === "closed"
        ? t("Station closed")
        : t("{level} congestion", {
            level: formatCongestion(t, operations.congestion.level),
          });
  return (
    <section className="pf-ops-preview">
      <div className="pf-ops-heading">
        <div className="pf-ops-icon">
          <Icon name="bot" size={23} />
        </div>
        <div>
          <h2>{t("Operations Agent")}</h2>
          <small>
            {status} · {demo ? t("Demo") : t("Live queue")}
          </small>
        </div>
      </div>
      <p>
        {tm(
          operations.staffRecommendations[0] ??
            "The queue is within expected limits. Continue serving in arrival order.",
        )}
      </p>
      <button className="pf-text-btn" onClick={onOpen}>
        {t("View operations")} <Icon name="arrow" size={16} />
      </button>
    </section>
  );
}

export function OperationsPanel({
  operations,
  demo,
  busy,
  published,
  live,
  onReview,
  onWithdraw,
}: {
  operations: StaffOperationsReport;
  demo: boolean;
  busy: boolean;
  published: Announcement[];
  live: CurrentAnnouncement | null;
  onReview: (text: string) => void;
  onWithdraw: (announcement: CurrentAnnouncement) => void;
}) {
  const { closing, congestion, history, metrics, shiftCounts, waitEstimate } =
    operations;
  const { t, tm } = useI18n();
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
        <div className="pf-live-announcement" aria-labelledby="pf-live-title">
          <h2 id="pf-live-title">{t("Live announcement")}</h2>
          {live ? (
            <>
              <p className="pf-live-meta">
                {t("Published {time}", {
                  time: stationTime.format(new Date(live.publishedAt)),
                })}{" "}
                ·{" "}
                {live.visibleToStudents
                  ? t("Students see it today")
                  : t("Hidden from students (published on an earlier day)")}
              </p>
              <blockquote>{live.text}</blockquote>
              <div className="pf-form-actions">
                <button
                  type="button"
                  className="pf-btn"
                  disabled={busy}
                  onClick={() => {
                    setDraft(live.text);
                    document.getElementById("pf-draft")?.focus();
                  }}
                >
                  {t("Edit")}
                </button>
                <button
                  type="button"
                  className="pf-btn"
                  disabled={busy}
                  onClick={() => onWithdraw(live)}
                >
                  {t("Withdraw")}
                </button>
              </div>
            </>
          ) : (
            <p className="pf-live-meta">
              {t("No announcement is live. Students see none.")}
            </p>
          )}
        </div>
        <h2>{t("Announcement draft")}</h2>
        <p>{t("Review the exact text before publishing it to the station.")}</p>
        <form
          className="pf-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (!busy && draft.trim()) onReview(draft);
          }}
        >
          <label htmlFor="pf-draft">{t("Announcement text")}</label>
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
              {t("Use suggested copy")}
            </button>
            <button
              className="pf-btn pf-primary"
              disabled={busy || !draft.trim()}
            >
              {t("Review announcement")} <Icon name="arrow" size={16} />
            </button>
          </div>
        </form>
        <div className="pf-published">
          <h3>{t("Published this session")}</h3>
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
                ? t("No demo announcements published yet.")
                : t("No announcements published in this session.")}
            </p>
          )}
        </div>
      </section>
      <section className="pf-panel pf-pad pf-insights">
        <div className="pf-ops-heading">
          <div className="pf-ops-icon">
            <Icon name="bot" size={23} />
          </div>
          <h2>{t("Shift analysis")}</h2>
        </div>
        <dl>
          <div>
            <dt>{t("Congestion")}</dt>
            <dd>
              {serving
                ? formatCongestion(t, congestion.level)
                : t("Unavailable")}
            </dd>
          </div>
          <div>
            <dt>{t("Estimated time to call")}</dt>
            <dd>{formatMinutes(t, waitEstimate.minutes)}</dd>
          </div>
          <div>
            <dt>{t("Time until closing")}</dt>
            <dd>
              {formatMinutes(t, serving ? closing.remainingMinutes : null)}
            </dd>
          </div>
          <div>
            <dt>{t("Estimated pickup slots for waiting tickets")}</dt>
            <dd>
              {unavailable
                ? t("Unavailable")
                : closing.estimatedWaitingCapacity}
            </dd>
          </div>
          <div>
            <dt>{t("At risk of expiring")}</dt>
            <dd>
              {unavailable ? t("Unavailable") : atRisk}
              {closing.calledAtRisk && (
                <small>{t("Includes the current call")}</small>
              )}
            </dd>
          </div>
          <div>
            <dt>{t("Completed this shift")}</dt>
            <dd>{shiftTotals?.completed ?? t("Unavailable")}</dd>
          </div>
          <div>
            <dt>{t("Skipped this shift")}</dt>
            <dd>{shiftTotals?.skipped ?? t("Unavailable")}</dd>
          </div>
          <div>
            <dt>{t("Cancelled this shift")}</dt>
            <dd>{shiftTotals?.cancelled ?? t("Unavailable")}</dd>
          </div>
          <div>
            <dt>{t("Expired this shift")}</dt>
            <dd>{shiftTotals?.expired ?? t("Unavailable")}</dd>
          </div>
          <div>
            <dt>
              {t("Skip rate over {minutes} min", {
                minutes: metrics.windowMinutes,
              })}
            </dt>
            <dd>
              {metrics.skipRate === null
                ? t("Unavailable")
                : percentFormat.format(metrics.skipRate)}
            </dd>
          </div>
        </dl>
        {operations.staffRecommendations.map((recommendation) => (
          <p key={recommendation}>{tm(recommendation)}</p>
        ))}
        <small>{getWaitContext(t, tm, operations)}</small>
        {!demo && (
          <small>
            {t(
              "Live history includes up to 20 recent completed, skipped, cancelled, or expired tickets.",
            )}
            {!history.windowComplete &&
              ` ${t("The skip rate is unavailable because the window is incomplete.")}`}
          </small>
        )}
      </section>
    </div>
  );
}
