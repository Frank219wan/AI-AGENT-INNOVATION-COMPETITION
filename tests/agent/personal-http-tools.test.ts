import { describe, expect, it, vi } from "vitest";
import { DEFAULT_STATION_SETTINGS } from "../../src/lib/business-rules";
import { mockQueueSummary } from "../../src/lib/mocks/fixtures";
import { consultPersonalAgent } from "../../src/modules/personal-agent/agent";
import { createHttpPersonalReadTools } from "../../src/modules/personal-agent/http-read-tools";

const now = new Date("2026-12-09T07:00:00.000Z");
const stationId = mockQueueSummary.stationId;

describe("Personal Agent public HTTP read adapter", () => {
  it("uses the merged queue/hours envelopes and labels the wait assumption", async () => {
    const fetcher = vi.fn(
      async (url: Parameters<typeof fetch>[0], init?: RequestInit) => {
        expect(init?.cache).toBe("no-store");
        return new Response(
          JSON.stringify({
            data: String(url).endsWith("/queue")
              ? { ...mockQueueSummary, updatedAt: "2026-12-09T06:00:00.000Z" }
              : {
                  stationId,
                  timezone: "Asia/Kuala_Lumpur",
                  operatingHours: DEFAULT_STATION_SETTINGS.operatingHours,
                },
          }),
          { status: 200 },
        );
      },
    );
    const result = await consultPersonalAgent({
      stationId,
      now,
      wantsTicket: true,
      availability: [
        { from: now.toISOString(), until: "2026-12-09T08:00:00.000Z" },
      ],
      readTools: createHttpPersonalReadTools({ fetcher, now: () => now }),
    });
    expect(result.queueAsOf).toBe(now.toISOString());
    expect(result.issueProposal?.parameters).toEqual({ stationId });
    expect(result.estimate).toMatchObject({ basis: "fallback", sampleSize: 0 });
    expect(result.estimate.dataProvenance).toContain("public queue HTTP read");
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("fails closed on a public read error", async () => {
    const fetcher = vi.fn(async () => new Response("{}", { status: 503 }));
    const tools = createHttpPersonalReadTools({ fetcher, now: () => now });
    await expect(tools.getQueueStatus(stationId)).rejects.toThrow(
      "unavailable",
    );
  });
});
