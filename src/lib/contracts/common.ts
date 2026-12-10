import { z } from "zod";

export const ticketStatusSchema = z.enum([
  "waiting",
  "called",
  "completed",
  "skipped",
  "cancelled",
  "expired",
]);
export type TicketStatus = z.infer<typeof ticketStatusSchema>;
export const errorCodeSchema = z.enum([
  "VALIDATION_ERROR",
  "UNAUTHENTICATED",
  "FORBIDDEN",
  "NOT_FOUND",
  "CONFLICT",
  "RATE_LIMITED",
  "STATION_CLOSED",
  "ISSUANCE_PAUSED",
  "APPROVAL_REQUIRED",
  "APPROVAL_EXPIRED",
  "UPSTREAM_UNAVAILABLE",
  "INTERNAL_ERROR",
]);
export const apiErrorSchema = z.object({
  error: z.object({
    code: errorCodeSchema,
    message: z.string(),
    requestId: z.string(),
    details: z.record(z.string(), z.unknown()).optional(),
  }),
});
export type ApiError = z.infer<typeof apiErrorSchema>;
export const stationIdSchema = z.string().uuid();
export const ticketTokenSchema = z.string().min(32).max(256);
export const idempotencyKeySchema = z.string().min(16).max(128);
