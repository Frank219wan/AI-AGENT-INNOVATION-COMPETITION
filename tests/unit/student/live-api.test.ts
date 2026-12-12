import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_STATION_SETTINGS } from "../../../src/lib/business-rules";
import { mockQueueSummary, mockTicket } from "../../../src/lib/mocks/fixtures";
import {
  LiveStudentApi,
  LIVE_REQUEST_KEY,
} from "../../../src/modules/student/services/live-api";
import { selectStudentMode } from "../../../src/modules/student/services/runtime";
import type { StudentTicket } from "../../../src/modules/student/types";

const token = `pt1.v1.${"A".repeat(43)}`; // Synthetic transport fixture, not a credential.
const key = "student-http-logical-request-001";
const ok = (data: unknown, status = 200) => Response.json({ data }, { status });
const fail = (code: string, status: number, headers?: HeadersInit) =>
  Response.json(
    {
      error: {
        code,
        message: "Not displayed raw",
        requestId: "synthetic-request",
      },
    },
    { status, headers },
  );
function fixture() {
  const values = new Map<string, string>();
  const journal = {
    getItem: (name: string) => values.get(name) ?? null,
    setItem: (name: string, value: string) => {
      values.set(name, value);
    },
    removeItem: (name: string) => {
      values.delete(name);
    },
  };
  const state = {
    queue: structuredClone(mockQueueSummary),
    ticket: { ...structuredClone(mockTicket), version: 7 } as StudentTicket,
    active: null as StudentTicket | null,
    privateTicket: null as StudentTicket | null,
  };
  const handlers = {
    issue: async () => {
      state.active = state.ticket;
      state.privateTicket = state.ticket;
      return ok({ ticket: state.ticket, token }, 201);
    },
    bootstrap: async () => ok({ ready: true }),
    agentIssue: async () => {
      state.active = state.ticket;
      return ok({ ticket: state.ticket, token }, 201);
    },
    queue: async () => ok(state.queue),
    cancel: async () => {
      const cancelled: StudentTicket = {
        ...state.ticket,
        status: "cancelled",
        version: 8,
        peopleAhead: null,
      };
      state.active = null;
      state.privateTicket = cancelled;
      return ok(cancelled);
    },
  };
  const transport = vi.fn<typeof fetch>(async (input, init) => {
    const url = String(input);
    if (url === "/api/browser-session") return handlers.bootstrap();
    if (url === "/api/stations/current/queue") return handlers.queue();
    if (url === "/api/stations/current/hours")
      return ok({
        ...DEFAULT_STATION_SETTINGS,
        ...state.queue,
        name: state.queue.stationName,
        timezone: "Asia/Kuala_Lumpur",
      });
    if (url === "/api/tickets" && init?.method === "POST")
      return handlers.issue();
    if (url === "/api/agent/issue-ticket" && init?.method === "POST")
      return handlers.agentIssue();
    if (url.endsWith("/cancel")) return handlers.cancel();
    if (url === "/api/tickets/me")
      return state.active ? ok(state.active) : fail("NOT_FOUND", 404);
    if (url.startsWith("/api/tickets/"))
      return state.privateTicket
        ? ok(state.privateTicket)
        : fail("NOT_FOUND", 404);
    throw new Error("Unexpected synthetic endpoint");
  });
  const create = (
    extra: Partial<ConstructorParameters<typeof LiveStudentApi>[0]> = {},
  ) =>
    new LiveStudentApi({
      fetch: transport,
      journal,
      origin: "http://localhost:3000",
      ...extra,
    });
  return { journal, values, state, handlers, transport, create };
}
afterEach(() => vi.useRealTimers());
describe("Approved student HTTP transport (no real backend)", () => {
  it("defaults to Live and permits Mock only by explicit development selection", () => {
    expect(selectStudentMode("development", "")).toBe("live");
    expect(selectStudentMode("development", "?runtime=mock")).toBe("mock");
    expect(selectStudentMode("development", "?demo=waiting")).toBe("mock");
    expect(selectStudentMode("production", "?runtime=mock&demo=waiting")).toBe(
      "live",
    );
    expect(selectStudentMode("test", "?runtime=mock")).toBe("live");
  });
  it("reads authoritative versions/hours without bootstrapping or issuing", async () => {
    const f = fixture();
    f.state.active = f.state.ticket;
    const snapshot = await f.create().read();
    expect(snapshot.ticket).toEqual(f.state.ticket);
    expect(snapshot.ticket?.version).toBe(7);
    expect(snapshot.queue).toEqual(f.state.queue);
    expect(snapshot.hours).toEqual({
      timezone: "Asia/Kuala_Lumpur",
      opens: "14:00",
      closes: "17:00",
    });
    expect(f.transport.mock.calls.every(([, init]) => !init?.method)).toBe(
      true,
    );
  });
  it("bootstraps first, sends only stationId and the same key, and never stores private tokens", async () => {
    const f = fixture();
    const api = f.create();
    const [first, duplicate] = await Promise.all([
      api.issue({ stationId: f.state.queue.stationId, idempotencyKey: key }),
      api.issue({ stationId: f.state.queue.stationId, idempotencyKey: key }),
    ]);
    expect(first).toEqual(duplicate);
    expect(f.transport.mock.calls.map(([url]) => url)).toEqual([
      "/api/browser-session",
      "/api/tickets",
    ]);
    const init = f.transport.mock.calls[1][1]!;
    expect(init.credentials).toBe("same-origin");
    expect(init.cache).toBe("no-store");
    expect(init.referrerPolicy).toBe("no-referrer");
    expect(JSON.parse(String(init.body))).toEqual({
      stationId: f.state.queue.stationId,
    });
    expect(new Headers(init.headers).get("Idempotency-Key")).toBe(key);
    expect(f.values.has(LIVE_REQUEST_KEY)).toBe(false);
    expect(JSON.stringify(await api.read())).not.toContain(token);
    expect(api.privateTicketLink(first.id)).toBe(
      `http://localhost:3000/student/ticket#ticket=${token}`,
    );
  });
  it("does not issue when bootstrap fails", async () => {
    const f = fixture();
    f.handlers.bootstrap = async () => fail("FORBIDDEN", 403);
    await expect(
      f
        .create()
        .issue({ stationId: f.state.queue.stationId, idempotencyKey: key }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(f.transport).toHaveBeenCalledTimes(1);
    expect(f.values.size).toBe(0);
  });
  it.each([
    ["VALIDATION_ERROR", 400],
    ["UNAUTHENTICATED", 401],
    ["FORBIDDEN", 403],
    ["NOT_FOUND", 404],
    ["CONFLICT", 409],
    ["STATION_CLOSED", 409],
    ["ISSUANCE_PAUSED", 409],
  ])("surfaces %s without a false success", async (code, status) => {
    const f = fixture();
    f.handlers.issue = async () => fail(String(code), Number(status));
    const api = f.create();
    await expect(
      api.issue({ stationId: f.state.queue.stationId, idempotencyKey: key }),
    ).rejects.toMatchObject({ code });
    expect(f.state.active).toBeNull();
    expect(api.pendingWriteMessage()).toBeNull();
  });
  it("honors Retry-After and replays the original key after the deadline", async () => {
    const f = fixture();
    let now = 1000;
    const success = f.handlers.issue;
    f.handlers.issue = async () =>
      fail("RATE_LIMITED", 429, { "Retry-After": "12" });
    const api = f.create({ now: () => now });
    await expect(
      api.issue({ stationId: f.state.queue.stationId, idempotencyKey: key }),
    ).rejects.toMatchObject({ code: "RATE_LIMITED", retryAt: 13000 });
    const count = f.transport.mock.calls.length;
    await expect(api.retryPending()).rejects.toMatchObject({
      code: "RATE_LIMITED",
    });
    await expect(
      api.issue({ stationId: f.state.queue.stationId, idempotencyKey: key }),
    ).rejects.toMatchObject({ code: "RATE_LIMITED" });
    expect(f.transport).toHaveBeenCalledTimes(count);
    now = 13000;
    f.handlers.issue = success;
    expect((await api.retryPending()).id).toBe(f.state.ticket.id);
    const posts = f.transport.mock.calls.filter(
      ([url]) => url === "/api/tickets",
    );
    expect(
      posts.map(([, init]) =>
        new Headers(init?.headers).get("Idempotency-Key"),
      ),
    ).toEqual([key, key]);
  });
  it("persists a 503 Retry-After deadline across reload before unknown-outcome replay", async () => {
    const f = fixture();
    let now = 1000;
    f.handlers.issue = async () =>
      fail("UPSTREAM_UNAVAILABLE", 503, { "Retry-After": "12" });
    await expect(
      f
        .create({ now: () => now })
        .issue({ stationId: f.state.queue.stationId, idempotencyKey: key }),
    ).rejects.toMatchObject({ code: "OUTCOME_UNKNOWN" });
    const restored = f.create({ now: () => now });
    const before = f.transport.mock.calls.length;
    await expect(restored.retryPending()).rejects.toMatchObject({
      code: "RATE_LIMITED",
    });
    expect(f.transport).toHaveBeenCalledTimes(before);
    now = 13000;
    f.handlers.issue = async () => ok({ ticket: f.state.ticket, token });
    expect((await restored.retryPending()).id).toBe(f.state.ticket.id);
  });
  it("refuses a cancellation result for a different reviewed ticket", async () => {
    const f = fixture();
    f.state.active = f.state.ticket;
    f.handlers.cancel = async () =>
      ok({
        ...f.state.ticket,
        id: "00000000-0000-4000-8000-000000000999",
        status: "cancelled",
      });
    const api = f.create();
    await expect(
      api.cancel({ ticketId: f.state.ticket.id, expectedVersion: 7 }),
    ).rejects.toMatchObject({ code: "OUTCOME_UNKNOWN" });
    expect(api.pendingWriteMessage()).toBeTruthy();
  });
  it.each(["lost response", "503", "malformed success"])(
    "retains unknown %s through reload and safely replays the same request",
    async (kind) => {
      const f = fixture();
      const success = f.handlers.issue;
      f.handlers.issue = async () => {
        await success();
        if (kind === "503") return fail("UPSTREAM_UNAVAILABLE", 503);
        if (kind === "malformed success") return ok({ unverified: true });
        throw new Error("Synthetic transport interrupted");
      };
      const api = f.create();
      await expect(
        api.issue({ stationId: f.state.queue.stationId, idempotencyKey: key }),
      ).rejects.toMatchObject({ code: "OUTCOME_UNKNOWN" });
      expect(f.values.get(LIVE_REQUEST_KEY)).not.toContain(token);
      const restored = f.create();
      const before = f.transport.mock.calls.length;
      expect((await restored.read()).writePending).toBeTruthy();
      expect(
        f.transport.mock.calls.slice(before).every(([, init]) => !init?.method),
      ).toBe(true);
      f.handlers.issue = async () => ok({ ticket: f.state.ticket, token });
      expect((await restored.retryPending()).id).toBe(f.state.ticket.id);
      expect(
        f.transport.mock.calls
          .filter(([url]) => url === "/api/tickets")
          .map(([, init]) => new Headers(init?.headers).get("Idempotency-Key")),
      ).toEqual([key, key]);
      expect(restored.pendingWriteMessage()).toBeNull();
    },
  );
  it("recognizes the same issue intent after journal schema parsing changes property order", async () => {
    const f = fixture();
    f.handlers.issue = async () => fail("UPSTREAM_UNAVAILABLE", 503);
    await expect(
      f
        .create()
        .issue({ stationId: f.state.queue.stationId, idempotencyKey: key }),
    ).rejects.toMatchObject({ code: "OUTCOME_UNKNOWN" });
    f.handlers.issue = async () => ok({ ticket: f.state.ticket, token });
    expect(
      (
        await f
          .create()
          .issue({ stationId: f.state.queue.stationId, idempotencyKey: key })
      ).id,
    ).toBe(f.state.ticket.id);
  });
  it("never replays a pending private cancellation against another ticket link", async () => {
    const f = fixture();
    f.state.privateTicket = f.state.ticket;
    const api = f.create({ privateToken: token });
    await api.read();
    f.handlers.cancel = async () => {
      throw new Error("lost cancellation response");
    };
    await expect(
      api.cancel({ ticketId: f.state.ticket.id, expectedVersion: 7 }),
    ).rejects.toMatchObject({ code: "OUTCOME_UNKNOWN" });
    f.state.privateTicket = {
      ...f.state.ticket,
      id: "00000000-0000-4000-8000-000000000999",
    };
    const restored = f.create({ privateToken: `pt1.v1.${"B".repeat(43)}` });
    const before = f.transport.mock.calls.filter(
      ([, init]) => init?.method === "POST",
    ).length;
    await expect(restored.retryPending()).rejects.toMatchObject({
      code: "OUTCOME_UNKNOWN",
    });
    expect(
      f.transport.mock.calls.filter(([, init]) => init?.method === "POST"),
    ).toHaveLength(before);
  });
  it("does not allow another logical write while outcome recovery is pending", async () => {
    const f = fixture();
    f.handlers.issue = async () => fail("UPSTREAM_UNAVAILABLE", 503);
    const api = f.create();
    await expect(
      api.issue({ stationId: f.state.queue.stationId, idempotencyKey: key }),
    ).rejects.toMatchObject({ code: "OUTCOME_UNKNOWN" });
    const count = f.transport.mock.calls.length;
    await expect(
      api.issue({
        stationId: f.state.queue.stationId,
        idempotencyKey: "another-logical-request",
      }),
    ).rejects.toMatchObject({ code: "OUTCOME_UNKNOWN" });
    expect(f.transport).toHaveBeenCalledTimes(count);
  });
  it("uses Cookie cancellation after refresh and checks the reviewed ticket identity/version", async () => {
    const f = fixture();
    f.state.active = f.state.ticket;
    const api = f.create();
    await api.read();
    const result = await api.cancel({
      ticketId: f.state.ticket.id,
      expectedVersion: 7,
    });
    expect(result.status).toBe("cancelled");
    const call = f.transport.mock.calls.find(
      ([url]) => url === "/api/tickets/me/cancel",
    )!;
    expect(JSON.parse(String(call[1]?.body))).toEqual({ expectedVersion: 7 });
    expect(call[1]?.credentials).toBe("same-origin");
    expect(new Headers(call[1]?.headers).get("Idempotency-Key")).toMatch(
      /^student-cancel-/,
    );
    expect((await api.read()).ticket).toEqual(result);
    expect((await api.read()).activeTicket).toBeNull();
  });
  it("rejects stale Cookie cancellation before any mutation", async () => {
    const f = fixture();
    f.state.active = { ...f.state.ticket, version: 8 };
    await expect(
      f.create().cancel({ ticketId: f.state.ticket.id, expectedVersion: 7 }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    expect(
      f.transport.mock.calls.some(([, init]) => init?.method === "POST"),
    ).toBe(false);
  });
  it("replays an interrupted Cookie cancellation after the active ticket is gone", async () => {
    const f = fixture();
    f.state.active = f.state.ticket;
    const success = f.handlers.cancel;
    f.handlers.cancel = async () => {
      await success();
      throw new Error("Lost response");
    };
    const api = f.create();
    await expect(
      api.cancel({ ticketId: f.state.ticket.id, expectedVersion: 7 }),
    ).rejects.toMatchObject({ code: "OUTCOME_UNKNOWN" });
    f.handlers.cancel = async () => ok(f.state.privateTicket);
    const restored = f.create();
    const result = await restored.retryPending();
    expect(result.status).toBe("cancelled");
    const calls = f.transport.mock.calls.filter(
      ([url]) => url === "/api/tickets/me/cancel",
    );
    expect(new Headers(calls[0][1]?.headers).get("Idempotency-Key")).toBe(
      new Headers(calls[1][1]?.headers).get("Idempotency-Key"),
    );
  });
  it("keeps a successful response even when journal cleanup and subsequent reads fail", async () => {
    const f = fixture();
    const api = f.create({
      journal: {
        ...f.journal,
        removeItem() {
          throw new Error("storage denied");
        },
      },
    });
    const ticket = await api.issue({
      stationId: f.state.queue.stationId,
      idempotencyKey: key,
    });
    f.handlers.queue = async () => fail("UPSTREAM_UNAVAILABLE", 503);
    await expect(api.read()).rejects.toMatchObject({
      code: "UPSTREAM_UNAVAILABLE",
    });
    expect(ticket).toEqual(f.state.ticket);
    expect(api.pendingWriteMessage()).toBeTruthy();
  });
  it("fails closed on broken recovery storage before sending a ticket write", async () => {
    const f = fixture();
    const api = f.create({
      journal: {
        ...f.journal,
        setItem() {
          throw new Error("storage denied");
        },
      },
    });
    await expect(
      api.issue({ stationId: f.state.queue.stationId, idempotencyKey: key }),
    ).rejects.toMatchObject({ code: "NETWORK" });
    expect(f.transport.mock.calls.map(([url]) => url)).toEqual([
      "/api/browser-session",
    ]);
    f.values.set(LIVE_REQUEST_KEY, '{"invalid":"record"}');
    await expect(
      f
        .create()
        .issue({ stationId: f.state.queue.stationId, idempotencyKey: key }),
    ).rejects.toMatchObject({ code: "OUTCOME_UNKNOWN" });
  });
  it("uses a private link for terminal reads and cancellation without exposing its token to the ViewModel", async () => {
    const f = fixture();
    f.state.privateTicket = { ...f.state.ticket, status: "expired" };
    const api = f.create({ privateToken: token });
    const snapshot = await api.read();
    expect(snapshot.ticket?.status).toBe("expired");
    expect(snapshot.activeTicket).toBeNull();
    expect(JSON.stringify(snapshot)).not.toContain(token);
    f.state.privateTicket = f.state.ticket;
    await api.read();
    await api.cancel({ ticketId: f.state.ticket.id, expectedVersion: 7 });
    expect(
      f.transport.mock.calls.some(
        ([url]) => url === `/api/tickets/${token}/cancel`,
      ),
    ).toBe(true);
  });
  it("does not substitute another ticket for an invalid private link", async () => {
    const f = fixture();
    f.state.active = f.state.ticket;
    await expect(
      f.create({ privateToken: "bad" }).read(),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(f.transport).not.toHaveBeenCalled();
  });
  it("never falls back to shared fixtures on Live read failure and propagates abort", async () => {
    const f = fixture();
    f.handlers.queue = async () => fail("UPSTREAM_UNAVAILABLE", 503);
    await expect(f.create().read()).rejects.toMatchObject({
      code: "UPSTREAM_UNAVAILABLE",
    });
    const controller = new AbortController();
    controller.abort();
    const api = f.create({
      fetch: async (_input, init) => {
        expect(init?.signal?.aborted).toBe(true);
        throw new DOMException("Aborted", "AbortError");
      },
    });
    await expect(api.read({ signal: controller.signal })).rejects.toMatchObject(
      { name: "AbortError" },
    );
  });
  it("times out an in-flight write as unknown and cleans up the transport timer", async () => {
    vi.useFakeTimers();
    const f = fixture();
    const api = f.create({
      timeoutMs: 1000,
      fetch: async (input, init) =>
        String(input) === "/api/browser-session"
          ? ok({ ready: true })
          : new Promise((_resolve, reject) =>
              init?.signal?.addEventListener(
                "abort",
                () => reject(new DOMException("Aborted", "AbortError")),
                { once: true },
              ),
            ),
    });
    const assertion = expect(
      api.issue({ stationId: f.state.queue.stationId, idempotencyKey: key }),
    ).rejects.toMatchObject({ code: "OUTCOME_UNKNOWN" });
    await vi.advanceTimersByTimeAsync(1001);
    await assertion;
    expect(vi.getTimerCount()).toBe(0);
    expect(api.pendingWriteMessage()).toBeTruthy();
  });
});

describe("Live Agent ticket outcome recovery", () => {
  const approvalId = "11111111-1111-4111-8111-111111111111";
  const input = (stationId: string, operatingDate: string) => ({
    stationId,
    operatingDate,
    approvalId,
    approvalExpiresAt: "2026-12-09T07:00:00.000Z",
    idempotencyKey: "student-agent-logical-request-001",
  });
  it("persists only non-secret intent before Agent write and saves the returned ticket and token", async () => {
    const f = fixture();
    const api = f.create({ now: () => Date.parse("2026-12-09T06:10:00.000Z") });
    const request = input(
      f.state.queue.stationId,
      f.state.ticket.operatingDate,
    );
    f.handlers.agentIssue = async () => {
      const raw = f.values.get(LIVE_REQUEST_KEY)!;
      expect(raw).toContain(request.idempotencyKey);
      expect(raw).not.toContain(approvalId);
      expect(raw).not.toContain(token);
      f.state.active = f.state.ticket;
      return ok({ ticket: f.state.ticket, token }, 201);
    };
    const result = await api.issueAgent(request);
    expect(result.id).toBe(f.state.ticket.id);
    expect(f.transport.mock.calls.map(([url]) => url)).toEqual([
      "/api/agent/issue-ticket",
    ]);
    expect(JSON.parse(String(f.transport.mock.calls[0][1]?.body))).toEqual({
      stationId: request.stationId,
      approvalId,
    });
    expect(
      new Headers(f.transport.mock.calls[0][1]?.headers).get("Idempotency-Key"),
    ).toBe(request.idempotencyKey);
    expect(f.values.has(LIVE_REQUEST_KEY)).toBe(false);
    expect(api.privateTicketLink(result.id)).toContain(token);
  });
  it("keeps an unknown write blocked, replays the identical in-memory request, and never calls ordinary issuance", async () => {
    const f = fixture();
    const api = f.create({ now: () => Date.parse("2026-12-09T06:10:00.000Z") });
    const request = input(
      f.state.queue.stationId,
      f.state.ticket.operatingDate,
    );
    f.handlers.agentIssue = async () => fail("UPSTREAM_UNAVAILABLE", 503);
    await expect(api.issueAgent(request)).rejects.toMatchObject({
      code: "OUTCOME_UNKNOWN",
    });
    expect(api.pendingWriteMessage()).toContain("unknown outcome");
    await expect(
      api.issue({ stationId: request.stationId, idempotencyKey: key }),
    ).rejects.toMatchObject({ code: "OUTCOME_UNKNOWN" });
    f.handlers.agentIssue = async () => {
      f.state.active = f.state.ticket;
      return ok({ ticket: f.state.ticket, token }, 200);
    };
    expect((await api.retryPending()).id).toBe(f.state.ticket.id);
    expect(f.transport.mock.calls.map(([url]) => url)).toEqual([
      "/api/agent/issue-ticket",
      "/api/tickets/me",
      "/api/agent/issue-ticket",
    ]);
    const agentCalls = f.transport.mock.calls.filter(
      ([url]) => url === "/api/agent/issue-ticket",
    );
    expect(
      agentCalls.map(([, init]) =>
        new Headers(init?.headers).get("Idempotency-Key"),
      ),
    ).toEqual([request.idempotencyKey, request.idempotencyKey]);
  });
  it("after reload recovers by read only and never persists or replays approval credentials", async () => {
    const f = fixture();
    const options = { now: () => Date.parse("2026-12-09T06:10:00.000Z") };
    f.handlers.agentIssue = async () => {
      f.state.active = f.state.ticket;
      return fail("UPSTREAM_UNAVAILABLE", 503);
    };
    await expect(
      f
        .create(options)
        .issueAgent(
          input(f.state.queue.stationId, f.state.ticket.operatingDate),
        ),
    ).rejects.toMatchObject({ code: "OUTCOME_UNKNOWN" });
    const restored = f.create(options);
    expect((await restored.retryPending()).id).toBe(f.state.ticket.id);
    expect(f.transport.mock.calls.map(([url]) => url)).toEqual([
      "/api/agent/issue-ticket",
      "/api/tickets/me",
    ]);
    expect(restored.pendingWriteMessage()).toBeNull();
  });
  it("after reload with no ticket remains blocked and sends no new write", async () => {
    const f = fixture();
    const options = { now: () => Date.parse("2026-12-09T06:10:00.000Z") };
    f.handlers.agentIssue = async () => fail("UPSTREAM_UNAVAILABLE", 503);
    await expect(
      f
        .create(options)
        .issueAgent(
          input(f.state.queue.stationId, f.state.ticket.operatingDate),
        ),
    ).rejects.toMatchObject({ code: "OUTCOME_UNKNOWN" });
    const restored = f.create(options);
    await expect(restored.retryPending()).rejects.toMatchObject({
      code: "OUTCOME_UNKNOWN",
    });
    expect(restored.pendingWriteMessage()).toBeTruthy();
    expect(f.transport.mock.calls.map(([url]) => url)).toEqual([
      "/api/agent/issue-ticket",
      "/api/tickets/me",
    ]);
  });
  it("does not send an Agent write after approval expiry", async () => {
    const f = fixture();
    const api = f.create({ now: () => Date.parse("2026-12-09T07:00:00.000Z") });
    await expect(
      api.issueAgent(
        input(f.state.queue.stationId, f.state.ticket.operatingDate),
      ),
    ).rejects.toMatchObject({ code: "APPROVAL_EXPIRED" });
    expect(f.transport).not.toHaveBeenCalled();
    expect(f.values.size).toBe(0);
  });
  it("surfaces consumed approval without claiming success or sending another ticket request", async () => {
    const f = fixture();
    const api = f.create({ now: () => Date.parse("2026-12-09T06:10:00.000Z") });
    f.handlers.agentIssue = async () =>
      Response.json(
        {
          error: {
            code: "APPROVAL_EXPIRED",
            message: "not displayed",
            requestId: "synthetic",
            details: { reason: "APPROVAL_USED" },
          },
        },
        { status: 409 },
      );
    await expect(
      api.issueAgent(
        input(f.state.queue.stationId, f.state.ticket.operatingDate),
      ),
    ).rejects.toMatchObject({ code: "APPROVAL_USED" });
    expect(f.state.active).toBeNull();
    expect(api.pendingWriteMessage()).toBeNull();
    expect(f.transport.mock.calls.map(([url]) => url)).toEqual([
      "/api/agent/issue-ticket",
    ]);
  });
  it("honors Retry-After and leaves the same Agent request pending", async () => {
    const f = fixture();
    const now = Date.parse("2026-12-09T06:10:00.000Z");
    const api = f.create({ now: () => now });
    f.handlers.agentIssue = async () =>
      fail("RATE_LIMITED", 429, { "Retry-After": "12" });
    await expect(
      api.issueAgent(
        input(f.state.queue.stationId, f.state.ticket.operatingDate),
      ),
    ).rejects.toMatchObject({ code: "RATE_LIMITED", retryAt: now + 12000 });
    await expect(api.retryPending()).rejects.toMatchObject({
      code: "RATE_LIMITED",
    });
    expect(f.transport.mock.calls.map(([url]) => url)).toEqual([
      "/api/agent/issue-ticket",
    ]);
  });
});
