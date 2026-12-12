import "server-only";
import { z } from "zod";
import type { ApiError } from "@/lib/contracts/common";
import {
  issuanceStatusSchema,
  stationHoursResultSchema,
  staffActionResultSchema,
  staffQueueSnapshotSchema,
  staffTicketViewSchema,
  type IssuanceStatus,
  type StaffAction,
  type StaffActionResult,
  type StaffQueueSnapshot,
  type StationHoursRequest,
  type StationHoursResult,
  type NoShowTimeoutRequest,
  type NoShowTimeoutResult,
  noShowTimeoutResultSchema,
} from "@/lib/contracts/queue";
import { callRpc } from "./db";

// Non-secret reasons a staff client uses to choose its next step.
export const STAFF_CONFLICT_REASONS = [
  "QUEUE_EMPTY",
  "CALLED_TICKET_EXISTS",
  "NOT_CALLED",
  "TICKET_EXPIRED",
  "STALE_VERSION",
  "NO_SHOW_TIMER",
  "IDEMPOTENCY_MISMATCH",
  "ACTIVE_TICKETS",
  "SERVING_TICKET",
] as const;
type StaffConflictReason = (typeof STAFF_CONFLICT_REASONS)[number];

export type StaffFailure = {
  ok: false;
  code: ApiError["error"]["code"];
  status: number;
  message: string;
  details?: Record<string, unknown>;
};

const KNOWN: Record<string, { status: number; message: string }> = {
  VALIDATION_ERROR: { status: 400, message: "Invalid staff request" },
  FORBIDDEN: { status: 403, message: "Active staff membership required" },
  NOT_FOUND: { status: 404, message: "Ticket not found" },
  CONFLICT: { status: 409, message: "Queue state changed; refresh and retry" },
  STATION_CLOSED: { status: 409, message: "Station is closed" },
};

function sqlCode(raw: unknown): string | null {
  return typeof raw === "object" &&
    raw !== null &&
    "code" in raw &&
    typeof raw.code === "string"
    ? raw.code
    : null;
}

function failure(raw: unknown): StaffFailure {
  const code = sqlCode(raw) ?? "INTERNAL_ERROR";
  const mapped = KNOWN[code];
  if (!mapped) throw new Error("Unexpected database staff result");
  const record = raw as Record<string, unknown>;
  const reason = STAFF_CONFLICT_REASONS.find(
    (known: StaffConflictReason) => known === record.reason,
  );
  const details: Record<string, unknown> = {};
  if (code === "CONFLICT" && reason) details.reason = reason;
  if (reason === "NO_SHOW_TIMER") {
    const at = z.iso.datetime().safeParse(record.skipEligibleAt);
    if (at.success) details.skipEligibleAt = at.data;
  }
  return {
    ok: false,
    code: code as StaffFailure["code"],
    status: mapped.status,
    message: mapped.message,
    details: Object.keys(details).length > 0 ? details : undefined,
  };
}

const snapshotOk = z.object({
  code: z.literal("OK"),
  role: z.enum(["staff", "manager"]),
  queue: z.record(z.string(), z.unknown()),
});
const actionOk = z.object({
  code: z.literal("OK"),
  replay: z.boolean(),
  ticket: staffTicketViewSchema,
  queueVersion: z.number().int().nonnegative(),
});
const issuanceOk = z.object({
  code: z.literal("OK"),
  changed: z.boolean(),
  status: issuanceStatusSchema.omit({ changed: true }),
});

export async function readStaffQueue(
  authUserId: string,
): Promise<{ ok: true; queue: StaffQueueSnapshot } | StaffFailure> {
  const raw = await callRpc("staff_queue_snapshot", {
    p_auth_user_id: authUserId,
  });
  if (sqlCode(raw) !== "OK") return failure(raw);
  const result = snapshotOk.parse(raw);
  return {
    ok: true,
    queue: staffQueueSnapshotSchema.parse({
      ...result.queue,
      role: result.role,
    }),
  };
}

