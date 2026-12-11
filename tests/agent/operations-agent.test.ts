import { describe, expect, it } from "vitest";
import { waitEstimateSchema } from "../../src/lib/contracts/agents";
import { mockQueueSummary } from "../../src/lib/mocks/fixtures";
import {
  analyzeOperations,
  type OperationsSnapshot,
} from "../../src/modules/operations-agent/analytics";
import { getMockOperationsReport } from "../../src/modules/operations-agent/mock";

const operatingDate = "2026-12-10";
const snapshot: OperationsSnapshot = {
  stationId: "00000000-0000-4000-8000-000000000001",
  operatingDate,
  asOf: "2026-12-10T07:00:00.000Z",
  operatingStatus: "open",
  waitingCount: 0,
  currentService: null,
  outcomes: [],
  source: "synthetic",
};

type Outcome = OperationsSnapshot["outcomes"][number];

describe("Operations Agent mock workflow", () => {
  const request = { stationId: mockQueueSummary.stationId, windowMinutes: 30 };

  it("returns a closing-risk report and an exact announcement draft for staff approval", () => {
    const result = getMockOperationsReport(request, { dashboardActive: true });

    expect(result.metrics).toMatchObject({
      waitingCount: 18,
      completedCount: 5,
      skippedCount: 1,
      cancelledCount: 1,
      expiredCount: 0,
      servicePaceMinutes: 2,
    });
    expect(result.metrics.skipRate).toBeCloseTo(1 / 6);
    expect(result.waitEstimate).toMatchObject({
      basis: "recent_service",
      minutes: 37,
      remainingCalledMinutes: 1,
      sampleSize: 5,
    });
    expect(result.congestion).toMatchObject({
      level: "high",
      triggers: ["queue_depth", "estimated_wait"],
      analysisDue: true,
    });
    expect(result.closing).toMatchObject({
      remainingMinutes: 5,
      estimatedWaitingCapacity: 1,
      estimatedUnservedWaiting: 17,
    });
    expect(result.announcementDraft).toEqual({
      stationId: request.stationId,
      text: "The parcel station closes at 17:00. Some customers in the current queue may not be served before closing. Unfinished tickets expire at closing.",
      requiresStaffApproval: true,
    });
  });

  it("keeps a fresh recommendation available during cooldown and suppresses a repeat draft", () => {
    const result = getMockOperationsReport(request, {
      dashboardActive: true,
      lastAnalysisAt: `${mockQueueSummary.operatingDate}T08:50:00.000Z`,
    });

    expect(result.congestion.analysisDue).toBe(false);
    expect(result.staffRecommendations).toHaveLength(2);
    expect(result.announcementDraft).toBeNull();
  });
});

function completed(
  occurredAt: string,
  serviceMinutes: number,
  date = operatingDate,
): Outcome {
  return {
    operatingDate: date,
    status: "completed",
    occurredAt,
    calledAt: new Date(
      Date.parse(occurredAt) - serviceMinutes * 60_000,
    ).toISOString(),
  };
}

function recentCompletions(serviceMinutes: number): Outcome[] {
  return [46, 47, 48, 49, 50].map((minute) =>
    completed(`2026-12-10T06:${minute}:00.000Z`, serviceMinutes),
  );
}

