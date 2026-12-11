import "server-only";
import { z } from "zod";
import { COMPETITION_RULES } from "../../lib/business-rules";
import {
  operatingHoursSchema,
  type QueueSummary,
} from "../../lib/contracts/queue";
import { readQueueSummary, readStationHours } from "../queue/db";
import type { PersonalReadTools, WaitEstimate } from "./agent";

const hoursProjection = z.object({
  stationId: z.string().uuid(),
  timezone: z.literal(COMPETITION_RULES.station.timezone),
  operatingHours: operatingHoursSchema,
});

/**
 * Read-only Personal Agent tools for the server consult route. They read the
 * same public projections as GET /api/stations/current/{queue,hours}; nothing
 * private (cookie, ticket token, active ticket) is ever returned to the model.
 */
export function createServerPersonalReadTools(
  options: { now?: () => Date } = {},
): PersonalReadTools & { latestQueue(): QueueSummary | null } {
  const now = options.now ?? (() => new Date());
  let latest: { summary: QueueSummary; fetchedAt: string } | null = null;
  return {
    latestQueue: () => latest?.summary ?? null,
    async getQueueStatus(stationId) {
      const summary = await readQueueSummary();
      if (!summary || summary.stationId !== stationId) {
        throw new Error("Station mismatch");
      }
      latest = { summary, fetchedAt: now().toISOString() };
      return latest;
    },
    async getStationHours(stationId) {
      const data = hoursProjection.parse(await readStationHours());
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
        dataProvenance: "live queue read; assumed 2-minute service duration",
        uncertainty:
          "High; no completed-duration sample is used by this estimate",
        caveat: "Excludes travel and the customer's own service time",
        asOf: latest.fetchedAt,
      };
    },
  };
}
