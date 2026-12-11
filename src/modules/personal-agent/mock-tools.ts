import { DEFAULT_STATION_SETTINGS } from "../../lib/business-rules";
import type { QueueSummary } from "../../lib/contracts/queue";
import type { PersonalReadTools, WaitEstimate } from "./agent";

/** Synthetic, in-process reads for development and evaluation only. */
export function createMockPersonalReadTools(options: {
  queue: QueueSummary;
  asOf: string;
  fetchedAt?: string;
}): PersonalReadTools {
  const serviceMinutes = 2;
  const checkStation = (stationId: string) => {
    if (stationId !== options.queue.stationId)
      throw new Error("Unknown synthetic station");
  };
  return {
    async getQueueStatus(stationId) {
      checkStation(stationId);
      return {
        summary: options.queue,
        fetchedAt: options.fetchedAt ?? options.asOf,
      };
    },
    async getStationHours(stationId) {
      checkStation(stationId);
      return DEFAULT_STATION_SETTINGS.operatingHours;
    },
    async estimateWait(stationId, peopleAhead): Promise<WaitEstimate> {
      checkStation(stationId);
      return {
        minutes:
          peopleAhead * serviceMinutes +
          (options.queue.currentlyCalled ? serviceMinutes : 0),
        basis: "fallback",
        sampleSize: 0,
        remainingCalledMinutes: options.queue.currentlyCalled
          ? serviceMinutes
          : 0,
        dataProvenance: "synthetic mock; assumed 2-minute service duration",
        uncertainty: "High; actual service times and queue changes can differ",
        caveat: "Excludes travel and the customer's own service time",
        asOf: options.asOf,
      };
    },
  };
}
