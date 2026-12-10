import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { newBrowserCredential } from "../../src/modules/queue/token";

const service = vi.hoisted(() => ({
  issueStudentTicket: vi.fn(),
  cancelStudentTicket: vi.fn(),
  cancelBrowserTicket: vi.fn(),
}));
vi.mock("@/modules/queue/student-service", () => service);

const { POST: issue } = await import("../../src/app/api/tickets/route");
const { POST: cancelByCookie } =
  await import("../../src/app/api/tickets/me/cancel/route");
const { POST: cancelByToken } =
  await import("../../src/app/api/tickets/[token]/cancel/route");

const stationId = "00000000-0000-4000-8000-000000000001";
const credential = newBrowserCredential();
const ticket = {
  id: "00000000-0000-4000-8000-000000000002",
  displayNumber: "A001",
  status: "waiting",
  version: 0,
  peopleAhead: 0,
  calledAt: null,
  updatedAt: "2026-12-10T06:00:00Z",
  operatingDate: "2026-12-10",
};
const token = `pt1.v1.${"A".repeat(43)}`;

function request(
  path: string,
  body: unknown,
  options: {
    cookie?: string | null;
    origin?: string;
    key?: string;
    rawBody?: string;
  } = {},
): NextRequest {
  const headers: Record<string, string> = {
    origin: options.origin ?? "https://example.test",
    host: "example.test",
    "content-type": "application/json",
    "idempotency-key": options.key ?? "synthetic-retry-key-0001",
  };
  if (options.cookie !== null) {
    headers.cookie = `pf_browser=${options.cookie ?? credential}`;
  }
  return new NextRequest(`https://example.test${path}`, {
    method: "POST",
    headers,
    body: options.rawBody ?? JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("POST /api/tickets", () => {
  it("issues with 201, returns the token only in a no-store body", async () => {
    service.issueStudentTicket.mockResolvedValue({
      ok: true,
      ticket,
      token,
      replay: false,
    });
    const response = await issue(request("/api/tickets", { stationId }));
    expect(response.status).toBe(201);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("referrer-policy")).toBe("no-referrer");
    expect(await response.json()).toEqual({ data: { ticket, token } });
    const input = service.issueStudentTicket.mock.calls[0][0];
    expect(input.browserDigestHex).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(input)).not.toContain(credential);
  });

  it("returns 200 for an authorized exact replay", async () => {
    service.issueStudentTicket.mockResolvedValue({
      ok: true,
      ticket,
      token,
      replay: true,
    });
    const response = await issue(request("/api/tickets", { stationId }));
    expect(response.status).toBe(200);
  });

  it("rejects cross-origin, missing cookie and oversize bodies before the service", async () => {
    const cross = await issue(
      request("/api/tickets", { stationId }, { origin: "https://evil.test" }),
    );
    expect(cross.status).toBe(403);
    const noCookie = await issue(
      request("/api/tickets", { stationId }, { cookie: null }),
    );
    expect(noCookie.status).toBe(401);
    const huge = await issue(
      request("/api/tickets", null, {
        rawBody: JSON.stringify({ stationId, pad: "x".repeat(2000) }),
      }),
    );
    expect(huge.status).toBe(400);
    const badKey = await issue(
      request("/api/tickets", { stationId }, { key: "key with spaces 0001" }),
    );
    expect(badKey.status).toBe(400);
    expect(service.issueStudentTicket).not.toHaveBeenCalled();
  });

  it("maps rate limits to 429 with Retry-After and active tickets to a reason", async () => {
    service.issueStudentTicket.mockResolvedValueOnce({
      ok: false,
      code: "RATE_LIMITED",
      status: 429,
      message: "Too many ticket requests",
      retryAfter: 17,
    });
    const limited = await issue(request("/api/tickets", { stationId }));
    expect(limited.status).toBe(429);
    expect(limited.headers.get("retry-after")).toBe("17");
    service.issueStudentTicket.mockResolvedValueOnce({
      ok: false,
      code: "CONFLICT",
      status: 409,
      message: "Ticket state changed; refresh and retry",
      reason: "ACTIVE_TICKET",
    });
    const active = await issue(request("/api/tickets", { stationId }));
    expect(active.status).toBe(409);
    expect((await active.json()).error.details).toEqual({
      reason: "ACTIVE_TICKET",
    });
  });

  it("fails closed with a generic 503 when the backend throws", async () => {
    service.issueStudentTicket.mockRejectedValue(new Error("db down"));
    const response = await issue(request("/api/tickets", { stationId }));
    expect(response.status).toBe(503);
    expect(JSON.stringify(await response.json())).not.toContain("db down");
  });
});

describe("POST /api/tickets/me/cancel", () => {
  it("cancels the cookie-bound ticket without a private token", async () => {
    service.cancelBrowserTicket.mockResolvedValue({
      ok: true,
      ticket: { ...ticket, status: "cancelled", version: 1 },
      replay: false,
    });
    const response = await cancelByCookie(
      request("/api/tickets/me/cancel", { expectedVersion: 0 }),
    );
    expect(response.status).toBe(200);
    expect((await response.json()).data.status).toBe("cancelled");
    const input = service.cancelBrowserTicket.mock.calls[0][0];
    expect(input).toMatchObject({
      idempotencyKey: "synthetic-retry-key-0001",
      expectedVersion: 0,
    });
    expect(input.browserDigestHex).toMatch(/^[0-9a-f]{64}$/);
  });

  it("requires same origin, a valid cookie and a strict body", async () => {
    expect(
      (
        await cancelByCookie(
          request(
            "/api/tickets/me/cancel",
            { expectedVersion: 0 },
            { origin: "https://evil.test" },
          ),
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await cancelByCookie(
          request(
            "/api/tickets/me/cancel",
            { expectedVersion: 0 },
            { cookie: "forged" },
          ),
        )
      ).status,
    ).toBe(401);
    expect(
      (
        await cancelByCookie(
          request("/api/tickets/me/cancel", {
            expectedVersion: 0,
            ticketId: ticket.id,
          }),
        )
      ).status,
    ).toBe(400);
    expect(service.cancelBrowserTicket).not.toHaveBeenCalled();
  });

  it("surfaces non-secret conflict reasons", async () => {
    service.cancelBrowserTicket.mockResolvedValue({
      ok: false,
      code: "CONFLICT",
      status: 409,
      message: "Ticket state changed; refresh and retry",
      reason: "NOT_WAITING",
    });
    const response = await cancelByCookie(
      request("/api/tickets/me/cancel", { expectedVersion: 1 }),
    );
    expect(response.status).toBe(409);
    expect((await response.json()).error.details).toEqual({
      reason: "NOT_WAITING",
    });
  });
});

describe("POST /api/tickets/{token}/cancel", () => {
  it("keeps token cancellation working through the shared validator", async () => {
    service.cancelStudentTicket.mockResolvedValue({
      ok: true,
      ticket: { ...ticket, status: "cancelled", version: 1 },
      replay: false,
    });
    const response = await cancelByToken(
      request(
        `/api/tickets/${token}/cancel`,
        { expectedVersion: 0 },
        {
          cookie: null,
        },
      ),
      { params: Promise.resolve({ token }) },
    );
    expect(response.status).toBe(200);
    expect(service.cancelStudentTicket).toHaveBeenCalledWith({
      token,
      idempotencyKey: "synthetic-retry-key-0001",
      expectedVersion: 0,
    });
  });
});
