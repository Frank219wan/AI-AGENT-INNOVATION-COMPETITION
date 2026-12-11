import { dataResponse, errorResponse } from "@/modules/queue/http";
import { readStationHours } from "@/modules/queue/db";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const data = await readStationHours();
    return data
      ? dataResponse(data)
      : errorResponse("NOT_FOUND", 404, "Station not found");
  } catch {
    return errorResponse(
      "UPSTREAM_UNAVAILABLE",
      503,
      "Station hours are unavailable",
    );
  }
}
