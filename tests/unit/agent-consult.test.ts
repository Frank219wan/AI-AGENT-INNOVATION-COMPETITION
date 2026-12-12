import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { personalConsultResponseSchema } from "../../src/lib/contracts/agents";
import {
  browserCredentialDigest,
  newBrowserCredential,
} from "../../src/modules/queue/token";

// POST /api/agent/consult: the Agent bucket is charged before any read or LLM
// call, and nothing private reaches the model. Database calls are mocked; the
// SQL bucket itself is covered by tests/integration/sql/assertions.sql.
const db = vi.hoisted(() => ({
  chargeAgentRequest: vi.fn(),
  readQueueSummary: vi.fn(),
  readStationHours: vi.fn(),
  recoverActiveTicket: vi.fn(),
}));
vi.mock("@/modules/queue/db", () => db);
vi.mock("../../src/modules/queue/db", () => db);

const { POST } = await import("../../src/app/api/agent/consult/route");

const stationId = "00000000-0000-4000-8000-000000000001";
const credential = newBrowserCredential();
const digestHex = browserCredentialDigest(credential)!.toString("hex");
const LLM_ENV = ["LLM_PROVIDER", "LLM_MODEL", "LLM_API_KEY", "LLM_BASE_URL"];

function hoursFor(open: string, close: string) {
  const day = [{ open, close }];
  return {
    stationId,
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
  };
}

function queue(overrides: Record<string, unknown> = {}) {
  return {
    stationId,
    stationName: "Demo Parcel Station",
    operatingDate: "2030-12-24",
    operatingStatus: "open",
    pauseReason: null,
    currentlyCalled: "A003",
    waitingCount: 2,
    announcement: null,
    updatedAt: "2030-12-24T06:59:00.000Z",
    version: 7,
    ...overrides,
  };
}

function consult(
  body: unknown,
  opts: { origin?: string; cookie?: boolean; raw?: string } = {},
) {
  const headers: Record<string, string> = {
    origin: opts.origin ?? "https://example.test",
    host: "example.test",
    "content-type": "application/json",
  };
  if (opts.cookie !== false) headers.cookie = `pf_browser=${credential}`;
  return POST(
    new NextRequest("https://example.test/api/agent/consult", {
      method: "POST",
      headers,
      body: opts.raw ?? JSON.stringify(body),
    }),
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  // Tuesday 24 Dec 2030, 15:00 in Kuala Lumpur (UTC+8).
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2030-12-24T07:00:00.000Z"));
  for (const name of LLM_ENV) delete process.env[name];
  db.chargeAgentRequest.mockResolvedValue({ code: "OK" });
  db.readQueueSummary.mockResolvedValue(queue());
  db.readStationHours.mockResolvedValue(hoursFor("14:00", "17:00"));
  db.recoverActiveTicket.mockResolvedValue(null);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  for (const name of LLM_ENV) delete process.env[name];
});