describe("Operations Agent analytics", () => {
  it("reports an empty queue with an explicit fallback and no analysis trigger", () => {
    const result = analyzeOperations(snapshot, { dashboardActive: true });

    expect(result.metrics).toMatchObject({
      waitingCount: 0,
      skipRate: null,
      servicePaceMinutes: 2,
    });
    expect(waitEstimateSchema.parse(result.waitEstimate)).toMatchObject({
      minutes: 0,
      remainingCalledMinutes: 0,
      sampleSize: 0,
      basis: "fallback",
      asOf: snapshot.asOf,
    });
    expect(result.waitEstimate.uncertainty).toMatch(/assumes 2 minutes/i);
    expect(result.waitEstimate.dataProvenance).toMatch(/synthetic/i);
    expect(result.congestion).toMatchObject({
      level: "low",
      triggers: [],
      analysisDue: false,
    });
  });

  it("uses two minutes with four samples and the median with five, plus residual called service", () => {
    const outcomes = [
      completed("2026-12-10T06:52:00.000Z", 8),
      completed("2026-12-10T06:44:00.000Z", 3),
      completed("2026-12-10T06:40:00.000Z", 4),
      completed("2026-12-10T06:36:00.000Z", 1),
    ];
    const queue = {
      ...snapshot,
      waitingCount: 3,
      currentService: { calledAt: "2026-12-10T06:59:00.000Z" },
      outcomes,
    };

    expect(analyzeOperations(queue).waitEstimate).toMatchObject({
      basis: "fallback",
      sampleSize: 4,
      remainingCalledMinutes: 1,
      minutes: 7,
    });
    expect(
      analyzeOperations({
        ...queue,
        outcomes: [...outcomes, completed("2026-12-10T06:34:00.000Z", 2)],
      }).waitEstimate,
    ).toMatchObject({
      basis: "recent_service",
      sampleSize: 5,
      remainingCalledMinutes: 2,
      minutes: 11,
    });
  });

  it("chooses the latest 20 valid same-day completions and takes the even median", () => {
    const history = Array.from({ length: 20 }, (_, index) =>
      completed(
        `2026-12-10T06:${String(10 + index).padStart(2, "0")}:00.000Z`,
        index < 10 ? 1 : 3,
      ),
    ).reverse();
    const result = analyzeOperations({
      ...snapshot,
      waitingCount: 2,
      outcomes: [
        completed("2026-12-10T06:09:00.000Z", 0.5),
        ...history,
        completed("2026-12-09T08:50:00.000Z", 10, "2026-12-09"),
        completed("2026-12-10T07:01:00.000Z", 15),
        completed("2026-12-10T06:57:00.000Z", 0),
        completed("2026-12-10T06:58:00.000Z", -1),
        {
          operatingDate,
          status: "completed",
          occurredAt: "2026-12-10T06:59:00.000Z",
          calledAt: null,
        },
      ],
    });

    expect(result.metrics.servicePaceMinutes).toBe(2);
    expect(result.waitEstimate).toMatchObject({
      basis: "recent_service",
      sampleSize: 20,
      minutes: 4,
    });
  });

  it("does not subtract from the waiting work when the active call has exceeded the assumed service time", () => {
    const result = analyzeOperations({
      ...snapshot,
      waitingCount: 1,
      currentService: { calledAt: "2026-12-10T06:55:00.000Z" },
    });

    expect(result.waitEstimate).toMatchObject({
      minutes: 2,
      remainingCalledMinutes: 0,
    });
  });

  it.each([
    { waitingCount: 4, level: "low", triggers: [] },
    { waitingCount: 5, level: "normal", triggers: [] },
    { waitingCount: 14, level: "normal", triggers: [] },
    { waitingCount: 15, level: "high", triggers: ["queue_depth"] },
    { waitingCount: 29, level: "high", triggers: ["queue_depth"] },
    { waitingCount: 30, level: "critical", triggers: ["queue_depth"] },
  ])(
    "classifies $waitingCount waiting as $level independently of short estimated waits",
    ({ waitingCount, level, triggers }) => {
      const result = analyzeOperations(
        { ...snapshot, waitingCount, outcomes: recentCompletions(0.5) },
        { dashboardActive: true },
      );

      expect(result.congestion).toMatchObject({
        level,
        triggers,
        analysisDue: triggers.length > 0,
      });
    },
  );

  it("uses the exact 30-minute wait threshold without relabeling normal queue depth", () => {
    const queue = { ...snapshot, waitingCount: 14 };
    const options = { dashboardActive: true };
    const below = analyzeOperations(
      {
        ...queue,
        currentService: { calledAt: "2026-12-10T06:59:59.000Z" },
      },
      options,
    );
    const threshold = analyzeOperations(
      { ...queue, currentService: { calledAt: queue.asOf } },
      options,
    );

    expect(below.waitEstimate.minutes).toBeCloseTo(29 + 59 / 60);
    expect(below.congestion).toMatchObject({
      level: "normal",
      triggers: [],
      analysisDue: false,
    });
    expect(threshold.waitEstimate.minutes).toBe(30);
    expect(threshold.congestion).toMatchObject({
      level: "normal",
      triggers: ["estimated_wait"],
      analysisDue: true,
    });
  });

  it("keeps live metrics available during cooldown and permits repeat analysis at exactly ten minutes", () => {
    const queue = {
      ...snapshot,
      waitingCount: 16,
      outcomes: recentCompletions(1),
    };
    const coolingDown = analyzeOperations(queue, {
      dashboardActive: true,
      lastAnalysisAt: "2026-12-10T06:50:01.000Z",
    });

    expect(coolingDown.metrics.waitingCount).toBe(16);
    expect(coolingDown.waitEstimate.minutes).toBe(16);
    expect(coolingDown.congestion).toMatchObject({
      triggers: ["queue_depth"],
      analysisDue: false,
      nextAnalysisAt: "2026-12-10T07:00:01.000Z",
    });
    expect(
      analyzeOperations(queue, {
        dashboardActive: true,
        lastAnalysisAt: "2026-12-10T06:50:00.000Z",
      }).congestion.analysisDue,
    ).toBe(true);
  });

  it("computes congestion while a dashboard is inactive without scheduling analysis", () => {
    const result = analyzeOperations({ ...snapshot, waitingCount: 30 });

    expect(result.congestion.level).toBe("critical");
    expect(result.congestion.triggers).toHaveLength(2);
    expect(result.congestion.triggers).toContain("queue_depth");
    expect(result.congestion.triggers).toContain("estimated_wait");
    expect(result.congestion.analysisDue).toBe(false);
  });

  it("ignores invalid and previous-day cooldown timestamps and respects a future same-day timestamp", () => {
    const queue = { ...snapshot, waitingCount: 15 };
    for (const lastAnalysisAt of ["invalid", "2026-12-09T08:50:00.000Z"]) {
      expect(
        analyzeOperations(queue, {
          dashboardActive: true,
          lastAnalysisAt,
        }).congestion.analysisDue,
      ).toBe(true);
    }

    expect(
      analyzeOperations(queue, {
        dashboardActive: true,
        lastAnalysisAt: "2026-12-10T07:05:00.000Z",
      }).congestion,
    ).toMatchObject({
      analysisDue: false,
      nextAnalysisAt: "2026-12-10T07:15:00.000Z",
    });
  });

  it("counts terminal outcomes in the selected window without treating expirations or cancellations as skips", () => {
    const result = analyzeOperations(
      {
        ...snapshot,
        asOf: "2026-12-10T09:05:00.000Z",
        operatingStatus: "closed",
        outcomes: [
          completed("2026-12-10T08:34:00.000Z", 2),
          completed("2026-12-10T08:36:00.000Z", 2),
          completed("2026-12-10T08:40:00.000Z", 2),
          {
            operatingDate,
            status: "skipped",
            occurredAt: "2026-12-10T08:53:00.000Z",
          },
          {
            operatingDate,
            status: "cancelled",
            occurredAt: "2026-12-10T08:55:00.000Z",
          },
          {
            operatingDate,
            status: "expired",
            occurredAt: "2026-12-10T09:00:00.000Z",
          },
        ],
      },
      { windowMinutes: 30 },
    );

    expect(result.metrics).toMatchObject({
      completedCount: 2,
      skippedCount: 1,
      cancelledCount: 1,
      expiredCount: 1,
      windowMinutes: 30,
    });
    expect(result.metrics.skipRate).toBeCloseTo(1 / 3);
  });

  it("reserves called work and counts only waiting services estimated to finish before closing", () => {
    const withoutCall = analyzeOperations({
      ...snapshot,
      waitingCount: 3,
      asOf: "2026-12-10T08:56:00.000Z",
    });
    const withCall = analyzeOperations({
      ...snapshot,
      waitingCount: 3,
      asOf: "2026-12-10T08:55:00.000Z",
      currentService: { calledAt: "2026-12-10T08:53:30.000Z" },
    });
    const calledAtRisk = analyzeOperations({
      ...snapshot,
      asOf: "2026-12-10T08:59:00.000Z",
      currentService: { calledAt: "2026-12-10T08:58:00.000Z" },
    });

    expect(withoutCall.closing).toMatchObject({
      closesAt: "2026-12-10T09:00:00.000Z",
      remainingMinutes: 4,
      estimatedWaitingCapacity: 1,
      estimatedUnservedWaiting: 2,
    });
    expect(withCall.closing).toMatchObject({
      remainingMinutes: 5,
      estimatedWaitingCapacity: 2,
      estimatedUnservedWaiting: 1,
      calledAtRisk: false,
    });
    expect(calledAtRisk.closing).toMatchObject({
      estimatedWaitingCapacity: 0,
      calledAtRisk: true,
    });
  });

  it.each([
    { asOf: "2026-12-10T05:59:59.000Z", status: "closed" },
    { asOf: "2026-12-10T06:00:00.000Z", status: "open" },
    { asOf: "2026-12-10T08:59:59.000Z", status: "open" },
    { asOf: "2026-12-10T09:00:00.000Z", status: "closed" },
  ])("reports $status at $asOf in station time", ({ asOf, status }) => {
    const result = analyzeOperations({
      ...snapshot,
      asOf,
      waitingCount: 5,
    });

    expect(result.operatingStatus).toBe(status);
    expect(result.waitEstimate.minutes).toBe(status === "open" ? 10 : null);
    expect(result.metrics.waitingCount).toBe(status === "open" ? 5 : 0);
  });

  it("does not carry over yesterday’s waiting tickets or fabricate expired outcomes", () => {
    const yesterday = analyzeOperations({
      ...snapshot,
      asOf: "2026-12-11T07:00:00.000Z",
      waitingCount: 15,
      currentService: { calledAt: "2026-12-10T06:59:00.000Z" },
    });
    const closed = analyzeOperations({
      ...snapshot,
      asOf: "2026-12-10T09:00:00.000Z",
      waitingCount: 15,
      currentService: { calledAt: "2026-12-10T08:59:00.000Z" },
    });

    expect(yesterday.operatingStatus).toBe("unavailable");
    expect(yesterday.metrics.waitingCount).toBe(0);
    expect(yesterday.waitEstimate.minutes).toBeNull();
    expect(closed.metrics).toMatchObject({ waitingCount: 0, expiredCount: 0 });
  });

  it("rejects an invalid observation timestamp, fractional queue depth, or empty metrics window", () => {
    expect(() =>
      analyzeOperations({ ...snapshot, asOf: "not-a-timestamp" }),
    ).toThrow();
    expect(() =>
      analyzeOperations({ ...snapshot, waitingCount: 1.5 }),
    ).toThrow();
    expect(() => analyzeOperations(snapshot, { windowMinutes: 0 })).toThrow();
  });
});

describe("Operations Agent configurable hours (Business Rules v1.2)", () => {
  // 2026-12-10T12:00Z is 20:00 Kuala Lumpur: closed under 14–17, open under 09–21.
  const evening = { ...snapshot, asOf: "2026-12-10T12:00:00.000Z" };

  it("treats the station as closed outside the default window", () => {
    const report = analyzeOperations(evening);
    expect(report.operatingStatus).toBe("closed");
    expect(report.hours).toEqual({ open: "14:00", close: "17:00" });
  });

  it("uses the Manager-set window and drafts with its closing time", async () => {
    const { getOperationsAnnouncementText } =
      await import("../../src/modules/operations-agent/recommendations");
    const report = analyzeOperations({
      ...evening,
      hours: { open: "09:00", close: "21:00" },
    });
    expect(report.operatingStatus).toBe("open");
    expect(report.hours).toEqual({ open: "09:00", close: "21:00" });
    expect(getOperationsAnnouncementText(report)).toMatch(/closes at 21:00/);
  });
});
