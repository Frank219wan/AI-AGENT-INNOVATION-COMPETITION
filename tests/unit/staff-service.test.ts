import { beforeEach, describe, expect, it, vi } from "vitest";
import { RPC_SIGNATURES } from "../../src/modules/queue/rpc-signatures";

// PostgREST resolves RPCs by parameter name, so every call must send exactly
// the names in RPC_SIGNATURES (checked against pg_proc by rpc-signatures.mjs).
const db = vi.hoisted(() => ({ callRpc: vi.fn() }));
vi.mock("@/modules/queue/db", () => db);
vi.mock("../../src/modules/queue/db", () => db);

const { readStaffQueue, runStaffAction, setIssuance } =
  await import("../../src/modules/queue/staff-service");

const user = "00000000-0000-4000-8000-0000000000a1";
const stationId = "00000000-0000-4000-8000-000000000001";
const ticket = {
  id: "00000000-0000-4000-8000-000000000002",
  displayNumber: "A001",
  status: "called",
  version: 1,
  createdAt: "2030-12-20T06:01:00.000000Z",
  calledAt: "2030-12-20T06:03:00.000000Z",
  skipEligibleAt: "2030-12-20T06:06:00.000000Z",
  completedAt: null,
  updatedAt: "2030-12-20T06:03:00.000000Z",
  operatingDate: "2030-12-20",
};

function expectExactArgs(call: unknown[]) {
  const [name, args] = call as [keyof typeof RPC_SIGNATURES, object];
  expect(Object.keys(args ?? {}).sort()).toEqual(
    [...RPC_SIGNATURES[name]].sort(),
  );
}

beforeEach(() => vi.clearAllMocks());

describe("staff service RPC contract", () => {
  it("sends exact staff_queue_action names for call_next and ticket commands", async () => {
    db.callRpc.mockResolvedValue({
      code: "OK",
      replay: false,
      ticket,
      queueVersion: 7,
    });
    const called = await runStaffAction({
      authUserId: user,
      action: { action: "call_next" },
      idempotencyKey: "staff-key-0000000001",
    });
    expect(called).toEqual({
      ok: true,
      replay: false,
      result: { ticket, queueVersion: 7 },
    });
    expect(db.callRpc.mock.calls[0][0]).toBe("staff_queue_action");
    expectExactArgs(db.callRpc.mock.calls[0]);
    expect(db.callRpc.mock.calls[0][1]).toMatchObject({
      p_action: "call_next",
      p_ticket_id: null,
      p_expected_version: null,
    });

    await runStaffAction({
      authUserId: user,
      action: { action: "complete", ticketId: ticket.id, expectedVersion: 1 },
      idempotencyKey: "staff-key-0000000002",
    });
    expectExactArgs(db.callRpc.mock.calls[1]);
    expect(db.callRpc.mock.calls[1][1]).toMatchObject({
      p_ticket_id: ticket.id,
      p_expected_version: 1,
    });
  });

  it("sends exact snapshot and issuance names", async () => {
    db.callRpc.mockResolvedValueOnce({
      code: "OK",
      role: "manager",
      queue: {
        stationId,
        stationName: "Synthetic",
        operatingDate: "2030-12-20",
        operatingStatus: "open",
        pauseReason: null,
        version: 3,
        updatedAt: "2030-12-20T06:03:00.000000Z",
        asOf: "2030-12-20T06:04:00.000000Z",
        current: ticket,
        waitingCount: 0,
        waiting: [],
        recent: [],
        counts: { completed: 0, skipped: 0, cancelled: 0, expired: 0 },
      },
    });
    const snapshot = await readStaffQueue(user);
    expect(snapshot.ok && snapshot.queue.role).toBe("manager");
    expectExactArgs(db.callRpc.mock.calls[0]);

    db.callRpc.mockResolvedValueOnce({
      code: "OK",
      changed: true,
      status: {
        stationId,
        operatingStatus: "paused",
        issuancePaused: true,
        pauseReason: "Break",
        version: 4,
        updatedAt: "2030-12-20T06:05:00.000000Z",
      },
    });
    const paused = await setIssuance({
      authUserId: user,
      paused: true,
      reason: "Break",
    });
    expect(paused.ok && paused.status.changed).toBe(true);
    expectExactArgs(db.callRpc.mock.calls[1]);
    expect(db.callRpc.mock.calls[1][1]).toMatchObject({
      p_expected_version: null,
      p_reason: "Break",
    });
  });

  it("maps conflicts to non-secret reasons and drops unknown fields", async () => {
    db.callRpc.mockResolvedValue({
      code: "CONFLICT",
      reason: "NO_SHOW_TIMER",
      skipEligibleAt: "2030-12-20T06:06:00.000000Z",
      internal: "x",
    });
    const result = await runStaffAction({
      authUserId: user,
      action: { action: "skip", ticketId: ticket.id, expectedVersion: 1 },
      idempotencyKey: "staff-key-0000000003",
    });
    expect(result).toEqual({
      ok: false,
      code: "CONFLICT",
      status: 409,
      message: expect.any(String),
      details: {
        reason: "NO_SHOW_TIMER",
        skipEligibleAt: "2030-12-20T06:06:00.000000Z",
      },
    });
    db.callRpc.mockResolvedValue({ code: "FORBIDDEN" });
    expect(await readStaffQueue(user)).toMatchObject({
      ok: false,
      code: "FORBIDDEN",
      status: 403,
    });
  });
});