describe("POST /api/agent/consult guards", () => {
  it("rejects cross-origin and cookieless requests before charging", async () => {
    const body = { stationId, message: "How long is the queue?" };
    expect((await consult(body, { origin: "https://evil.test" })).status).toBe(
      403,
    );
    expect((await consult(body, { cookie: false })).status).toBe(401);
    expect(db.chargeAgentRequest).not.toHaveBeenCalled();
  });

  it("rejects invalid bodies without consuming the Agent bucket", async () => {
    for (const body of [
      {},
      { stationId, message: "" },
      { stationId, message: "x".repeat(501) },
      { stationId: "not-a-uuid", message: "hi" },
      { stationId, message: "hi", approvalId: stationId },
      { stationId, message: "hi", token: "secret-ticket-token" },
    ]) {
      expect((await consult(body)).status).toBe(400);
    }
    expect((await consult(null, { raw: "{not json" })).status).toBe(400);
    expect(db.chargeAgentRequest).not.toHaveBeenCalled();
  });

  it("accepts a 500-character Chinese question (over the 1 KiB write limit)", async () => {
    const response = await consult({ stationId, message: "排".repeat(500) });
    expect(response.status).toBe(200);
  });

  it("returns 429 with Retry-After and makes no read or LLM call when limited", async () => {
    process.env.LLM_PROVIDER = "openai-compatible";
    process.env.LLM_MODEL = "test-model";
    process.env.LLM_API_KEY = "test-key";
    process.env.LLM_BASE_URL = "https://llm.example.test/v1";
    const fetcher = vi.fn();
    vi.stubGlobal("fetch", fetcher);
    db.chargeAgentRequest.mockResolvedValue({
      code: "RATE_LIMITED",
      retryAfter: 17,
    });
    const response = await consult({ stationId, message: "Queue?" });
    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("17");
    expect((await response.json()).error.code).toBe("RATE_LIMITED");
    expect(db.chargeAgentRequest).toHaveBeenCalledWith(stationId, digestHex);
    expect(db.readQueueSummary).not.toHaveBeenCalled();
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("fails closed with 503 when the rate-limit store is unavailable", async () => {
    db.chargeAgentRequest.mockRejectedValue(new Error("db down"));
    const response = await consult({ stationId, message: "Queue?" });
    expect(response.status).toBe(503);
    expect(db.readQueueSummary).not.toHaveBeenCalled();
  });

  it("maps an unknown station to 404", async () => {
    db.chargeAgentRequest.mockResolvedValue({ code: "NOT_FOUND" });
    expect((await consult({ stationId, message: "Queue?" })).status).toBe(404);
  });
});

describe("POST /api/agent/consult planning", () => {
  it("keeps a queue read fresh when the async read advances the clock", async () => {
    db.readQueueSummary.mockImplementation(async () => {
      vi.setSystemTime(new Date("2030-12-24T07:00:00.050Z"));
      return queue();
    });
    const { data } = await (
      await consult({ stationId, message: "I want a ticket" })
    ).json();
    expect(data.proposal?.requiresHumanConfirmation).toBe(true);
    expect(data.warnings.join(" ")).not.toMatch(/Queue information is stale/);
    expect(data.queueAsOf).toBe("2030-12-24T07:00:00.050Z");
  });

  it("works without any LLM configured and proposes a ticket only when asked", async () => {
    const asked = await consult({ stationId, message: "I want a ticket" });
    expect(asked.status).toBe(200);
    expect(asked.headers.get("cache-control")).toBe("no-store");
    const { data } = await asked.json();
    personalConsultResponseSchema.parse(data);
    expect(data.aiStatus).toBe("not_configured");
    expect(data.proposal).toMatchObject({
      action: "issue_ticket",
      stationId,
      stationName: "Demo Parcel Station",
      queueVersion: 7,
      operatingDate: "2030-12-24",
      requiresHumanConfirmation: true,
    });
    // 120 s approval window, never past closing.
    expect(Date.parse(data.proposal.expiresAt) - Date.now()).toBe(120_000);

    const plain = await (
      await consult({ stationId, message: "How busy is it?" })
    ).json();
    expect(plain.data.proposal).toBeNull();

    const chinese = await (
      await consult({ stationId, message: "我想取号" })
    ).json();
    expect(chinese.data.proposal).not.toBeNull();
  });

  it("does not propose a second ticket for a browser with an active ticket", async () => {
    db.recoverActiveTicket.mockResolvedValue({ id: "x" });
    const { data } = await (
      await consult({ stationId, message: "ticket please", wantsTicket: true })
    ).json();
    expect(data.hasActiveTicket).toBe(true);
    expect(data.proposal).toBeNull();
    expect(data.warnings.join(" ")).toMatch(/active ticket/);
    expect(db.recoverActiveTicket).toHaveBeenCalledWith(digestHex);
  });

  it("uses manager-set non-default hours and warns near closing", async () => {
    // 09:00–15:05 window; at 15:00 with 2 waiting + 1 called (6 min) the
    // estimated call is after closing, so no proposal.
    db.readStationHours.mockResolvedValue(hoursFor("09:00", "15:05"));
    const { data } = await (
      await consult({ stationId, message: "ticket", wantsTicket: true })
    ).json();
    expect(data.proposal).toBeNull();
    expect(data.warnings.join(" ")).toMatch(/Service before 15:05 is unlikely/);

    // The same hour is closed under a 09:00–12:00 window.
    db.readStationHours.mockResolvedValue(hoursFor("09:00", "12:00"));
    const closed = await (
      await consult({ stationId, message: "ticket", wantsTicket: true })
    ).json();
    expect(closed.data.proposal).toBeNull();
    expect(closed.data.warnings.join(" ")).toMatch(/09:00–12:00/);
  });

  it("can propose during a manager-set early opening before the default 14:00", async () => {
    vi.setSystemTime(new Date("2030-12-24T05:00:00.000Z")); // 13:00 local
    db.readStationHours.mockResolvedValue(hoursFor("09:00", "16:00"));
    const { data } = await (
      await consult({ stationId, message: "ticket", wantsTicket: true })
    ).json();
    expect(data.proposal?.requiresHumanConfirmation).toBe(true);
    expect(data.warnings.join(" ")).not.toMatch(/closed or paused/);
  });

  it("returns 503 when queue data cannot be read", async () => {
    db.readQueueSummary.mockRejectedValue(new Error("down"));
    expect((await consult({ stationId, message: "Queue?" })).status).toBe(503);
  });
});

describe("POST /api/agent/consult with a Chat Completions provider", () => {
  beforeEach(() => {
    process.env.LLM_PROVIDER = "openai-compatible";
    process.env.LLM_MODEL = "test-model";
    process.env.LLM_API_KEY = "test-key";
    process.env.LLM_BASE_URL = "https://llm.example.test/v1/";
  });

  it("charges first, then sends only public queue data and the question", async () => {
    const order: string[] = [];
    db.chargeAgentRequest.mockImplementation(async () => {
      order.push("charge");
      return { code: "OK" };
    });
    const fetcher = vi.fn(async (_url: string, init: RequestInit) => {
      order.push("llm");
      const body = JSON.parse(String(init.body));
      expect(body.tools[0].function.parameters.$schema).toBeUndefined();
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: "大约 6 分钟。" } }],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    });
    vi.stubGlobal("fetch", fetcher);
    const response = await consult({
      stationId,
      message: "现在排队要多久？",
      locale: "zh",
      wantsTicket: false,
    });
    expect(response.status).toBe(200);
    const { data } = await response.json();
    expect(data.aiStatus).toBe("completed");
    expect(data.reply).toMatch(/^大约 6 分钟。/);
    expect(data.reply).toContain("目前没有准备取号请求");
    expect(order).toEqual(["charge", "llm"]);
    const [url, init] = fetcher.mock.calls[0];
    expect(url).toBe("https://llm.example.test/v1/chat/completions");
    const sent = String(init.body);
    expect(sent).toContain("现在排队要多久");
    expect(sent).toContain("Simplified Chinese");
    expect(sent).toContain("Asia/Kuala_Lumpur");
    expect(sent).toContain("queueFetchedAt");
    expect(sent).not.toContain(credential);
    expect(sent).not.toContain(digestHex);
  });

  it("still answers deterministically when the provider fails", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("bad gateway", { status: 502 })),
    );
    const { data } = await (
      await consult({ stationId, message: "I want a ticket" })
    ).json();
    expect(data.aiStatus).toBe("unavailable");
    expect(data.proposal).not.toBeNull();
  });

  it("treats an incomplete LLM configuration as unavailable, not an error", async () => {
    delete process.env.LLM_BASE_URL;
    const fetcher = vi.fn();
    vi.stubGlobal("fetch", fetcher);
    const response = await consult({ stationId, message: "Queue?" });
    expect(response.status).toBe(200);
    expect((await response.json()).data.aiStatus).toBe("unavailable");
    expect(fetcher).not.toHaveBeenCalled();
  });
});

describe("consult warnings in Chinese", () => {
  it("translates dynamic hour warnings for the student UI", async () => {
    const { translateMessage } = await import("../../src/lib/i18n/translate");
    expect(
      translateMessage(
        "zh",
        "Station is closed or paused; tickets are available only 09:00–12:00 Kuala Lumpur time.",
      ),
    ).toContain("09:00–12:00");
    expect(
      translateMessage(
        "zh",
        "Service before 15:05 is unlikely; unfinished tickets expire at closing and do not carry over.",
      ),
    ).toMatch(/^15:05 前/);
  });
});
