import { z } from "zod";
import { COMPETITION_RULES } from "../../lib/business-rules";
import type { WaitEstimate } from "../../lib/contracts/agents";
import type { TicketStatus } from "../../lib/contracts/common";
import type { QueueSummary } from "../../lib/contracts/queue";

type TerminalStatus = Exclude<TicketStatus, "waiting" | "called">;

export interface OperationsSnapshot {
  readonly stationId: QueueSummary["stationId"];
  readonly operatingDate: QueueSummary["operatingDate"];
  readonly asOf: string;
  readonly operatingStatus: QueueSummary["operatingStatus"];
  readonly waitingCount: QueueSummary["waitingCount"];
  readonly currentService: { readonly calledAt: string | null } | null;
  readonly outcomes: readonly {
    readonly operatingDate: string;
    readonly status: TerminalStatus;
    readonly occurredAt: string;
    readonly calledAt?: string | null;
  }[];
  readonly source: "synthetic" | "staff_metrics";
  // Business Rules v1.2: the Manager-set daily window; defaults to 14:00–17:00.
  readonly hours?: { readonly open: string; readonly close: string } | null;
}

export interface OperationsOptions {
  readonly windowMinutes?: number;
  readonly dashboardActive?: boolean;
  readonly lastAnalysisAt?: string;
}

