import { describe, expect, it } from "vitest";
import {
  issueTicketRequestSchema,
  queueSummarySchema,
  stationSettingsPatchSchema,
  ticketViewSchema,
} from "../../src/lib/contracts/queue";
import {
  issueTicketToolInputSchema,
  publishAnnouncementToolInputSchema,
} from "../../src/lib/contracts/agents";
import { mockQueueSummary, mockTicket } from "../../src/lib/mocks/fixtures";

describe("synthetic contract fixtures", () => {
  it("match the public queue and ticket schemas", () => {
    expect(queueSummarySchema.parse(mockQueueSummary)).toEqual(
      mockQueueSummary,
    );
    expect(ticketViewSchema.parse(mockTicket)).toEqual(mockTicket);
    expect(
      ticketViewSchema.safeParse({
        ...mockTicket,
        status: "expired",
        peopleAhead: null,
      }).success,
    ).toBe(true);
  });

  it("rejects browser credentials supplied in issue JSON", () => {
    expect(
      issueTicketRequestSchema.safeParse({
        stationId: mockQueueSummary.stationId,
        browserCredential: "x".repeat(64),
      }).success,
    ).toBe(false);
  });

  it("rejects model-supplied approvals and fixed policy edits", () => {
    const stationId = mockQueueSummary.stationId;
    expect(
      issueTicketToolInputSchema.safeParse({ stationId, approval: {} }).success,
    ).toBe(false);
    expect(
      publishAnnouncementToolInputSchema.safeParse({
        stationId,
        text: "Demo",
        approval: {},
      }).success,
    ).toBe(false);
    expect(
      stationSettingsPatchSchema.safeParse({
        expectedVersion: 1,
        noShowTimeoutSeconds: 60,
      }).success,
    ).toBe(false);
    expect(
      stationSettingsPatchSchema.safeParse({
        expectedVersion: 1,
        operatingHours: { monday: [{ open: "10:00", close: "18:00" }] },
      }).success,
    ).toBe(false);
  });
});
