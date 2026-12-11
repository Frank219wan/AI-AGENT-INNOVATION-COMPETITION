import { NextResponse } from "next/server";
import { dataResponse } from "@/modules/queue/http";
import {
  staffCaller,
  staffFailureResponse,
  staffUnavailable,
} from "@/modules/queue/staff-http";
import { readStaffQueue } from "@/modules/queue/staff-service";

export const dynamic = "force-dynamic";

// Staff queue projection: current called ticket, FIFO waiting list, recent results.
export async function GET(request: Request) {
  try {
    const caller = await staffCaller(request);
    if (caller instanceof NextResponse) return caller;
    const result = await readStaffQueue(caller.authUserId);
    return result.ok
      ? dataResponse(result.queue)
      : staffFailureResponse(result);
  } catch {
    return staffUnavailable();
  }
}
