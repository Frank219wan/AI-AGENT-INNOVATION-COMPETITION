import { mockQueueSummary } from "../../lib/mocks/fixtures";
import {
  analyzeOperations,
  type OperationsOptions,
  type OperationsSnapshot,
} from "./analytics";
import { createOperationsMetricsTool } from "./metrics-tool";
import { buildOperationsAdvice } from "./recommendations";

const { stationId, operatingDate } = mockQueueSummary;

// A fixed local 16:55 snapshot keeps the demo independent of the current clock.
const snapshot: OperationsSnapshot = {
  stationId,
  operatingDate,
  asOf: `${operatingDate}T08:55:00.000Z`,
  operatingStatus: "open",
  waitingCount: 18,
  currentService: { calledAt: `${operatingDate}T08:54:00.000Z` },
  source: "synthetic",
  outcomes: [
    ...[30, 34, 38, 42, 46].map((minute) => ({
      operatingDate,
      status: "completed" as const,
      calledAt: `${operatingDate}T08:${minute - 2}:00.000Z`,
      occurredAt: `${operatingDate}T08:${minute}:00.000Z`,
    })),
    {
      operatingDate,
      status: "skipped",
      occurredAt: `${operatingDate}T08:50:00.000Z`,
    },
    {
      operatingDate,
      status: "cancelled",
      occurredAt: `${operatingDate}T08:51:00.000Z`,
    },
  ],
};

/** Read-only mock for the single competition station. */
export function getMockOperationsReport(
  input: { readonly stationId: string; readonly windowMinutes: number },
  dashboard: Pick<OperationsOptions, "dashboardActive" | "lastAnalysisAt"> = {},
) {
  if (input.stationId !== stationId) {
    throw new RangeError("Unknown synthetic station.");
  }
  const report = analyzeOperations(snapshot, {
    ...dashboard,
    windowMinutes: input.windowMinutes,
  });
  return { ...report, ...buildOperationsAdvice(report) };
}

export function createMockOperationsMetricsTool() {
  return createOperationsMetricsTool({
    stationId,
    readReport: getMockOperationsReport,
  });
}
