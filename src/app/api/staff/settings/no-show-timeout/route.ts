import { NextResponse } from "next/server";
import { noShowTimeoutRequestSchema } from "@/lib/contracts/queue";
import { dataResponse, errorResponse } from "@/modules/queue/http";
import {
  readStaffJson,
  staffCaller,
  staffFailureResponse,
  staffUnavailable,
} from "@/modules/queue/staff-http";
import { setNoShowTimeout } from "@/modules/queue/staff-service";

export const dynamic = "force-dynamic";

// Manager-only: set the no-show grace period, 60-600 s (Business Rules v1.3).
// The current value is in GET /api/staff/queue as noShowTimeoutSeconds.
export async function PUT(request: Request) {
  try {
    const caller = await staffCaller(request);
    if (caller instanceof NextResponse) return caller;
    const body = await readStaffJson(request);
    const parsed = body.ok
      ? noShowTimeoutRequestSchema.safeParse(body.value)
      : null;
    if (!parsed?.success) {
      return errorResponse(
        "VALIDATION_ERROR",
        400,
        "No-show wait must be a whole number from 60 to 600 seconds",
      );
    }
    const result = await setNoShowTimeout({
      authUserId: caller.authUserId,
      ...parsed.data,
    });
    return result.ok
      ? dataResponse(result.setting)
      : staffFailureResponse(result);
  } catch {
    return staffUnavailable();
  }
}
