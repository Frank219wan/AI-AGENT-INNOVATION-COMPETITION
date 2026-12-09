import { z } from "zod";
import { idempotencyKeySchema, stationIdSchema } from "./common";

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
  caveat: z.string(),
  asOf: z.iso.datetime(),
});
export const agentWriteApprovalSchema = z.object({
  approvalId: z.string().uuid(),
  approvedBy: z.string().uuid(),
  approvedAt: z.iso.datetime(),
  expiresAt: z.iso.datetime(),
  actionDigest: z.string().min(32),
});
export const issueTicketToolInputSchema = z.object({
  stationId: stationIdSchema,
  browserCredential: z.string().min(32).max(256),
  idempotencyKey: idempotencyKeySchema,
  approval: agentWriteApprovalSchema,
});
export const publishAnnouncementToolInputSchema = z.object({
  stationId: stationIdSchema,
  text: z.string().min(1).max(500),
  idempotencyKey: idempotencyKeySchema,
  approval: agentWriteApprovalSchema,
});
export type WaitEstimate = z.infer<typeof waitEstimateSchema>;
