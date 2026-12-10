import "server-only";
import type { NextResponse } from "next/server";
import { errorResponse } from "./http";
import { isJsonContentType, readSmallJson } from "./request-guards";
import { authenticateStaffRequest } from "./staff-auth";
import type { StaffFailure } from "./staff-service";

export function staffFailureResponse(failure: StaffFailure): NextResponse {
  return errorResponse(failure.code, failure.status, failure.message, {
    details: failure.details,
  });
}

export function staffUnavailable(): NextResponse {
  return errorResponse(
    "UPSTREAM_UNAVAILABLE",
    503,
    "Staff queue is unavailable",
  );
}

/** Authenticates the staff caller; returns a ready error response on failure. */
export async function staffCaller(
  request: Request,
): Promise<{ authUserId: string } | NextResponse> {
  const auth = await authenticateStaffRequest(request);
  return auth.ok
    ? { authUserId: auth.authUserId }
    : errorResponse(auth.code, auth.status, auth.message);
}

/** JSON body for staff writes, at most 1 KiB. */
export async function readStaffJson(
  request: Request,
): Promise<{ ok: true; value: unknown } | { ok: false }> {
  if (!isJsonContentType(request)) return { ok: false };
  return readSmallJson(request);
}
