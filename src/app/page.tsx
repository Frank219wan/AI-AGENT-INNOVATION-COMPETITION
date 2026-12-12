import { z } from "zod";
import { operatingHoursSchema } from "@/lib/contracts/queue";
import { readQueueSummary, readStationHours } from "@/modules/queue/db";
import { HomeView, type StationStatus } from "./home-view";

// Live station status is read on every request.
export const dynamic = "force-dynamic";

const hoursSchema = z.object({ operatingHours: operatingHoursSchema });

async function loadStationStatus(): Promise<StationStatus | null> {
  try {
    const [queue, hours] = await Promise.all([
      readQueueSummary(),
      readStationHours(),
    ]);
    if (!queue) return null;
    const parsed = hoursSchema.safeParse(hours);
    return {
      stationName: queue.stationName,
      operatingStatus: queue.operatingStatus,
      waitingCount: queue.waitingCount,
      currentlyCalled: queue.currentlyCalled,
      window: parsed.success
        ? (parsed.data.operatingHours.monday[0] ?? null)
        : null,
    };
  } catch {
    // No database (local preview, CI) or Supabase is down: hide live data.
    return null;
  }
}

export default async function Home() {
  return <HomeView status={await loadStationStatus()} />;
}
