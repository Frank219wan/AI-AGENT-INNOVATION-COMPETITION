import { beforeEach, describe, expect, it, vi } from "vitest";
import { stationHoursRequestSchema } from "../../src/lib/contracts/queue";
import { RPC_SIGNATURES } from "../../src/modules/queue/rpc-signatures";

// Business Rules v1.2: manager-configurable daily hours.
const db = vi.hoisted(() => ({
  callRpc: vi.fn(),
  verifyAuthAccessToken: vi.fn(),
}));
vi.mock("@/modules/queue/db", () => db);
vi.mock("../../src/modules/queue/db", () => db);

const { PUT } = await import("../../src/app/api/staff/settings/hours/route");

const jwt = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ4In0.c2lnbmF0dXJl";
const user = "00000000-0000-4000-8000-0000000000a2";
const stationId = "00000000-0000-4000-8000-000000000001";
const day = [{ open: "09:00", close: "21:00" }];
const hours = {
  stationId,
  name: "Synthetic Parcel Station",
  timezone: "Asia/Kuala_Lumpur",
  operatingHours: {
    monday: day,
    tuesday: day,
    wednesday: day,
    thursday: day,
    friday: day,
    saturday: day,
    sunday: day,
  },
  operatingStatus: "open",
  pauseReason: null,
  version: 8,
  updatedAt: "2031-01-06T02:00:00.000000Z",
};

function put(body: unknown, auth: string | null = `Bearer ${jwt}`) {
  const headers: Record<string, string> = {
    "content-type": "application/json",
  };
  if (auth) headers.authorization = auth;
  return new Request("https://example.test/api/staff/settings/hours", {
    method: "PUT",
    headers,
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  db.verifyAuthAccessToken.mockResolvedValue(user);
});

describe("hours request contract", () => {
  it("accepts HH:MM windows with open before close", () => {
    expect(
      stationHoursRequestSchema.safeParse({ open: "09:00", close: "21:00" })
        .success,
    ).toBe(true);
    for (const bad of [
      { open: "9:00", close: "21:00" },
      { open: "09:00", close: "24:00" },
      { open: "17:00", close: "14:00" },
      { open: "14:00", close: "14:00" },
      { open: "09:00", close: "21:00", monday: [] },
    ])
      expect(stationHoursRequestSchema.safeParse(bad).success).toBe(false);
  });
});

describe("PUT /api/staff/settings/hours", () => {
  it("requires a bearer token", async () => {
    const response = await PUT(put({ open: "09:00", close: "21:00" }, null));
    expect(response.status).toBe(401);
    expect(db.callRpc).not.toHaveBeenCalled();
  });

  it("rejects invalid bodies before calling the database", async () => {
    const response = await PUT(put({ open: "21:00", close: "09:00" }));
    expect(response.status).toBe(400);
    expect(db.callRpc).not.toHaveBeenCalled();
  });

  it("sends exact RPC names and returns the new hours", async () => {
    db.callRpc.mockResolvedValue({ code: "OK", changed: true, hours });
    const response = await PUT(
      put({ open: "09:00", close: "21:00", expectedVersion: 7 }),
    );
    expect(response.status).toBe(200);
    const [name, args] = db.callRpc.mock.calls[0];
    expect(name).toBe("staff_set_hours");
    expect(Object.keys(args).sort()).toEqual(
      [...RPC_SIGNATURES.staff_set_hours].sort(),
    );
    expect(args).toEqual({
      p_auth_user_id: user,
      p_open_time: "09:00",
      p_close_time: "21:00",
      p_expected_version: 7,
    });
    const body = await response.json();
    expect(body.data.changed).toBe(true);
    expect(body.data.operatingHours.sunday[0].close).toBe("21:00");
  });

  it("maps non-manager to 403 and active tickets to a 409 reason", async () => {
    db.callRpc.mockResolvedValueOnce({ code: "FORBIDDEN" });
    const forbidden = await PUT(put({ open: "09:00", close: "21:00" }));
    expect(forbidden.status).toBe(403);
    expect((await forbidden.json()).error.message).toMatch(/Manager/);

    db.callRpc.mockResolvedValueOnce({
      code: "CONFLICT",
      reason: "ACTIVE_TICKETS",
    });
    const busy = await PUT(put({ open: "09:00", close: "21:00" }));
    expect(busy.status).toBe(409);
    expect((await busy.json()).error.details.reason).toBe("ACTIVE_TICKETS");
  });

  it("returns 503 when the database fails", async () => {
    db.callRpc.mockRejectedValue(new Error("down"));
    const response = await PUT(put({ open: "09:00", close: "21:00" }));
    expect(response.status).toBe(503);
  });
});
