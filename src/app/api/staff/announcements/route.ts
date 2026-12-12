import { NextResponse } from "next/server";
import { publishAnnouncementRequestSchema } from "@/lib/contracts/approvals";
import {
  publishAnnouncement,
  readCurrentAnnouncement,
} from "@/modules/queue/approval-service";
import { dataResponse, errorResponse } from "@/modules/queue/http";
import {
  readStaffJson,
  staffCaller,
  staffUnavailable,
} from "@/modules/queue/staff-http";

export const dynamic = "force-dynamic";

// The live announcement for the caller's station (null when none), and whether
// students can see it today.
export async function GET(request: Request) {
  try {
    const caller = await staffCaller(request);
    if (caller instanceof NextResponse) return caller;
    const result = await readCurrentAnnouncement(caller.authUserId);
    return result.ok
      ? dataResponse(result.result)
      : errorResponse(result.code, result.status, result.message);
  } catch {
    return staffUnavailable();
  }
}

// Publishes exactly the approved text and consumes the approval atomically.
// Retrying with the same approval returns the original announcement.
export async function POST(request: Request) {
  try {
    const caller = await staffCaller(request);
    if (caller instanceof NextResponse) return caller;
    const body = await readStaffJson(request);
    const parsed = body.ok
      ? publishAnnouncementRequestSchema.safeParse(body.value)
      : null;
    if (!parsed?.success) {
      return errorResponse("VALIDATION_ERROR", 400, "Invalid announcement");
    }
    const result = await publishAnnouncement({
      authUserId: caller.authUserId,
      ...parsed.data,
      viaAgent: false,
    });
    return result.ok
      ? dataResponse(result.result, result.replay ? 200 : 201)
      : errorResponse(result.code, result.status, result.message, {
          details: result.details,
        });
  } catch {
    return staffUnavailable();
  }
}
