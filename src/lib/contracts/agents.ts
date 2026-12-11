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

/** Body of POST /api/agent/consult (Personal Agent consultation, read-only). */
export const personalConsultRequestSchema = z.strictObject({
  stationId: stationIdSchema,
  message: z.string().trim().min(1).max(500),
  // Omitted: the student is assumed available from now for the rest of the day.
  availability: z
    .array(z.strictObject({ from: z.iso.datetime(), until: z.iso.datetime() }))
    .max(6)
    .optional(),
  // Omitted: inferred from the message ("ticket", "join", "取号", "排队" ...).
  wantsTicket: z.boolean().optional(),
  // Omitted: the pf_locale cookie, else English.
  locale: z.enum(["en", "zh"]).optional(),
});
export type PersonalConsultRequest = z.infer<
  typeof personalConsultRequestSchema
>;

/**
 * A proposal is a suggestion only. To act on it the student confirms, then the
 * browser calls POST /api/agent/issue-approval and POST /api/agent/issue-ticket.
 */
export const personalConsultProposalSchema = z.object({
  action: z.literal("issue_ticket"),
  stationId: stationIdSchema,
  stationName: z.string(),
  queueVersion: z.number().int().nonnegative(),
  operatingDate: z.iso.date(),
  createdAt: z.iso.datetime(),
  expiresAt: z.iso.datetime(),
  requiresHumanConfirmation: z.literal(true),
});
export const personalConsultResponseSchema = z.object({
  reply: z.string(),
  warnings: z.array(z.string()),
  estimatedCallAt: z.iso.datetime().nullable(),
  estimate: waitEstimateSchema,
  suggestedWindow: z
    .object({ from: z.iso.datetime(), until: z.iso.datetime() })
    .nullable(),
  proposal: personalConsultProposalSchema.nullable(),
  hasActiveTicket: z.boolean(),
  aiStatus: z.enum(["completed", "unavailable", "not_configured"]),
  queueAsOf: z.iso.datetime(),
});
export type PersonalConsultResponse = z.infer<
  typeof personalConsultResponseSchema
>;
