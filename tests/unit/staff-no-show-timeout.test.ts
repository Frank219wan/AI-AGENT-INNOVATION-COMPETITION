import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  noShowTimeoutRequestSchema,
  staffQueueSnapshotSchema,
} from "../../src/lib/contracts/queue";
import { RPC_SIGNATURES } from "../../src/modules/queue/rpc-signatures";
import { createMockStaffClient } from "../../src/modules/staff/mock-client";

// Business Rules v1.3: manager-configurable no-show grace period (60-600 s).
const db = vi.hoisted(() => ({
  callRpc: vi.fn(),
  verifyAuthAccessToken: vi.fn(),
}));
vi.mock("@/modules/queue/db", () => db);
vi.mock("../../src/modules/queue/db", () => db);

const { PUT } =
  await import("../../src/app/api/staff/settings/no-show-timeout/route");

const jwt = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ4In0.c2lnbmF0dXJl";
const user = "00000000-0000-4000-8000-0000000000a2";
const stationId = "00000000-0000-4000-8000-000000000001";
const setting = {
  stationId,
  noShowTimeoutSeconds: 120,
  version: 9,
  updatedAt: "2031-01-07T06:00:00.000000Z",
};

function put(body: unknown, auth: string | null = `Bearer ${jwt}`) {
  const headers: Record<string, string> = {
    "content-type": "application/json",
  };
  if (auth) headers.authorization = auth;
  return new Request(
    "https://example.test/api/staff/settings/no-show-timeout",
    { method: "PUT", headers, body: JSON.stringify(body) },
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  db.verifyAuthAccessToken.mockResolvedValue(user);
});

describe("no-show timeout contract", () => {
  it("accepts whole seconds from 60 to 600 only", () => {
    for (const seconds of [60, 180, 600])
      expect(noShowTimeoutRequestSchema.safeParse({ seconds }).success).toBe(
        true,
      );
    for (const bad of [
      { seconds: 59 },
      { seconds: 601 },
      { seconds: 90.5 },
      { seconds: "120" },
      {},
      { seconds: 120, extra: true },
    ])
      expect(noShowTimeoutRequestSchema.safeParse(bad).success).toBe(false);
  });

  it("keeps the snapshot field optional for older servers", () => {
    const shape = staffQueueSnapshotSchema.shape.noShowTimeoutSeconds;
    expect(shape.safeParse(undefined).success).toBe(true);
    expect(shape.safeParse(300).success).toBe(true);
    expect(shape.safeParse(30).success).toBe(false);
  });
});

describe("PUT /api/staff/settings/no-show-timeout", () => {
  it("requires a bearer token", async () => {
    const response = await PUT(put({ seconds: 120 }, null));
    expect(response.status).toBe(401);
    expect(db.callRpc).not.toHaveBeenCalled();
  });

  it("rejects out-of-range values before calling the database", async () => {
    const response = await PUT(put({ seconds: 30 }));
    expect(response.status).toBe(400);
    expect(db.callRpc).not.toHaveBeenCalled();
  });

  it("sends exact RPC names and returns the new value", async () => {
    db.callRpc.mockResolvedValue({ code: "OK", changed: true, setting });
    const response = await PUT(put({ seconds: 120, expectedVersion: 8 }));
    expect(response.status).toBe(200);
    const [name, args] = db.callRpc.mock.calls[0];
    expect(name).toBe("staff_set_no_show_timeout");
    expect(Object.keys(args).sort()).toEqual(
      [...RPC_SIGNATURES.staff_set_no_show_timeout].sort(),
    );
    expect(args).toEqual({
      p_auth_user_id: user,
      p_seconds: 120,
      p_expected_version: 8,
    });
    const body = await response.json();
    expect(body.data).toEqual({ ...setting, changed: true });
  });

  it("maps non-manager to 403 and a called ticket to a 409 reason", async () => {
    db.callRpc.mockResolvedValueOnce({ code: "FORBIDDEN" });
    const forbidden = await PUT(put({ seconds: 120 }));
    expect(forbidden.status).toBe(403);
    expect((await forbidden.json()).error.message).toMatch(/Manager/);

    db.callRpc.mockResolvedValueOnce({
      code: "CONFLICT",
      reason: "SERVING_TICKET",
    });
    const busy = await PUT(put({ seconds: 120 }));
    expect(busy.status).toBe(409);
    expect((await busy.json()).error.details.reason).toBe("SERVING_TICKET");
  });

  it("returns 503 when the database fails", async () => {
    db.callRpc.mockRejectedValue(new Error("down"));
    const response = await PUT(put({ seconds: 120 }));
    expect(response.status).toBe(503);
  });
});

describe("staff demo adapter no-show wait", () => {
  it("is manager-only, refused while serving, and drives the next call", async () => {
    let elapsed = 0;
    const staff = createMockStaffClient("staff", () => elapsed);
    await expect(staff.setNoShowTimeout({ seconds: 60 })).rejects.toMatchObject(
      { code: "FORBIDDEN" },
    );

    const manager = createMockStaffClient("manager", () => elapsed);
    const first = await manager.queue();
    expect(first.noShowTimeoutSeconds).toBe(180);
    await expect(
      manager.setNoShowTimeout({ seconds: 60 }),
    ).rejects.toMatchObject({ code: "CONFLICT" });

    const current = first.current!;
    await manager.act({
      action: "complete",
      ticketId: current.id,
      expectedVersion: current.version,
    });
    await manager.setNoShowTimeout({ seconds: 60 });
    elapsed = 1_000;
    await manager.act({ action: "call_next" });
    const called = (await manager.queue()).current!;
    expect(
      Date.parse(called.skipEligibleAt!) - Date.parse(called.calledAt!),
    ).toBe(60_000);
    expect((await manager.queue()).noShowTimeoutSeconds).toBe(60);
  });
});
