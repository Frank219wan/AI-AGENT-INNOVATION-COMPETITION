import { NextResponse } from "next/server";
import { stationHoursRequestSchema } from "@/lib/contracts/queue";
import { dataResponse, errorResponse } from "@/modules/queue/http";
import {
  readStaffJson,
  staffCaller,
  staffFailureResponse,
  staffUnavailable,
} from "@/modules/queue/staff-http";
import { setStationHours } from "@/modules/queue/staff-service";

export const dynamic = "force-dynamic";

// Manager-only: set the daily opening window (Business Rules v1.2).
// Read the current hours from GET /api/stations/current/hours.
export async function PUT(request: Request) {
  try {
    const caller = await staffCaller(request);
    if (caller instanceof NextResponse) return caller;
    const body = await readStaffJson(request);
    const parsed = body.ok
      ? stationHoursRequestSchema.safeParse(body.value)
      : null;
    if (!parsed?.success) {
      return errorResponse("VALIDATION_ERROR", 400, "Invalid hours request");
    }
    const result = await setStationHours({
      authUserId: caller.authUserId,
      ...parsed.data,
    });
    return result.ok
      ? dataResponse(result.hours)
      : staffFailureResponse(result);
  } catch {
    return staffUnavailable();
  }
}
