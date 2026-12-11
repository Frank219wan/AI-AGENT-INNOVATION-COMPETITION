import { describe, expect, it } from "vitest";
import type {
  StaffQueueSnapshot,
  StaffTicketView,
} from "@/lib/contracts/queue";
import { getOperationsAnnouncementText } from "@/modules/operations-agent/recommendations";
import { getStaffOperationsReport } from "@/modules/operations-agent/staff-report";

const operatingDate = "2026-12-11";
const stationId = "00000000-0000-4000-8000-000000000001";

function timestamp(minute: number) {
  return new Date(
    Date.parse(`${operatingDate}T08:00:00Z`) + minute * 60_000,
  ).toISOString();
}

function ticket(
  status: StaffTicketView["status"],
  at: number,
  fields: Partial<StaffTicketView> = {},
): StaffTicketView {
  return {
    id: `00000000-0000-4000-8000-${String(at).padStart(12, "0")}`,
    displayNumber: `A${String(at).padStart(3, "0")}`,
    status,
    version: 1,
    createdAt: timestamp(1),
    calledAt: null,
    skipEligibleAt: null,
    completedAt: null,
    updatedAt: timestamp(at),
    operatingDate,
    ...fields,
  };
}

function snapshot(
  fields: Partial<StaffQueueSnapshot> = {},
): StaffQueueSnapshot {
  return {
    stationId,
    stationName: "Parcel Station",
    operatingDate,
    operatingStatus: "open",
    pauseReason: null,
    version: 1,
    updatedAt: timestamp(45),
    asOf: timestamp(55),
    role: "staff",
    current: null,
    waitingCount: 0,
    waiting: [],
    recent: [],
    counts: { completed: 0, skipped: 0, cancelled: 0, expired: 0 },
    ...fields,
  };
}

describe("Operations Agent staff queue report", () => {
  it("uses the server observation, full waiting count, and completed service durations", () => {
    const counts = { completed: 5, skipped: 1, cancelled: 1, expired: 0 };
    const recent = [
      ...[48, 45, 42, 39, 36].map((minute) =>
        ticket("completed", minute, {
          calledAt: timestamp(minute - 3),
          completedAt: timestamp(minute),
        }),
      ),
      ticket("skipped", 50),
      ticket("cancelled", 52),
      ticket("completed", 54, { operatingDate: "2026-12-10" }),
      ticket("waiting", 53),
    ];
    const report = getStaffOperationsReport(
      snapshot({
        waitingCount: 8,
        current: ticket("called", 54, { calledAt: timestamp(54) }),
        recent,
        counts,
      }),
    );

    expect(report.asOf).toBe(timestamp(55));
    expect(report.waitEstimate).toMatchObject({
      minutes: 26,
      remainingCalledMinutes: 2,
      sampleSize: 5,
      basis: "recent_service",
      dataProvenance: expect.stringContaining("20 recent terminal tickets"),
    });
    expect(report.metrics).toMatchObject({ waitingCount: 8, skipRate: 1 / 6 });
    expect(report.closing).toMatchObject({
      remainingMinutes: 5,
      estimatedWaitingCapacity: 0,
      estimatedUnservedWaiting: 8,
    });
    expect(report.shiftCounts).toEqual(counts);
    expect(report.history).toEqual({
      returnedTerminalTickets: 7,
      totalTerminalTickets: 7,
      windowComplete: true,
    });
  });

  it("counts a completion with a missing completion instant without treating it as a pace sample", () => {
    const report = getStaffOperationsReport(
      snapshot({
        waitingCount: 2,
        recent: [ticket("completed", 50, { calledAt: timestamp(42) })],
        counts: { completed: 1, skipped: 0, cancelled: 0, expired: 0 },
      }),
    );

    expect(report.metrics.completedCount).toBe(1);
    expect(report.waitEstimate).toMatchObject({
      minutes: 4,
      basis: "fallback",
      sampleSize: 0,
    });
  });

  it("suppresses a skip rate when older terminal rows may be inside the window", () => {
    const counts = { completed: 14, skipped: 20, cancelled: 18, expired: 0 };
    const queue = snapshot({
      recent: [
        ...Array.from({ length: 19 }, (_, index) =>
          ticket("skipped", 54 - index),
        ),
        ticket("skipped", 25),
      ],
      counts,
    });
    const partial = getStaffOperationsReport(queue);
    const complete = getStaffOperationsReport(queue, { windowMinutes: 5 });
    expect(partial.history.windowComplete).toBe(false);
    expect(partial.metrics).toMatchObject({ skippedCount: 20, skipRate: null });
    expect(partial.shiftCounts).toEqual(counts);
    expect(complete.history.windowComplete).toBe(true);
    expect(complete.metrics).toMatchObject({ skippedCount: 5, skipRate: 1 });
  });

  it("uses closed hours and authoritative expiry counts even with a pause flag", () => {
    const counts = { completed: 42, skipped: 2, cancelled: 3, expired: 98 };
    const report = getStaffOperationsReport(
      snapshot({
        asOf: timestamp(60),
        operatingStatus: "paused",
        waitingCount: 4,
        counts,
      }),
      { dashboardActive: true },
    );

    expect(report.operatingStatus).toBe("closed");
    expect(report.metrics.waitingCount).toBe(0);
    expect(report.shiftCounts).toEqual(counts);
    expect(report.waitEstimate.minutes).toBeNull();
    expect(report.announcementDraft).toBeNull();
    expect(getOperationsAnnouncementText(report)).toContain("14:00 to 17:00");
  });

  it("keeps synthetic provenance explicit and preserves the draft analysis cooldown", () => {
    const queue = snapshot({ waitingCount: 18 });
    const report = getStaffOperationsReport(queue, {
      source: "synthetic",
      dashboardActive: true,
      lastAnalysisAt: timestamp(51),
    });

    expect(report.waitEstimate.dataProvenance).toContain("Synthetic");
    expect(report.announcementDraft).toBeNull();
    const text = getOperationsAnnouncementText(report);
    expect(text).toContain("Some customers");
    expect(
      getStaffOperationsReport(queue, { dashboardActive: true })
        .announcementDraft,
    ).toEqual({ stationId, text, requiresStaffApproval: true });
  });
});
