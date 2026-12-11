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
export const issueTicketToolInputSchema = z.strictObject({
  stationId: stationIdSchema,
});
export const personalAvailabilityWindowSchema = z
  .strictObject({
    from: z.iso.datetime(),
    until: z.iso.datetime(),
  })
  .refine((window) => Date.parse(window.from) < Date.parse(window.until), {
    message: "Availability window must have a positive duration",
  });
// Availability is processed ephemerally and is never stored or sent to the LLM.
export const personalConsultRequestSchema = z.strictObject({
  stationId: stationIdSchema,
  wantsTicket: z.boolean(),
  availability: z.array(personalAvailabilityWindowSchema).max(3),
});
export const personalIssueProposalSchema = z.strictObject({
  action: z.literal("issue_ticket"),
  parameters: issueTicketToolInputSchema,
  createdAt: z.iso.datetime(),
  expiresAt: z.iso.datetime(),
  requiresHumanConfirmation: z.literal(true),
});
export const personalConsultationSchema = z.object({
  advice: z.string(),
  warnings: z.array(z.string()),
  estimatedCallAt: z.iso.datetime().nullable(),
  estimate: waitEstimateSchema,
  suggestedWindow: personalAvailabilityWindowSchema.nullable(),
  issueProposal: personalIssueProposalSchema.nullable(),
  aiStatus: z.enum(["completed", "unavailable", "not_configured"]),
  queueAsOf: z.iso.datetime(),
});
export type PersonalAvailabilityWindow = z.infer<
  typeof personalAvailabilityWindowSchema
>;
export type PersonalConsultation = z.infer<typeof personalConsultationSchema>;
export type PersonalIssueProposal = z.infer<typeof personalIssueProposalSchema>;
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
