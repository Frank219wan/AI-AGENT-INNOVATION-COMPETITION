import { NextResponse } from "next/server";
import { withdrawAnnouncementRequestSchema } from "@/lib/contracts/approvals";
import { withdrawAnnouncement } from "@/modules/queue/approval-service";
import { dataResponse, errorResponse } from "@/modules/queue/http";
import {
  readStaffJson,
  staffCaller,
  staffUnavailable,
} from "@/modules/queue/staff-http";

export const dynamic = "force-dynamic";

// Takes the live announcement down without publishing a replacement. Staff
// confirm this in the console; a retry of the same ID succeeds unchanged.
export async function POST(request: Request) {
  try {
    const caller = await staffCaller(request);
    if (caller instanceof NextResponse) return caller;
    const body = await readStaffJson(request);
    const parsed = body.ok
      ? withdrawAnnouncementRequestSchema.safeParse(body.value)
      : null;
    if (!parsed?.success) {
      return errorResponse("VALIDATION_ERROR", 400, "Invalid withdrawal");
    }
    const result = await withdrawAnnouncement({
      authUserId: caller.authUserId,
      announcementId: parsed.data.announcementId,
    });
    return result.ok
      ? dataResponse(result.result)
      : errorResponse(result.code, result.status, result.message);
  } catch {
    return staffUnavailable();
  }
}
