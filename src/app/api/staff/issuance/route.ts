import { NextResponse } from "next/server";
import { issuanceControlRequestSchema } from "@/lib/contracts/queue";
import { dataResponse, errorResponse } from "@/modules/queue/http";
import {
  readStaffJson,
  staffCaller,
  staffFailureResponse,
  staffUnavailable,
} from "@/modules/queue/staff-http";
import { setIssuance } from "@/modules/queue/staff-service";

export const dynamic = "force-dynamic";

// Pause or resume remote issuance. Pause blocks new tickets only; staff can
// still call, recall, skip and complete existing tickets.
export async function POST(request: Request) {
  try {
    const caller = await staffCaller(request);
    if (caller instanceof NextResponse) return caller;
    const body = await readStaffJson(request);
    const parsed = body.ok
      ? issuanceControlRequestSchema.safeParse(body.value)
      : null;
    if (!parsed?.success) {
      return errorResponse("VALIDATION_ERROR", 400, "Invalid issuance request");
    }
    const result = await setIssuance({
      authUserId: caller.authUserId,
      ...parsed.data,
    });
    return result.ok
      ? dataResponse(result.status)
      : staffFailureResponse(result);
  } catch {
    return staffUnavailable();
  }
}