const minuteMs = 60_000;
const dayMs = 24 * 60 * minuteMs;
const { station, agent } = COMPETITION_RULES;
const timestampSchema = z.iso.datetime({ offset: true });
const stationClock = new Intl.DateTimeFormat("en-GB", {
  timeZone: station.timezone,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

function parseTimestamp(value: string | null | undefined): number | null {
  const parsed = timestampSchema.safeParse(value);
  if (!parsed.success) return null;
  const time = Date.parse(parsed.data);
  return Number.isFinite(time) ? time : null;
}

function stationDay(
  at: number,
  hours: { open: string; close: string } = {
    open: station.openingTime,
    close: station.closingTime,
  },
) {
  const parts = Object.fromEntries(
    stationClock.formatToParts(at).map(({ type, value }) => [type, value]),
  );
  const date = `${parts.year}-${parts.month}-${parts.day}`;
  const localSeconds =
    Number(parts.hour) * 3600 +
    Number(parts.minute) * 60 +
    Number(parts.second);
  // The competition station is in Kuala Lumpur, where the offset is fixed.
  const midnight = Math.floor(at / 1000) * 1000 - localSeconds * 1000;
  const hoursToMilliseconds = (time: string) => {
    const [hours, minutes] = time.split(":").map(Number);
    return (hours * 60 + minutes) * minuteMs;
  };
  return {
    date,
    midnight,
    opens: midnight + hoursToMilliseconds(hours.open),
    closes: midnight + hoursToMilliseconds(hours.close),
    hours,
  };
}

/** Analyze station metrics without ticket or customer identifiers. The caller owns the clock and cooldown state. */
export function analyzeOperations(
  snapshot: OperationsSnapshot,
  options: OperationsOptions = {},
) {
  const at = parseTimestamp(snapshot.asOf);
  if (at === null) throw new RangeError("asOf must be an ISO datetime.");

  const {
    windowMinutes = 30,
    dashboardActive = false,
    lastAnalysisAt,
  } = options;
  if (!Number.isSafeInteger(windowMinutes) || windowMinutes <= 0) {
    throw new RangeError("windowMinutes must be a positive integer.");
  }
  if (
    !Number.isSafeInteger(snapshot.waitingCount) ||
    snapshot.waitingCount < 0
  ) {
    throw new RangeError("waitingCount must be a nonnegative integer.");
  }

  const day = stationDay(at, snapshot.hours ?? undefined);
  const currentDay = snapshot.operatingDate === day.date;
  const duringHours = at >= day.opens && at < day.closes;
  const operatingStatus = !currentDay
    ? "unavailable"
    : duringHours
      ? snapshot.operatingStatus
      : "closed";
  const serving = operatingStatus === "open" || operatingStatus === "paused";
  const waitingCount = serving ? snapshot.waitingCount : 0;
  const currentService = serving ? snapshot.currentService : null;
  const asOf = new Date(at).toISOString();
  const windowStartsAt = at - windowMinutes * minuteMs;
  const counts = { completed: 0, skipped: 0, cancelled: 0, expired: 0 };
  const durations: { completedAt: number; milliseconds: number }[] = [];

  for (const outcome of snapshot.outcomes) {
    if (outcome.operatingDate !== day.date) continue;
    const occurredAt = parseTimestamp(outcome.occurredAt);
    if (occurredAt === null || occurredAt < day.midnight || occurredAt > at) {
      continue;
    }

    if (occurredAt >= windowStartsAt) counts[outcome.status] += 1;

    if (outcome.status === "completed" && occurredAt < day.closes) {
      const calledAt = parseTimestamp(outcome.calledAt);
      if (calledAt !== null && calledAt >= day.opens && calledAt < occurredAt) {
        durations.push({
          completedAt: occurredAt,
          milliseconds: occurredAt - calledAt,
        });
      }
    }
  }

  const {
    maxRecentDurations,
    minimumObservationsForMedian,
    fallbackServiceMinutes,
  } = agent.waitEstimate;
  const samples = durations
    .sort((first, second) => second.completedAt - first.completedAt)
    .slice(0, maxRecentDurations)
    .map(({ milliseconds }) => milliseconds)
    .sort((first, second) => first - second);
  const sampleSize = samples.length;
  const useMedian = sampleSize >= minimumObservationsForMedian;
  const servicePaceBasis = useMedian ? "recent_service" : "fallback";
  const middle = Math.floor(sampleSize / 2);
  const serviceMs = useMedian
    ? (samples[middle] + samples[Math.floor((sampleSize - 1) / 2)]) / 2
    : fallbackServiceMinutes * minuteMs;

  const calledAt = parseTimestamp(currentService?.calledAt);
  const knownCallTime =
    calledAt !== null && calledAt >= day.opens && calledAt <= at;
  const elapsedServiceMs = knownCallTime ? at - calledAt : 0;
  const remainingCalledMs = currentService
    ? Math.max(0, serviceMs - elapsedServiceMs)
    : 0;
  const waitMinutes = serving
    ? (waitingCount * serviceMs + remainingCalledMs) / minuteMs
    : null;

  const caveats = [
    "Time to call excludes travel and your own service time.",
    ...(currentService && !knownCallTime
      ? [
          "The current call time is unavailable, so a full estimated service slot was included.",
        ]
      : []),
    ...(operatingStatus === "paused" ? ["New ticket issuance is paused."] : []),
  ];
  const waitEstimate: WaitEstimate = {
    minutes: waitMinutes,
    basis: serving ? servicePaceBasis : "insufficient_data",
    sampleSize,
    remainingCalledMinutes: remainingCalledMs / minuteMs,
    dataProvenance:
      snapshot.source === "synthetic"
        ? "Synthetic Operations Agent snapshot."
        : "Staff operations metrics snapshot.",
    uncertainty: useMedian
      ? "The median of recent completions estimates service pace. Individual service times vary."
      : `Assumes ${fallbackServiceMinutes} minutes per ticket because fewer than ${minimumObservationsForMedian} valid completions are available.`,
    caveat: serving
      ? caveats.join(" ")
      : currentDay
        ? `The station is closed. Daily operating hours are ${day.hours.open}–${day.hours.close}.`
        : "The queue snapshot is from another operating day. Refresh it for a current estimate.",
    asOf,
  };

  const policy = agent.congestion;
  const level =
    waitingCount >= policy.criticalFromWaiting
      ? "critical"
      : waitingCount >= policy.highFromWaiting
        ? "high"
        : waitingCount >= policy.normalFromWaiting
          ? "normal"
          : "low";
  const triggers: ("queue_depth" | "estimated_wait")[] = [];
  if (level === "high" || level === "critical") triggers.push("queue_depth");
  if (
    waitMinutes !== null &&
    waitMinutes >= policy.analysisFromEstimatedMinutes
  ) {
    triggers.push("estimated_wait");
  }

  const priorAnalysis = parseTimestamp(lastAnalysisAt);
  const repeatAfter =
    priorAnalysis !== null &&
    priorAnalysis >= day.midnight &&
    priorAnalysis < day.midnight + dayMs
      ? priorAnalysis + policy.analysisCooldownMinutes * minuteMs
      : null;
  const eligible = serving && dashboardActive && triggers.length > 0;
  const analysisDue = eligible && (repeatAfter === null || at >= repeatAfter);
  const nextAnalysisAt =
    eligible &&
    repeatAfter !== null &&
    at < repeatAfter &&
    repeatAfter < day.closes
      ? new Date(repeatAfter).toISOString()
      : null;

  const remainingMs = serving ? day.closes - at : 0;
  // A service completing exactly at closing is unfinished under the competition rules.
  const estimatedWaitingCapacity = Math.max(
    0,
    Math.ceil((remainingMs - remainingCalledMs) / serviceMs) - 1,
  );
  const handledCount = counts.completed + counts.skipped;

  return {
    stationId: snapshot.stationId,
    operatingDate: day.date,
    operatingStatus,
    asOf,
    hours: { open: day.hours.open, close: day.hours.close },
    metrics: {
      waitingCount,
      completedCount: counts.completed,
      skippedCount: counts.skipped,
      cancelledCount: counts.cancelled,
      expiredCount: counts.expired,
      skipRate: handledCount ? counts.skipped / handledCount : null,
      servicePaceMinutes: serviceMs / minuteMs,
      servicePaceBasis,
      windowMinutes,
    },
    waitEstimate,
    congestion: { level, triggers, analysisDue, nextAnalysisAt },
    closing: {
      closesAt: new Date(day.closes).toISOString(),
      remainingMinutes: remainingMs / minuteMs,
      estimatedWaitingCapacity,
      estimatedUnservedWaiting: Math.max(
        0,
        waitingCount - estimatedWaitingCapacity,
      ),
      calledAtRisk: currentService !== null && remainingCalledMs >= remainingMs,
    },
  };
}

export type OperationsReport = ReturnType<typeof analyzeOperations>;
