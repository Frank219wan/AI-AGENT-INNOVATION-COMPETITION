import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BROWSER_COOKIE_NAME } from "../../src/modules/queue/browser-session";
import {
  browserCredentialDigest,
  newBrowserCredential,
} from "../../src/modules/queue/token";
import { createMockPersonalReadTools } from "../../src/modules/personal-agent/mock-tools";

const server = vi.hoisted(() => ({
  chargePersonalConsultation: vi.fn(),
  createServerPersonalReadTools: vi.fn(),
}));
const llm = vi.hoisted(() => ({ configuredServerLlm: vi.fn() }));
vi.mock("@/modules/personal-agent/server-tools", () => server);
vi.mock("@/lib/llm/server-config", () => llm);
const { POST } = await import("../../src/app/api/agent/consult/route");

const stationId = "00000000-0000-4000-8000-000000000001";
const now = "2026-12-09T07:00:00.000Z";
const credential = newBrowserCredential();
const validBody = {
  stationId,
  wantsTicket: true,
  availability: [{ from: now, until: "2026-12-09T08:00:00.000Z" }],
};
const queue = {
  stationId,
  stationName: "Synthetic Station",
  operatingDate: "2026-12-09",
  operatingStatus: "open" as const,
  pauseReason: null,
  currentlyCalled: null,
  waitingCount: 2,
  announcement: null,
  updatedAt: now,
  version: 1,
};

function request(
  body: unknown = validBody,
  options: { origin?: string; cookie?: boolean; contentType?: string } = {},
) {
  return new NextRequest("https://example.test/api/agent/consult", {
    method: "POST",
    headers: {
      origin: options.origin ?? "https://example.test",
      host: "example.test",
      "content-type": options.contentType ?? "application/json",
      ...(options.cookie === false
        ? {}
        : { cookie: `${BROWSER_COOKIE_NAME}=${credential}` }),
    },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(now));
  vi.clearAllMocks();
  server.chargePersonalConsultation.mockResolvedValue({ code: "OK" });
  server.createServerPersonalReadTools.mockImplementation(() =>
    createMockPersonalReadTools({ queue, asOf: now, fetchedAt: now }),
  );
  llm.configuredServerLlm.mockReturnValue(null);
});
afterEach(() => vi.useRealTimers());

describe("POST /api/agent/consult", () => {
  it("requires same origin, browser cookie, strict small body and no approval fields", async () => {
    expect(
      (await POST(request(validBody, { origin: "https://evil.test" }))).status,
    ).toBe(403);
    expect((await POST(request(validBody, { cookie: false }))).status).toBe(
      401,
    );
    expect(
      (await POST(request({ ...validBody, approvalId: crypto.randomUUID() })))
        .status,
    ).toBe(400);
    expect(
      (
        await POST(
          request({
            ...validBody,
            availability: Array(8).fill(validBody.availability[0]),
          }),
        )
      ).status,
    ).toBe(400);
    expect(
      (
        await POST(
          request({ ...validBody, availability: [{ from: now, until: now }] }),
        )
      ).status,
    ).toBe(400);
    expect(
      (await POST(request(validBody, { contentType: "text/plain" }))).status,
    ).toBe(400);
    expect(
      (await POST(request({ ...validBody, padding: "x".repeat(1200) }))).status,
    ).toBe(400);
    expect(server.chargePersonalConsultation).not.toHaveBeenCalled();
  });

  it("charges before reads and returns a private-data-free deterministic proposal", async () => {
    const response = await POST(request());
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("referrer-policy")).toBe("no-referrer");
    expect(server.chargePersonalConsultation).toHaveBeenCalledWith({
      stationId,
      browserDigestHex: browserCredentialDigest(credential)!.toString("hex"),
    });
    expect(
      server.chargePersonalConsultation.mock.invocationCallOrder[0],
    ).toBeLessThan(
      server.createServerPersonalReadTools.mock.invocationCallOrder[0],
    );
    const body = await response.json();
    expect(body.data.aiStatus).toBe("not_configured");
    expect(body.data.issueProposal).toMatchObject({
      action: "issue_ticket",
      parameters: { stationId },
      requiresHumanConfirmation: true,
    });
    expect(JSON.stringify(body)).not.toContain("token");
  });

  it("rejects an over-limit browser before reads or provider configuration", async () => {
    server.chargePersonalConsultation.mockResolvedValue({
      code: "RATE_LIMITED",
      retryAfter: 17,
    });
    const response = await POST(request());
    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("17");
    expect(server.createServerPersonalReadTools).not.toHaveBeenCalled();
    expect(llm.configuredServerLlm).not.toHaveBeenCalled();
  });

  it("keeps database failures controlled", async () => {
    server.chargePersonalConsultation.mockRejectedValue(new Error("db down"));
    const response = await POST(request());
    expect(response.status).toBe(503);
    expect((await response.json()).error.code).toBe("UPSTREAM_UNAVAILABLE");
  });

  it("ends a stalled rate check within the total Agent deadline", async () => {
    server.chargePersonalConsultation.mockReturnValue(new Promise(() => {}));
    const pending = POST(request());
    await vi.advanceTimersByTimeAsync(30_000);
    const response = await pending;
    expect(response.status).toBe(503);
    expect(server.createServerPersonalReadTools).not.toHaveBeenCalled();
    expect(llm.configuredServerLlm).not.toHaveBeenCalled();
  });
});
