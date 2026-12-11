import "server-only";
import { z } from "zod";
import { ticketViewSchema, type TicketView } from "@/lib/contracts/queue";
import type { ApiError } from "@/lib/contracts/common";
import { readTicketRecordByDigest, studentWriteRpc } from "./db";
import type { ValidatedIssueRequest } from "./issue-request";
import {
  activeSigningKey,
  deriveTicketToken,
  looksLikeTicketToken,
  newTicketId,
  signingKeyForVersion,
  ticketTokenDigest,
  verifyTicketToken,
} from "./token";

type ErrorCode = ApiError["error"]["code"];
type ServiceFailure = {
  ok: false;
  code: ErrorCode;
  status: number;
  message: string;
  retryAfter?: number;
  reason?: FailureReason;
};
// Non-secret reasons the owning browser needs to choose its next step,
// forwarded only for the error code that can carry them.
const FAILURE_REASONS = {
  CONFLICT: ["ACTIVE_TICKET", "NOT_WAITING", "STALE_VERSION"],
  // API_CONTRACT: a consumed approval reused by a different request.
  APPROVAL_EXPIRED: ["APPROVAL_USED"],
} as const;
type FailureReason =
  (typeof FAILURE_REASONS)[keyof typeof FAILURE_REASONS][number];
type IssueSuccess = {
  ok: true;
  ticket: TicketView;
  token: string;
  replay: boolean;
};
type CancelSuccess = { ok: true; ticket: TicketView; replay: boolean };

const hexDigest = z.string().regex(/^[0-9a-f]{64}$/);
const issueOk = z.object({
  code: z.literal("OK"),
  replay: z.boolean(),
  ticketId: z.string().uuid(),
  tokenDigest: hexDigest,
  keyVersion: z.string().regex(/^v[1-9][0-9]*$/),
});
const cancelOk = z.object({
  code: z.literal("OK"),
  replay: z.boolean(),
  ticket: ticketViewSchema,
});

function sqlCode(value: unknown): string | null {
  if (typeof value !== "object" || value === null || !("code" in value))
    return null;
  return typeof value.code === "string" ? value.code : null;
}

function failure(code: string, raw: unknown): ServiceFailure {
  const known: Record<string, { status: number; message: string }> = {
    VALIDATION_ERROR: { status: 400, message: "Invalid ticket request" },
    NOT_FOUND: { status: 404, message: "Ticket or station not found" },
    CONFLICT: {
      status: 409,
      message: "Ticket state changed; refresh and retry",
    },
    RATE_LIMITED: { status: 429, message: "Too many ticket requests" },
    STATION_CLOSED: { status: 409, message: "Station is closed" },
    ISSUANCE_PAUSED: { status: 409, message: "Ticket issuance is paused" },
    APPROVAL_REQUIRED: {
      status: 403,
      message: "Fresh user confirmation required",
    },
    APPROVAL_EXPIRED: {
      status: 409,
      message: "Confirmation expired or already used; confirm again",
    },
  };
  const mapped = known[code];
  if (!mapped) throw new Error("Unexpected database ticket result");
  const retryAfter =
    code === "RATE_LIMITED" &&
    typeof raw === "object" &&
    raw !== null &&
    "retryAfter" in raw &&
    typeof raw.retryAfter === "number" &&
    Number.isInteger(raw.retryAfter) &&
    raw.retryAfter > 0
      ? raw.retryAfter
      : undefined;
  const allowed: readonly FailureReason[] =
    code === "CONFLICT" || code === "APPROVAL_EXPIRED"
      ? FAILURE_REASONS[code]
      : [];
  const rawReason =
    typeof raw === "object" && raw !== null && "reason" in raw
      ? raw.reason
      : undefined;
  const reason = allowed.find((known) => known === rawReason);
  return {
    ok: false,
    code: code as ErrorCode,
    status: mapped.status,
    message: mapped.message,
    retryAfter,
    reason,
  };
}

/**
 * Browser issuance after an explicit student action. The route accepts only a
 * same-origin request carrying the server-created cookie, so an LLM tool cannot
 * reach it; Agent issuance must go through the separate approval flow.
 */