export async function runStaffAction(input: {
  authUserId: string;
  action: StaffAction;
  idempotencyKey: string;
}): Promise<
  { ok: true; result: StaffActionResult; replay: boolean } | StaffFailure
> {
  const { action } = input;
  const raw = await callRpc("staff_queue_action", {
    p_auth_user_id: input.authUserId,
    p_action: action.action,
    p_ticket_id: action.action === "call_next" ? null : action.ticketId,
    p_expected_version:
      action.action === "call_next" ? null : action.expectedVersion,
    p_idempotency_key: input.idempotencyKey,
  });
  if (sqlCode(raw) !== "OK") return failure(raw);
  const parsed = actionOk.parse(raw);
  if (action.action !== "call_next" && parsed.ticket.id !== action.ticketId) {
    throw new Error("Staff action ticket mismatch");
  }
  return {
    ok: true,
    replay: parsed.replay,
    result: staffActionResultSchema.parse({
      ticket: parsed.ticket,
      queueVersion: parsed.queueVersion,
    }),
  };
}

export async function setIssuance(input: {
  authUserId: string;
  paused: boolean;
  reason?: string;
  expectedVersion?: number;
}): Promise<{ ok: true; status: IssuanceStatus } | StaffFailure> {
  const raw = await callRpc("staff_set_issuance", {
    p_auth_user_id: input.authUserId,
    p_paused: input.paused,
    p_reason: input.paused ? (input.reason ?? null) : null,
    p_expected_version: input.expectedVersion ?? null,
  });
  if (sqlCode(raw) !== "OK") return failure(raw);
  const parsed = issuanceOk.parse(raw);
  return { ok: true, status: { ...parsed.status, changed: parsed.changed } };
}

const hoursOk = z.object({
  code: z.literal("OK"),
  changed: z.boolean(),
  hours: stationHoursResultSchema.omit({ changed: true }),
});

// Manager-only. The database re-checks the role and refuses while unfinished
// tickets exist, so an issued ticket's closing time never moves.
export async function setStationHours(
  input: { authUserId: string } & StationHoursRequest,
): Promise<{ ok: true; hours: StationHoursResult } | StaffFailure> {
  const raw = await callRpc("staff_set_hours", {
    p_auth_user_id: input.authUserId,
    p_open_time: input.open,
    p_close_time: input.close,
    p_expected_version: input.expectedVersion ?? null,
  });
  if (sqlCode(raw) !== "OK") {
    const result = failure(raw);
    return result.code === "FORBIDDEN"
      ? { ...result, message: "Manager role required to change hours" }
      : result;
  }
  const parsed = hoursOk.parse(raw);
  return { ok: true, hours: { ...parsed.hours, changed: parsed.changed } };
}

const noShowOk = z.object({
  code: z.literal("OK"),
  changed: z.boolean(),
  setting: noShowTimeoutResultSchema.omit({ changed: true }),
});

// Manager-only (Business Rules v1.3). The database re-checks the role and the
// 60-600 s range, and refuses while a ticket is called.
export async function setNoShowTimeout(
  input: { authUserId: string } & NoShowTimeoutRequest,
): Promise<{ ok: true; setting: NoShowTimeoutResult } | StaffFailure> {
  const raw = await callRpc("staff_set_no_show_timeout", {
    p_auth_user_id: input.authUserId,
    p_seconds: input.seconds,
    p_expected_version: input.expectedVersion ?? null,
  });
  if (sqlCode(raw) !== "OK") {
    const result = failure(raw);
    return result.code === "FORBIDDEN"
      ? {
          ...result,
          message: "Manager role required to change the no-show wait",
        }
      : result;
  }
  const parsed = noShowOk.parse(raw);
  return { ok: true, setting: { ...parsed.setting, changed: parsed.changed } };
}
