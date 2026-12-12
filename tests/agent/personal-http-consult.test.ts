import { describe, expect, it, vi } from "vitest";
import { createHttpPersonalConsultClient } from "../../src/modules/personal-agent/http-consult";

const stationId = "00000000-0000-4000-8000-000000000001";
const now = "2026-12-09T07:00:00.000Z";
const request = {
  stationId,
  message: "How long is the queue?",
  locale: "en" as const,
};
const consultation = {
  reply: "The queue has two waiting tickets.",
  warnings: [],
  estimatedCallAt: null,
  estimate: {
    minutes: 4,
    basis: "fallback",
    sampleSize: 0,
    remainingCalledMinutes: 0,
    dataProvenance: "synthetic public queue",
    uncertainty: "High",
    caveat: "Excludes travel and service",
    asOf: now,
  },
  suggestedWindow: null,
  proposal: null,
  hasActiveTicket: false,
  aiStatus: "not_configured",
  queueAsOf: now,
};

describe("Personal Agent browser consultation adapter", () => {
  it("creates a browser session and sends the live consultation request", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ data: { ready: true } }))
      .mockResolvedValueOnce(Response.json({ data: consultation }));
    const client = createHttpPersonalConsultClient({ fetcher });
    await expect(client.consult(request)).resolves.toEqual(consultation);
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(fetcher.mock.calls[0][0]).toBe("/api/browser-session");
    expect(fetcher.mock.calls[1][0]).toBe("/api/agent/consult");
    const init = fetcher.mock.calls[1][1] as RequestInit;
    expect(init.credentials).toBe("same-origin");
    expect(init.cache).toBe("no-store");
    expect(JSON.parse(init.body as string)).toEqual(request);
  });

  it("rejects invalid input before making a request", async () => {
    const fetcher = vi.fn();
    const client = createHttpPersonalConsultClient({ fetcher });
    await expect(client.consult({ stationId, message: " " })).rejects.toThrow();
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("surfaces the shared rate error and retry delay", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ data: { ready: true } }))
      .mockResolvedValueOnce(
        Response.json(
          {
            error: {
              code: "RATE_LIMITED",
              message: "Too many Agent requests",
              requestId: "synthetic",
            },
          },
          { status: 429, headers: { "Retry-After": "12" } },
        ),
      );
    const client = createHttpPersonalConsultClient({ fetcher });
    await expect(client.consult(request)).rejects.toMatchObject({
      code: "RATE_LIMITED",
      status: 429,
      retryAfter: 12,
    });
  });
});