export async function issueStudentTicket(
  input: ValidatedIssueRequest,
  /** Server-validated human approval id for Agent issuance; never from an LLM. */
  approvalId?: string,
): Promise<IssueSuccess | ServiceFailure> {
  const ticketId = newTicketId();
  const active = activeSigningKey();
  const candidate = deriveTicketToken(
    input.stationId,
    ticketId,
    active.version,
    active.key,
  );
  const candidateDigestHex = ticketTokenDigest(candidate).toString("hex");
  const args = {
    p_station_id: input.stationId,
    p_browser_digest_hex: input.browserDigestHex,
    p_idempotency_key: input.idempotencyKey,
    p_fingerprint_hex: input.requestFingerprintHex,
    p_ticket_id: ticketId,
    p_token_digest_hex: candidateDigestHex,
    p_key_version: active.version,
  };
  const raw =
    approvalId === undefined
      ? await studentWriteRpc("issue_ticket_atomic_hex", args)
      : await studentWriteRpc("issue_ticket_with_approval_hex", {
          ...args,
          p_approval_id: approvalId,
        });
  const code = sqlCode(raw);
  if (code !== "OK") return failure(code ?? "INTERNAL_ERROR", raw);
  const result = issueOk.parse(raw);
  if (
    !result.replay &&
    (result.ticketId !== ticketId ||
      result.tokenDigest !== candidateDigestHex ||
      result.keyVersion !== active.version)
  ) {
    throw new Error("Issued ticket identity mismatch");
  }
  const key = signingKeyForVersion(result.keyVersion);
  if (!key) throw new Error("Historical ticket signing key unavailable");
  const token = deriveTicketToken(
    input.stationId,
    result.ticketId,
    result.keyVersion,
    key,
  );
  if (
    !verifyTicketToken(
      token,
      input.stationId,
      result.ticketId,
      Buffer.from(result.tokenDigest, "hex"),
      result.keyVersion,
      key,
    )
  ) {
    throw new Error("Ticket replay digest mismatch");
  }
  const record = await readTicketRecordByDigest(result.tokenDigest);
  if (
    !record ||
    record.ticket.id !== result.ticketId ||
    record.stationId !== input.stationId ||
    record.tokenDigest !== result.tokenDigest
  ) {
    throw new Error("Issued ticket projection unavailable");
  }
  return { ok: true, ticket: record.ticket, token, replay: result.replay };
}

export async function cancelStudentTicket(input: {
  token: string;
  idempotencyKey: string;
  expectedVersion: number;
}): Promise<CancelSuccess | ServiceFailure> {
  if (!looksLikeTicketToken(input.token)) {
    return failure("NOT_FOUND", null);
  }
  const digestHex = ticketTokenDigest(input.token).toString("hex");
  const record = await readTicketRecordByDigest(digestHex);
  if (
    !record ||
    !verifyTicketToken(
      input.token,
      record.stationId,
      record.ticket.id,
      Buffer.from(record.tokenDigest, "hex"),
      record.keyVersion,
      signingKeyForVersion(record.keyVersion),
    )
  ) {
    return failure("NOT_FOUND", null);
  }
  const raw = await studentWriteRpc("cancel_waiting_ticket_hex", {
    p_station_id: record.stationId,
    p_token_digest_hex: digestHex,
    p_idempotency_key: input.idempotencyKey,
    p_expected_version: input.expectedVersion,
  });
  const code = sqlCode(raw);
  if (code !== "OK") return failure(code ?? "INTERNAL_ERROR", raw);
  const result = cancelOk.parse(raw);
  if (
    result.ticket.id !== record.ticket.id ||
    result.ticket.status !== "cancelled"
  )
    throw new Error("Cancelled ticket projection mismatch");
  return { ok: true, ticket: result.ticket, replay: result.replay };
}

/**
 * Cancel the waiting ticket bound to this browser cookie. Used after
 * GET /api/tickets/me recovery, where the private token is not re-sent.
 */
export async function cancelBrowserTicket(input: {
  browserDigestHex: string;
  idempotencyKey: string;
  expectedVersion: number;
}): Promise<CancelSuccess | ServiceFailure> {
  const raw = await studentWriteRpc("cancel_browser_ticket_hex", {
    p_browser_digest_hex: input.browserDigestHex,
    p_idempotency_key: input.idempotencyKey,
    p_expected_version: input.expectedVersion,
  });
  const code = sqlCode(raw);
  if (code !== "OK") return failure(code ?? "INTERNAL_ERROR", raw);
  const result = cancelOk.parse(raw);
  if (result.ticket.status !== "cancelled")
    throw new Error("Cancelled ticket projection mismatch");
  return { ok: true, ticket: result.ticket, replay: result.replay };
}
