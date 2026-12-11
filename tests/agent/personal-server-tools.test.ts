import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_STATION_SETTINGS } from "../../src/lib/business-rules";

const db = vi.hoisted(() => ({
  callRpc: vi.fn(),
  readQueueSummary: vi.fn(),
  readStationHours: vi.fn(),
}));
vi.mock("../../src/modules/queue/db", () => db);
const { chargePersonalConsultation, createServerPersonalReadTools } =
  await import("../../src/modules/personal-agent/server-tools");

const stationId = "00000000-0000-4000-8000-000000000001";
const now = "2026-12-09T07:00:00.000Z";
beforeEach(() => {
  vi.clearAllMocks();
  db.callRpc.mockResolvedValue({ code: "OK" });
  db.readQueueSummary.mockResolvedValue({
    stationId,
    stationName: "Synthetic Station",
    operatingDate: "2026-12-09",
    operatingStatus: "open",
    pauseReason: null,
    currentlyCalled: "A001",
    waitingCount: 2,
    announcement: null,
    updatedAt: now,
    version: 1,
  });
  db.readStationHours.mockResolvedValue({
    stationId,
    timezone: "Asia/Kuala_Lumpur",
    operatingHours: DEFAULT_STATION_SETTINGS.operatingHours,
  });
});

describe("Personal Agent server tools", () => {
  it("passes the browser digest to the existing distributed rate RPC", async () => {
    const digest = "ab".repeat(32);
    await expect(
      chargePersonalConsultation({ stationId, browserDigestHex: digest }),
    ).resolves.toEqual({ code: "OK" });
    expect(db.callRpc).toHaveBeenCalledWith("charge_agent_request", {
      p_station_id: stationId,
      p_browser_digest: `\\x${digest}`,
    });
    await expect(
      chargePersonalConsultation({ stationId, browserDigestHex: "forged" }),
    ).rejects.toThrow();
    expect(db.callRpc).toHaveBeenCalledTimes(1);
  });

  it("reads only the requested station and labels the fallback estimate", async () => {
    const tools = createServerPersonalReadTools({
      stationId,
      now: () => new Date(now),
    });
    const queue = await tools.getQueueStatus(stationId);
    expect(queue.fetchedAt).toBe(now);
    expect(await tools.getStationHours(stationId)).toEqual(
      DEFAULT_STATION_SETTINGS.operatingHours,
    );
    expect(await tools.estimateWait(stationId, 2)).toMatchObject({
      minutes: 6,
      basis: "fallback",
      sampleSize: 0,
      remainingCalledMinutes: 2,
      asOf: now,
    });
    await expect(tools.getQueueStatus(crypto.randomUUID())).rejects.toThrow(
      "Station mismatch",
    );
    expect(db.readQueueSummary).toHaveBeenCalledTimes(1);
  });
});
