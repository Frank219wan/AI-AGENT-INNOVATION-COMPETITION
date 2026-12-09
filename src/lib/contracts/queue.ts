import { z } from "zod";
import {
  idempotencyKeySchema,
  stationIdSchema,
  ticketStatusSchema,
  ticketTokenSchema,
} from "./common";

export const queueSummarySchema = z.object({
  stationId: stationIdSchema,
  stationName: z.string(),
  operatingDate: z.iso.date(),
  operatingStatus: z.enum(["open", "closed", "paused"]),
  pauseReason: z.string().nullable(),
  currentlyCalled: z.string().nullable(),
  waitingCount: z.number().int().nonnegative(),
  announcement: z.string().nullable(),
  updatedAt: z.iso.datetime(),
  version: z.number().int().nonnegative(),
});
export const ticketViewSchema = z.object({
  id: z.string().uuid(),
  displayNumber: z.string(),
  status: ticketStatusSchema,
  peopleAhead: z.number().int().nonnegative().nullable(),
  calledAt: z.iso.datetime().nullable(),
  updatedAt: z.iso.datetime(),
  operatingDate: z.iso.date(),
});
export const issueTicketRequestSchema = z.object({
  stationId: stationIdSchema,
  idempotencyKey: idempotencyKeySchema,
  browserCredential: z.string().min(32).max(256),
});
export const issueTicketResponseSchema = z.object({
  ticket: ticketViewSchema,
  token: ticketTokenSchema,
});
export const staffActionSchema = z.object({
  action: z.enum(["call_next", "recall", "skip", "complete"]),
  ticketId: z.string().uuid().optional(),
  expectedVersion: z.number().int().nonnegative(),
  idempotencyKey: idempotencyKeySchema,
});
export const stationSettingsSchema = z.object({
  name: z.string().min(1).max(120),
  timezone: z.string().min(1),
  operatingHours: z.record(
    z.string(),
    z.array(z.object({ open: z.string(), close: z.string() })),
  ),
  remoteIssuanceAllowed: z.boolean(),
  noShowTimeoutSeconds: z.number().int().positive(),
  dailyPrefix: z.string().min(1).max(8),
});
export type QueueSummary = z.infer<typeof queueSummarySchema>;
export type TicketView = z.infer<typeof ticketViewSchema>;
export type StationSettings = z.infer<typeof stationSettingsSchema>;
