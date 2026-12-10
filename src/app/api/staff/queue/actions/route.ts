import { NextResponse } from "next/server";
import { staffActionSchema } from "@/lib/contracts/queue";
import { dataResponse, errorResponse } from "@/modules/queue/http";
import { readIdempotencyKey } from "@/modules/queue/request-guards";
import {
  readStaffJson,
  staffCaller,
  staffFailureResponse,
  staffUnavailable,
} from "@/modules/queue/staff-http";
import { runStaffAction } from "@/modules/queue/staff-service";

export const dynamic = "force-dynamic";

// call_next / recall / skip / complete. One transaction per command with an
// audit event; the same Idempotency-Key from the same staff user replays.
export async function POST(request: Request) {
  try {
    const caller = await staffCaller(request);
    if (caller instanceof NextResponse) return caller;
    const idempotencyKey = readIdempotencyKey(request);
    const body = await readStaffJson(request);
    const parsed = body.ok ? staffActionSchema.safeParse(body.value) : null;
    if (!idempotencyKey || !parsed?.success) {
      return errorResponse("VALIDATION_ERROR", 400, "Invalid staff action");
    }
    const result = await runStaffAction({
      authUserId: caller.authUserId,
      action: parsed.data,
      idempotencyKey,
    });
    return result.ok
      ? dataResponse(result.result)
      : staffFailureResponse(result);
  } catch {
    // Retrying with the same Idempotency-Key replays a committed command.
    return staffUnavailable();
  }
}
