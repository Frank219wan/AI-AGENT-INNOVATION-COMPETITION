import "server-only";
import { z } from "zod";
import { COMPETITION_RULES } from "../../lib/business-rules";
import {
  operatingHoursSchema,
  type QueueSummary,
} from "../../lib/contracts/queue";
import { callRpc, readQueueSummary, readStationHours } from "../queue/db";
import type { PersonalReadTools, WaitEstimate } from "./agent";

const hoursResultSchema = z.object({
  stationId: z.string().uuid(),
  timezone: z.literal(COMPETITION_RULES.station.timezone),
  operatingHours: operatingHoursSchema,
});
const chargeResultSchema = z.discriminatedUnion("code", [
  z.object({ code: z.literal("OK") }),
  z.object({ code: z.literal("NOT_FOUND") }),
  z.object({ code: z.literal("VALIDATION_ERROR") }),
  z.object({
    code: z.literal("RATE_LIMITED"),
    retryAfter: z.number().int().positive(),
  }),
]);

/** Charges the shared PostgreSQL bucket before any reads or LLM work. */
export async function chargePersonalConsultation(input: {
  stationId: string;
  browserDigestHex: string;
}) {
  const digest = z
    .string()
    .regex(/^[0-9a-f]{64}$/)
    .parse(input.browserDigestHex);
  return chargeResultSchema.parse(
    await callRpc("charge_agent_request", {
      p_station_id: input.stationId,
      p_browser_digest: `\\x${digest}`,
    }),
  );
}

/** Authoritative server reads scoped to the station in the browser request. */
export function createServerPersonalReadTools(input: {
  stationId: string;
  now?: () => Date;
}): PersonalReadTools {
  const now = input.now ?? (() => new Date());
  let latest: { summary: QueueSummary; fetchedAt: string } | null = null;
  function assertStation(stationId: string) {
    if (stationId !== input.stationId) throw new Error("Station mismatch");
  }
  return {
    async getQueueStatus(stationId) {
      assertStation(stationId);
      const summary = await readQueueSummary();
      if (!summary || summary.stationId !== stationId) {
        throw new Error("Station queue unavailable");
      }
      latest = { summary, fetchedAt: now().toISOString() };
      return latest;
    },
    async getStationHours(stationId) {
      assertStation(stationId);
      const hours = hoursResultSchema.parse(await readStationHours());
      if (hours.stationId !== stationId) throw new Error("Station mismatch");
      return hours.operatingHours;
    },
    async estimateWait(stationId, peopleAhead): Promise<WaitEstimate> {
      assertStation(stationId);
      if (!latest) throw new Error("Read queue before estimating wait");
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
          "authoritative queue read; assumed 2-minute service duration",
        uncertainty: "High; no measured service-duration sample is available",
        caveat: "Excludes travel and the customer's own service time",
        asOf: latest.fetchedAt,
      };
    },
  };
}
