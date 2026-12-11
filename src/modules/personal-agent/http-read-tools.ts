import { z } from "zod";
import { COMPETITION_RULES } from "../../lib/business-rules";
import {
  queueSummarySchema,
  operatingHoursSchema,
  type QueueSummary,
} from "../../lib/contracts/queue";
import type { PersonalReadTools, WaitEstimate } from "./agent";

const queueEnvelope = z.object({ data: queueSummarySchema });
const hoursEnvelope = z.object({
  data: z.object({
    stationId: z.string().uuid(),
    timezone: z.literal(COMPETITION_RULES.station.timezone),
    operatingHours: operatingHoursSchema,
  }),
});

/** Opt-in public HTTP reads. Issuance and approval are deliberately absent. */
export function createHttpPersonalReadTools(
  options: {
    fetcher?: typeof fetch;
    baseUrl?: string;
    now?: () => Date;
  } = {},
): PersonalReadTools {
  const fetcher = options.fetcher ?? fetch;
  const now = options.now ?? (() => new Date());
  let latest: { summary: QueueSummary; fetchedAt: string } | null = null;
  const address = (path: string) =>
    options.baseUrl ? new URL(path, options.baseUrl).toString() : path;

  async function read(path: string): Promise<unknown> {
    const response = await fetcher(address(path), { cache: "no-store" });
    if (!response.ok) throw new Error("Public station read unavailable");
    return response.json();
  }

  return {
    async getQueueStatus(stationId) {
      const { data } = queueEnvelope.parse(
        await read("/api/stations/current/queue"),
      );
      if (data.stationId !== stationId) throw new Error("Station mismatch");
      latest = { summary: data, fetchedAt: now().toISOString() };
      return latest;
    },
    async getStationHours(stationId) {
      const { data } = hoursEnvelope.parse(
        await read("/api/stations/current/hours"),
      );
      if (data.stationId !== stationId) throw new Error("Station mismatch");
      return data.operatingHours;
    },
    async estimateWait(stationId, peopleAhead): Promise<WaitEstimate> {
      if (!latest || latest.summary.stationId !== stationId) {
        throw new Error("Read the queue before estimating wait");
      }
      const assumedMinutes =
        COMPETITION_RULES.agent.waitEstimate.fallbackServiceMinutes;
      const remainingCalledMinutes = latest.summary.currentlyCalled
        ? assumedMinutes
        : 0;
      return {
        minutes: peopleAhead * assumedMinutes + remainingCalledMinutes,
        basis: "fallback",
        sampleSize: 0,
        remainingCalledMinutes,
        dataProvenance:
          "public queue HTTP read; assumed 2-minute service duration",
        uncertainty:
          "High; no completed-duration sample is available to this adapter",
        caveat: "Excludes travel and the customer's own service time",
        asOf: latest.fetchedAt,
      };
    },
  };
}
