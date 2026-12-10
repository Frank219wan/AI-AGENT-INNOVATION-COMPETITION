import { z } from "zod";
import { stationIdSchema } from "./common";
import { ticketViewSchema } from "./queue";

export const agentToolNameSchema = z.enum([
  "get_queue_status",
  "get_station_hours",
  "estimate_wait",
  "issue_ticket",
  "get_operations_metrics",
  "publish_announcement",
]);
export const waitEstimateSchema = z.object({
  minutes: z.number().nonnegative().nullable(),
  basis: z.enum(["recent_service", "fallback", "insufficient_data"]),
  sampleSize: z.number().int().nonnegative(),
  remainingCalledMinutes: z.number().nonnegative(),
  dataProvenance: z.string().min(1),
  uncertainty: z.string().min(1),
  caveat: z.string(),
  asOf: z.iso.datetime(),
});
export const congestionLevelSchema = z.enum([
  "low",
  "normal",
  "high",
  "critical",
]);
// This is server-side approval context. It is never accepted from an LLM tool call.
export const agentWriteApprovalSchema = z.object({
  approvalId: z.string().uuid(),
  approvedBy: z.string().uuid(),
  approvedAt: z.iso.datetime(),
  expiresAt: z.iso.datetime(),
  actionDigest: z.string().min(32),
});
export const issueTicketToolInputSchema = z.strictObject({
  stationId: stationIdSchema,
});
// The model sees the actual ticket state, while the private token is delivered
// directly to the authorized browser by the server, outside the LLM transcript.
export const issueTicketToolOutputSchema = z.object({
  ticket: ticketViewSchema,
});
export const publishAnnouncementToolInputSchema = z.strictObject({
  stationId: stationIdSchema,
  text: z.string().min(1).max(500),
});
export type WaitEstimate = z.infer<typeof waitEstimateSchema>;
