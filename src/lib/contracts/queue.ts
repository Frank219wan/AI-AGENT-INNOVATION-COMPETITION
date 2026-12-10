import { z } from "zod";
import { COMPETITION_RULES } from "../business-rules";
import {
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
  version: z.number().int().nonnegative(),
  peopleAhead: z.number().int().nonnegative().nullable(),
  calledAt: z.iso.datetime().nullable(),
  updatedAt: z.iso.datetime(),
  operatingDate: z.iso.date(),
});
// The browser credential is a server-generated HttpOnly cookie, never JSON.
// The Idempotency-Key is a request header, not part of this body.
export const issueTicketRequestSchema = z.strictObject({
  stationId: stationIdSchema,
});
export const issueTicketResponseSchema = z.object({
  ticket: ticketViewSchema,
  token: ticketTokenSchema,
});
export const cancelTicketRequestSchema = z.strictObject({
  expectedVersion: z.number().int().nonnegative(),
});
export const staffActionSchema = z.strictObject({
  action: z.enum(["call_next", "recall", "skip", "complete"]),
  ticketId: z.string().uuid().optional(),
  expectedVersion: z.number().int().nonnegative(),
});
const hourIntervalSchema = z.strictObject({
  open: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  close: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
});
export const operatingHoursSchema = z.strictObject({
  monday: z.array(hourIntervalSchema),
  tuesday: z.array(hourIntervalSchema),
  wednesday: z.array(hourIntervalSchema),
  thursday: z.array(hourIntervalSchema),
  friday: z.array(hourIntervalSchema),
  saturday: z.array(hourIntervalSchema),
  sunday: z.array(hourIntervalSchema),
});
export const stationSettingsSchema = z.object({
  name: z.string().min(1).max(120),
  operatingHours: operatingHoursSchema,
  timezone: z.literal(COMPETITION_RULES.station.timezone),
  remoteIssuanceAllowed: z.literal(
    COMPETITION_RULES.station.remoteIssuanceAllowed,
  ),
  noShowTimeoutSeconds: z.literal(COMPETITION_RULES.queue.noShowTimeoutSeconds),
  dailyPrefix: z.literal(COMPETITION_RULES.station.dailyPrefix),
});
// Operating hours are fixed by Business Rules v1.1; Managers may change the name only.
export const stationSettingsPatchSchema = z.strictObject({
  name: z.string().min(1).max(120).optional(),
  expectedVersion: z.number().int().nonnegative(),
});
export type QueueSummary = z.infer<typeof queueSummarySchema>;
export type TicketView = z.infer<typeof ticketViewSchema>;
export type StationSettings = z.infer<typeof stationSettingsSchema>;
