import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  deriveTicketToken,
  newBrowserCredential,
  browserCredentialDigest,
  issueRequestFingerprint,
  ticketTokenDigest,
} from "../../src/modules/queue/token";

// The exact RPC argument names must match the SQL signatures; PostgREST
// resolves functions by named parameters and rejects any missing one.
const db = vi.hoisted(() => ({
  studentWriteRpc: vi.fn(),
  readTicketRecordByDigest: vi.fn(),
}));
vi.mock("@/modules/queue/db", () => db);
vi.mock("../../src/modules/queue/db", () => db);

const { issueStudentTicket, cancelBrowserTicket } =
  await import("../../src/modules/queue/student-service");

const stationId = "00000000-0000-4000-8000-000000000001";
const keyB64 = Buffer.alloc(32, 9).toString("base64url");

beforeEach(() => {
  vi.clearAllMocks();
  process.env.TICKET_TOKEN_ACTIVE_KEY_VERSION = "v1";
  process.env.TICKET_TOKEN_HMAC_KEY_V1 = keyB64;
});

describe("student service RPC contract", () => {
  it("calls issue_ticket_atomic_hex with every SQL parameter", async () => {
    const browserDigestHex = browserCredentialDigest(
      newBrowserCredential(),
    )!.toString("hex");
    db.studentWriteRpc.mockImplementation(async (_name, args) => {
      const token = deriveTicketToken(
        stationId,
        args.p_ticket_id,
        "v1",
        Buffer.from(keyB64, "base64url"),
      );
      db.readTicketRecordByDigest.mockResolvedValue({
        stationId,
        keyVersion: "v1",
        tokenDigest: ticketTokenDigest(token).toString("hex"),
        ticket: {
          id: args.p_ticket_id,
          displayNumber: "A001",
          status: "waiting",
          version: 0,
          peopleAhead: 0,
          calledAt: null,
          updatedAt: "2026-12-10T06:00:00Z",
          operatingDate: "2026-12-10",
        },
      });
      return {
        code: "OK",
        replay: false,
        ticketId: args.p_ticket_id,
        tokenDigest: args.p_token_digest_hex,
        keyVersion: "v1",
      };
    });
    const result = await issueStudentTicket({
      stationId,
      browserDigestHex,
      idempotencyKey: "synthetic-retry-key-0001",
      requestFingerprintHex: issueRequestFingerprint(stationId).toString("hex"),
    });
    expect(result.ok).toBe(true);
    const [name, args] = db.studentWriteRpc.mock.calls[0];
    expect(name).toBe("issue_ticket_atomic_hex");
    expect(Object.keys(args).sort()).toEqual([
      "p_browser_digest_hex",
      "p_fingerprint_hex",
      "p_idempotency_key",
      "p_key_version",
      "p_station_id",
      "p_ticket_id",
      "p_token_digest_hex",
    ]);
    expect(args.p_station_id).toBe(stationId);
  });

  it("calls cancel_browser_ticket_hex with its three SQL parameters", async () => {
    db.studentWriteRpc.mockResolvedValue({ code: "NOT_FOUND" });
    await cancelBrowserTicket({
      browserDigestHex: "a".repeat(64),
      idempotencyKey: "synthetic-retry-key-0001",
      expectedVersion: 0,
    });
    const [name, args] = db.studentWriteRpc.mock.calls[0];
    expect(name).toBe("cancel_browser_ticket_hex");
    expect(Object.keys(args).sort()).toEqual([
      "p_browser_digest_hex",
      "p_expected_version",
      "p_idempotency_key",
    ]);
  });

  const issueInput = {
    stationId,
    browserDigestHex: "a".repeat(64),
    idempotencyKey: "synthetic-retry-key-0001",
    requestFingerprintHex: "b".repeat(64),
  };
  const approvalId = "00000000-0000-4000-8000-0000000000c1";

  it("forwards APPROVAL_USED for a consumed approval reused by another request", async () => {
    db.studentWriteRpc.mockResolvedValue({
      code: "APPROVAL_EXPIRED",
      reason: "APPROVAL_USED",
    });
    const result = await issueStudentTicket(issueInput, approvalId);
    expect(result).toMatchObject({
      ok: false,
      code: "APPROVAL_EXPIRED",
      status: 409,
      reason: "APPROVAL_USED",
    });
  });

  it("omits the reason for a plainly expired approval", async () => {
    db.studentWriteRpc.mockResolvedValue({ code: "APPROVAL_EXPIRED" });
    const result = await issueStudentTicket(issueInput, approvalId);
    expect(result).toMatchObject({ ok: false, code: "APPROVAL_EXPIRED" });
    expect(result.ok === false && result.reason).toBeUndefined();
  });

  it("does not forward a reason that belongs to another error code", async () => {
    db.studentWriteRpc.mockResolvedValue({
      code: "APPROVAL_EXPIRED",
      reason: "ACTIVE_TICKET",
    });
    const expired = await issueStudentTicket(issueInput, approvalId);
    expect(expired.ok === false && expired.reason).toBeUndefined();
    db.studentWriteRpc.mockResolvedValue({
      code: "CONFLICT",
      reason: "APPROVAL_USED",
    });
    const conflict = await issueStudentTicket(issueInput);
    expect(conflict.ok === false && conflict.reason).toBeUndefined();
  });

  it("keeps forwarding known CONFLICT reasons", async () => {
    db.studentWriteRpc.mockResolvedValue({
      code: "CONFLICT",
      reason: "ACTIVE_TICKET",
    });
    const result = await issueStudentTicket(issueInput);
    expect(result).toMatchObject({ status: 409, reason: "ACTIVE_TICKET" });
  });
});
