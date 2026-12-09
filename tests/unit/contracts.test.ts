import { describe, expect, it } from "vitest";
import {
  queueSummarySchema,
  ticketViewSchema,
} from "../../src/lib/contracts/queue";
import { mockQueueSummary, mockTicket } from "../../src/lib/mocks/fixtures";

describe("synthetic contract fixtures", () => {
  it("match the public queue and ticket schemas", () => {
    expect(queueSummarySchema.parse(mockQueueSummary)).toEqual(
      mockQueueSummary,
    );
    expect(ticketViewSchema.parse(mockTicket)).toEqual(mockTicket);
  });
});
