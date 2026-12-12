// M6 QA harness, evidence level L2 (mock/contract). Synthetic data only.
// These tests check the shared contracts and frozen rules. They do NOT prove
// that the live backend behaves this way; see docs/qa/TEST_PLAN.md.
import { describe, expect, it } from "vitest";
import { COMPETITION_RULES } from "../../src/lib/business-rules";
import {
  APPROVAL_TTL_SECONDS,
  announcementApprovalRequestSchema,
  issueApprovalRequestSchema,
  publishAnnouncementRequestSchema,
} from "../../src/lib/contracts/approvals";
import {
  issueTicketToolInputSchema,
  publishAnnouncementToolInputSchema,
} from "../../src/lib/contracts/agents";
import {
  apiErrorSchema,
  errorCodeSchema,
  ticketStatusSchema,
} from "../../src/lib/contracts/common";
import {
  issueTicketRequestSchema,
  queueSummarySchema,
  ticketViewSchema,
} from "../../src/lib/contracts/queue";
import { mockQueueSummary, mockTicket } from "../../src/lib/mocks/fixtures";

const STATION = "00000000-0000-4000-8000-000000000001";

describe("QA: frozen business rules v1.1", () => {
  const station = COMPETITION_RULES.station;

  it("opens 14:00 to 17:00 Malaysia time and numbers with prefix A", () => {
    expect(station.openingTime).toBe("14:00");
    expect(station.closingTime).toBe("17:00");
    expect(station.timezone).toBe("Asia/Kuala_Lumpur");
    expect(station.dailyPrefix).toBe("A");
    expect(station.noCrossDayCarryover).toBe(true);
    expect(station.expireUnfinishedAtClosing).toBe(true);
  });

  it("has an 'expired' ticket status", () => {
    expect(ticketStatusSchema.options).toContain("expired");
  });

  it("never lets a finished ticket change again", () => {
    const transitions: readonly { from: string }[] =
      COMPETITION_RULES.queue.allowedTransitions;
    for (const finished of COMPETITION_RULES.queue.terminalStatuses) {
      const leaving = transitions.filter((t) => t.from === finished);
      expect(leaving, `${finished} should have no transitions`).toEqual([]);
    }
  });

  it("allows at most one called ticket and one active ticket per browser", () => {
    expect(COMPETITION_RULES.queue.maximumCalledTicketsPerStation).toBe(1);
    expect(COMPETITION_RULES.queue.maximumActiveTicketsPerBrowser).toBe(1);
  });

  it("keeps the 20/50 concurrency targets", () => {
    expect(COMPETITION_RULES.syntheticCapacity.requiredConcurrentIssues).toBe(
      20,
    );
    expect(COMPETITION_RULES.syntheticCapacity.extendedConcurrentIssues).toBe(
      50,
    );
  });
});

describe("QA: Agent safety in tool contracts (AGT-03)", () => {
  it("accepts an issue_ticket call with only stationId", () => {
    expect(
      issueTicketToolInputSchema.safeParse({ stationId: STATION }).success,
    ).toBe(true);
  });

  it.each([
    ["approval", { approvalId: "00000000-0000-4000-8000-000000000099" }],
    ["browserCredential", "x".repeat(40)],
    ["idempotencyKey", "llm-made-up-key-0001"],
  ])("rejects an issue_ticket call that smuggles in %s", (field, value) => {
    const result = issueTicketToolInputSchema.safeParse({
      stationId: STATION,
      [field]: value,
    });
    expect(result.success).toBe(false);
  });

  it("rejects a publish_announcement call that carries its own approval", () => {
    const result = publishAnnouncementToolInputSchema.safeParse({
      stationId: STATION,
      text: "Synthetic test announcement",
      approval: { approvalId: "00000000-0000-4000-8000-000000000099" },
    });
    expect(result.success).toBe(false);
  });

  it("rejects an empty or over-long announcement", () => {
    for (const text of ["", "a".repeat(501)]) {
      expect(
        publishAnnouncementToolInputSchema.safeParse({
          stationId: STATION,
          text,
        }).success,
      ).toBe(false);
    }
  });
});

describe("QA: HTTP contract shapes (MOCK-01, MOCK-02)", () => {
  it("synthetic fixtures match the public schemas", () => {
    expect(queueSummarySchema.safeParse(mockQueueSummary).success).toBe(true);
    expect(ticketViewSchema.safeParse(mockTicket).success).toBe(true);
  });

  it("issue request body refuses a browser credential in JSON", () => {
    expect(
      issueTicketRequestSchema.safeParse({ stationId: STATION }).success,
    ).toBe(true);
    expect(
      issueTicketRequestSchema.safeParse({
        stationId: STATION,
        browserCredential: "x".repeat(40),
      }).success,
    ).toBe(false);
  });

  it.each(errorCodeSchema.options)("error envelope accepts %s", (code) => {
    const body = { error: { code, message: "Synthetic", requestId: "req-1" } };
    expect(apiErrorSchema.safeParse(body).success).toBe(true);
  });

  it("error envelope rejects an unknown code", () => {
    const body = { error: { code: "OOPS", message: "x", requestId: "req-1" } };
    expect(apiErrorSchema.safeParse(body).success).toBe(false);
  });
});

describe("QA: human approval contracts (APR, B9)", () => {
  it("approvals last 120 seconds and are single-use and server-created", () => {
    expect(APPROVAL_TTL_SECONDS).toBe(120);
    expect(COMPETITION_RULES.approval.singleUse).toBe(true);
    expect(COMPETITION_RULES.approval.serverCreated).toBe(true);
  });

  it("issue-approval request accepts only stationId", () => {
    expect(
      issueApprovalRequestSchema.safeParse({ stationId: STATION }).success,
    ).toBe(true);
    expect(
      issueApprovalRequestSchema.safeParse({
        stationId: STATION,
        approvedBy: STATION,
      }).success,
    ).toBe(false);
  });

  it("announcement text cannot be blank or whitespace only", () => {
    for (const text of ["", "   "]) {
      expect(
        announcementApprovalRequestSchema.safeParse({
          stationId: STATION,
          text,
        }).success,
      ).toBe(false);
    }
  });

  it("publishing an announcement needs a real approvalId", () => {
    const text = "Synthetic test announcement";
    expect(publishAnnouncementRequestSchema.safeParse({ text }).success).toBe(
      false,
    );
    expect(
      publishAnnouncementRequestSchema.safeParse({ text, approvalId: "yes" })
        .success,
    ).toBe(false);
    expect(
      publishAnnouncementRequestSchema.safeParse({
        text,
        approvalId: "00000000-0000-4000-8000-000000000099",
      }).success,
    ).toBe(true);
  });
});
