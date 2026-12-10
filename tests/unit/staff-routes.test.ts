import { NextResponse } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ verifyAuthAccessToken: vi.fn() }));
vi.mock("@/modules/queue/db", () => db);
const service = vi.hoisted(() => ({
  readStaffQueue: vi.fn(),
  runStaffAction: vi.fn(),
  setIssuance: vi.fn(),
}));
vi.mock("@/modules/queue/staff-service", () => service);

const { GET: getQueue } = await import("../../src/app/api/staff/queue/route");
const { POST: postAction } =
  await import("../../src/app/api/staff/queue/actions/route");
const { POST: postIssuance } =
  await import("../../src/app/api/staff/issuance/route");

const jwt = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ4In0.c2lnbmF0dXJl";
const user = "00000000-0000-4000-8000-0000000000a1";
const ticketId = "00000000-0000-4000-8000-000000000002";

function req(
  path: string,
  init: {
    method?: string;
    body?: unknown;
    auth?: string | null;
    key?: string | null;
    contentType?: string;
  } = {},
): Request {
  const headers: Record<string, string> = {};
  if (init.auth !== null) headers.authorization = init.auth ?? `Bearer ${jwt}`;
  if (init.method === "POST") {
    headers["content-type"] = init.contentType ?? "application/json";
    if (init.key !== null)
      headers["idempotency-key"] = init.key ?? "staff-retry-key-00001";
  }
  return new Request(`https://example.test${path}`, {
    method: init.method ?? "GET",
    headers,
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  db.verifyAuthAccessToken.mockResolvedValue(user);
});

describe("staff authentication", () => {
  it("rejects missing, malformed and unverified bearer tokens with 401", async () => {
    for (const auth of [null, "Basic abc", `Bearer ${jwt} extra`]) {
      const response = await getQueue(req("/api/staff/queue", { auth }));
      expect(response.status).toBe(401);
    }
    expect(db.verifyAuthAccessToken).not.toHaveBeenCalled();
    db.verifyAuthAccessToken.mockResolvedValue(null);
    expect((await getQueue(req("/api/staff/queue"))).status).toBe(401);
    expect(service.readStaffQueue).not.toHaveBeenCalled();
  });

  it("returns 503 when Auth is unavailable", async () => {
    db.verifyAuthAccessToken.mockRejectedValue(new Error("down"));
    const response = await getQueue(req("/api/staff/queue"));
    expect(response.status).toBe(503);
  });

  it("passes only the verified user id to the service and maps FORBIDDEN", async () => {
    service.readStaffQueue.mockResolvedValue({
      ok: false,
      code: "FORBIDDEN",
      status: 403,
      message: "Active staff membership required",
    });
    const response = await getQueue(req("/api/staff/queue"));
    expect(response.status).toBe(403);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(service.readStaffQueue).toHaveBeenCalledWith(user);
  });
});

describe("POST /api/staff/queue/actions", () => {
  it("requires an Idempotency-Key and a valid action body", async () => {
    const cases = [
      req("/api/staff/queue/actions", {
        method: "POST",
        body: { action: "call_next" },
        key: null,
      }),
      req("/api/staff/queue/actions", {
        method: "POST",
        body: { action: "reorder" },
      }),
      req("/api/staff/queue/actions", {
        method: "POST",
        body: { action: "complete", ticketId },
      }),
      req("/api/staff/queue/actions", {
        method: "POST",
        body: { action: "call_next", ticketId },
      }),
      req("/api/staff/queue/actions", {
        method: "POST",
        body: { action: "call_next" },
        contentType: "text/plain",
      }),
    ];
    for (const request of cases) {
      expect((await postAction(request)).status).toBe(400);
    }
    expect(service.runStaffAction).not.toHaveBeenCalled();
  });

  it("runs a valid command and returns the updated ticket and queue version", async () => {
    const result = { ticket: { id: ticketId }, queueVersion: 9 };
    service.runStaffAction.mockResolvedValue({
      ok: true,
      replay: false,
      result,
    });
    const response = await postAction(
      req("/api/staff/queue/actions", {
        method: "POST",
        body: { action: "complete", ticketId, expectedVersion: 2 },
      }),
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ data: result });
    expect(service.runStaffAction).toHaveBeenCalledWith({
      authUserId: user,
      action: { action: "complete", ticketId, expectedVersion: 2 },
      idempotencyKey: "staff-retry-key-00001",
    });
  });

  it("returns conflict reasons in details", async () => {
    service.runStaffAction.mockResolvedValue({
      ok: false,
      code: "CONFLICT",
      status: 409,
      message: "Queue state changed; refresh and retry",
      details: { reason: "CALLED_TICKET_EXISTS" },
    });
    const response = await postAction(
      req("/api/staff/queue/actions", {
        method: "POST",
        body: { action: "call_next" },
      }),
    );
    expect(response.status).toBe(409);
    const body = await response.json();
    expect(body.error.details).toEqual({ reason: "CALLED_TICKET_EXISTS" });
  });

  it("maps database failure to 503", async () => {
    service.runStaffAction.mockRejectedValue(new Error("db"));
    const response = await postAction(
      req("/api/staff/queue/actions", {
        method: "POST",
        body: { action: "call_next" },
      }),
    );
    expect(response).toBeInstanceOf(NextResponse);
    expect(response.status).toBe(503);
  });
});

describe("POST /api/staff/issuance", () => {
  it("requires a reason to pause", async () => {
    for (const body of [
      { paused: true },
      { paused: true, reason: "   " },
      { paused: "yes" },
    ]) {
      const response = await postIssuance(
        req("/api/staff/issuance", { method: "POST", body, key: null }),
      );
      expect(response.status).toBe(400);
    }
    expect(service.setIssuance).not.toHaveBeenCalled();
  });

  it("pauses with a trimmed reason", async () => {
    service.setIssuance.mockResolvedValue({
      ok: true,
      status: { operatingStatus: "paused", changed: true },
    });
    const response = await postIssuance(
      req("/api/staff/issuance", {
        method: "POST",
        body: { paused: true, reason: " Break ", expectedVersion: 3 },
        key: null,
      }),
    );
    expect(response.status).toBe(200);
    expect(service.setIssuance).toHaveBeenCalledWith({
      authUserId: user,
      paused: true,
      reason: "Break",
      expectedVersion: 3,
    });
  });
});
