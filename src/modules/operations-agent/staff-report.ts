import type {
  StaffQueueSnapshot,
  StaffTicketView,
} from "../../lib/contracts/queue";
import {
  analyzeOperations,
  type OperationsOptions,
  type OperationsSnapshot,
} from "./analytics";
import { buildOperationsAdvice } from "./recommendations";

function isTerminal(ticket: StaffTicketView): ticket is StaffTicketView & {
  status: OperationsSnapshot["outcomes"][number]["status"];
} {
  return ticket.status !== "waiting" && ticket.status !== "called";
}

export function getStaffOperationsReport(
  snapshot: StaffQueueSnapshot,
  {
    source = "staff_metrics",
    ...options
  }: OperationsOptions & {
    readonly source?: OperationsSnapshot["source"];
  } = {},
) {
  const recent = snapshot.recent
    .filter(isTerminal)
    .filter((ticket) => ticket.operatingDate === snapshot.operatingDate);
  const current = snapshot.current;
  const report = analyzeOperations(
    {
      stationId: snapshot.stationId,
      operatingDate: snapshot.operatingDate,
      asOf: snapshot.asOf,
      operatingStatus: snapshot.operatingStatus,
      waitingCount: snapshot.waitingCount,
      currentService:
        current?.status === "called" &&
        current.operatingDate === snapshot.operatingDate
          ? { calledAt: current.calledAt }
          : null,
      outcomes: recent.map((ticket) => ({
        operatingDate: ticket.operatingDate,
        status: ticket.status,
        occurredAt:
          ticket.status === "completed"
            ? (ticket.completedAt ?? ticket.updatedAt)
            : ticket.updatedAt,
        calledAt:
          ticket.status === "completed" && ticket.completedAt
            ? ticket.calledAt
            : null,
      })),
      source,
      hours: snapshot.hours ?? null,
    },
    options,
  );

  const { completed, skipped, cancelled, expired } = snapshot.counts;
  const totalTerminalTickets = completed + skipped + cancelled + expired;
  const windowStartsAt =
    Date.parse(report.asOf) - report.metrics.windowMinutes * 60_000;
  // The server orders by updatedAt. A strict comparison also accounts for
  // omitted records sharing the timestamp at the edge of the recent list.
  const oldestReturnedAt = Math.min(
    ...recent.map(({ updatedAt }) => Date.parse(updatedAt)),
  );
  const windowComplete =
    report.operatingStatus !== "unavailable" &&
    (recent.length >= totalTerminalTickets ||
      oldestReturnedAt < windowStartsAt);

  return {
    ...report,
    metrics: {
      ...report.metrics,
      skipRate: windowComplete ? report.metrics.skipRate : null,
    },
    waitEstimate: {
      ...report.waitEstimate,
      dataProvenance:
        source === "staff_metrics"
          ? "Staff queue snapshot. The API returns up to 20 recent terminal tickets."
          : report.waitEstimate.dataProvenance,
    },
    shiftCounts: snapshot.counts,
    history: {
      returnedTerminalTickets: recent.length,
      totalTerminalTickets,
      windowComplete,
    },
    ...buildOperationsAdvice(report),
  };
}

export type StaffOperationsReport = ReturnType<typeof getStaffOperationsReport>;
