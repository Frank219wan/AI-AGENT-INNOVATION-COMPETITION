import { NextResponse } from "next/server";
import { announcementApprovalRequestSchema } from "@/lib/contracts/approvals";
import { createAnnouncementApproval } from "@/modules/queue/approval-service";
import { dataResponse, errorResponse } from "@/modules/queue/http";
import {
  readStaffJson,
  staffCaller,
  staffUnavailable,
} from "@/modules/queue/staff-http";

export const dynamic = "force-dynamic";

// Staff confirms the exact announcement text (for example an Operations Agent
// draft). The approval is bound to this staff user and this text for 120 s.
export async function POST(request: Request) {
  try {
    const caller = await staffCaller(request);
    if (caller instanceof NextResponse) return caller;
    const body = await readStaffJson(request);
    const parsed = body.ok
      ? announcementApprovalRequestSchema.safeParse(body.value)
      : null;
    if (!parsed?.success) {
      return errorResponse("VALIDATION_ERROR", 400, "Invalid approval request");
    }
    const result = await createAnnouncementApproval({
      authUserId: caller.authUserId,
      ...parsed.data,
    });
    return result.ok
      ? dataResponse(result.approval, 201)
      : errorResponse(result.code, result.status, result.message);
  } catch {
    return staffUnavailable();
  }
}
