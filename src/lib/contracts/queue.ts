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
// call_next always takes the server-chosen FIFO head and is guarded by the
// one-called-ticket rule, so it carries no ticket or version. Ticket commands
// carry the ticket version the staff member saw; a stale version is CONFLICT.
// The Idempotency-Key is a request header, not part of this body.
export const staffActionSchema = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("call_next") }),
  z.strictObject({
    action: z.enum(["recall", "skip", "complete"]),
    ticketId: z.string().uuid(),
    expectedVersion: z.number().int().nonnegative(),
  }),
]);
// Staff projection: no private token, browser credential or digest.
export const staffTicketViewSchema = z.object({
  id: z.string().uuid(),
  displayNumber: z.string(),
  status: ticketStatusSchema,
  version: z.number().int().nonnegative(),
  createdAt: z.iso.datetime(),
  calledAt: z.iso.datetime().nullable(),
  // Initial called time + the station's no-show grace period (default 180 s,
  // manager-configurable 60-600 s); skip is refused before this instant.
  skipEligibleAt: z.iso.datetime().nullable(),
  completedAt: z.iso.datetime().nullable(),
  updatedAt: z.iso.datetime(),
  operatingDate: z.iso.date(),
});
export const staffQueueSnapshotSchema = z.object({
  stationId: stationIdSchema,
  stationName: z.string(),
  operatingDate: z.iso.date(),
  operatingStatus: z.enum(["open", "closed", "paused"]),
  pauseReason: z.string().nullable(),
  version: z.number().int().nonnegative(),
  updatedAt: z.iso.datetime(),
  asOf: z.iso.datetime(),
  role: z.enum(["staff", "manager"]),
  // Today's {open, close} window (Business Rules v1.2, manager-configurable).
  // Optional so older servers and the local demo still parse.
  hours: z
    .strictObject({
      open: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
      close: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
    })
    .nullable()
    .optional(),
  // No-show grace period in seconds (Business Rules v1.3). Optional so older
  // servers still parse; treat a missing value as the 180 s default.
  noShowTimeoutSeconds: z.number().int().min(60).max(600).optional(),
  current: staffTicketViewSchema.nullable(),
  waitingCount: z.number().int().nonnegative(),
  // FIFO order, at most 200 entries; waitingCount is the full count.
  waiting: z.array(staffTicketViewSchema),
  // Latest 20 terminal tickets of the operating date, newest first.
  recent: z.array(staffTicketViewSchema),
  counts: z.object({
    completed: z.number().int().nonnegative(),
    skipped: z.number().int().nonnegative(),
    cancelled: z.number().int().nonnegative(),
    expired: z.number().int().nonnegative(),
  }),
});
export const staffActionResultSchema = z.object({
  ticket: staffTicketViewSchema,
  queueVersion: z.number().int().nonnegative(),
});
// Declarative: repeating the same state is a no-op. expectedVersion (station
// version) is optional; when present a mismatch is CONFLICT.
export const issuanceControlRequestSchema = z
  .strictObject({
    paused: z.boolean(),
    reason: z.string().trim().max(200).optional(),
    expectedVersion: z.number().int().nonnegative().optional(),
  })
  .refine((value) => !value.paused || (value.reason ?? "").length > 0, {
    message: "A pause reason is required",
    path: ["reason"],
  });
export const issuanceStatusSchema = z.object({
  stationId: stationIdSchema,
  operatingStatus: z.enum(["open", "closed", "paused"]),
  issuancePaused: z.boolean(),
  pauseReason: z.string().nullable(),
  version: z.number().int().nonnegative(),
  updatedAt: z.iso.datetime(),
  changed: z.boolean(),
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
  noShowTimeoutSeconds: z
    .number()
    .int()
    .min(COMPETITION_RULES.queue.noShowTimeoutMinSeconds)
    .max(COMPETITION_RULES.queue.noShowTimeoutMaxSeconds),
  dailyPrefix: z.literal(COMPETITION_RULES.station.dailyPrefix),
});
// Business Rules v1.2: a Manager sets one daily window (same on all seven days)
// through PUT /api/staff/settings/hours. Declarative: the same window is a no-op.
// Refused with CONFLICT/ACTIVE_TICKETS while waiting or called tickets exist.
export const stationHoursRequestSchema = z
  .strictObject({
    open: hourIntervalSchema.shape.open,
    close: hourIntervalSchema.shape.close,
    expectedVersion: z.number().int().nonnegative().optional(),
  })
  .refine((value) => value.open < value.close, {
    message: "Opening time must be before closing time",
    path: ["close"],
  });
export const stationHoursResultSchema = z.object({
  stationId: stationIdSchema,
  name: z.string(),
  timezone: z.literal(COMPETITION_RULES.station.timezone),
  operatingHours: operatingHoursSchema,
  operatingStatus: z.enum(["open", "closed", "paused"]),
  pauseReason: z.string().nullable(),
  version: z.number().int().nonnegative(),
  updatedAt: z.iso.datetime(),
  changed: z.boolean(),
});
// Business Rules v1.3: a Manager sets the no-show grace period through
// PUT /api/staff/settings/no-show-timeout. Declarative: the same value is a
// no-op. Refused with CONFLICT/SERVING_TICKET while a ticket is called, so the
// timer of the ticket at the counter never moves.
export const noShowTimeoutRequestSchema = z.strictObject({
  seconds: z
    .number()
    .int()
    .min(COMPETITION_RULES.queue.noShowTimeoutMinSeconds)
    .max(COMPETITION_RULES.queue.noShowTimeoutMaxSeconds),
  expectedVersion: z.number().int().nonnegative().optional(),
});
export const noShowTimeoutResultSchema = z.object({
  stationId: stationIdSchema,
  noShowTimeoutSeconds: z.number().int().min(60).max(600),
  version: z.number().int().nonnegative(),
  updatedAt: z.iso.datetime(),
  changed: z.boolean(),
});
// Managers may change the name here; hours use stationHoursRequestSchema.
export const stationSettingsPatchSchema = z.strictObject({
  name: z.string().min(1).max(120).optional(),
  expectedVersion: z.number().int().nonnegative(),
});
export type QueueSummary = z.infer<typeof queueSummarySchema>;
export type TicketView = z.infer<typeof ticketViewSchema>;
export type StationSettings = z.infer<typeof stationSettingsSchema>;
export type StaffAction = z.infer<typeof staffActionSchema>;
export type StaffTicketView = z.infer<typeof staffTicketViewSchema>;
export type StaffQueueSnapshot = z.infer<typeof staffQueueSnapshotSchema>;
export type StaffActionResult = z.infer<typeof staffActionResultSchema>;
export type IssuanceStatus = z.infer<typeof issuanceStatusSchema>;
export type StationHoursRequest = z.infer<typeof stationHoursRequestSchema>;
export type StationHoursResult = z.infer<typeof stationHoursResultSchema>;
export type NoShowTimeoutRequest = z.infer<typeof noShowTimeoutRequestSchema>;
export type NoShowTimeoutResult = z.infer<typeof noShowTimeoutResultSchema>;
