import { NextRequest } from "next/server";
import { BROWSER_COOKIE_NAME } from "@/modules/queue/browser-session";
import { dataResponse, errorResponse } from "@/modules/queue/http";
import { validateIssueRequest } from "@/modules/queue/issue-request";
import { issueStudentTicket } from "@/modules/queue/student-service";

export const dynamic = "force-dynamic";

// Security review (M1, 2026-12-10): same-origin + SameSite=Strict HttpOnly cookie,
// body bound to cookie digest and Idempotency-Key, digest-only token storage,
// atomic SQL issuance with rate limits and replay. See docs/TICKET_TOKEN_SECURITY.md.
// The private token is returned only in this no-store response body.
export async function POST(request: NextRequest) {
  const validated = await validateIssueRequest(
    request,
    request.cookies.get(BROWSER_COOKIE_NAME)?.value,
  );
  if (!validated.ok) {
    return errorResponse(
      validated.error.code,
      validated.error.status,
      validated.error.message,
    );
  }
  let result: Awaited<ReturnType<typeof issueStudentTicket>>;
  try {
    result = await issueStudentTicket(validated.value);
  } catch {
    // Retrying with the same Idempotency-Key replays any committed ticket.
    return errorResponse(
      "UPSTREAM_UNAVAILABLE",
      503,
      "Ticket issuance is unavailable",
    );
  }
  if (!result.ok) {
    return errorResponse(result.code, result.status, result.message, {
      retryAfter: result.retryAfter,
      details: result.reason ? { reason: result.reason } : undefined,
    });
  }
  return dataResponse(
    { ticket: result.ticket, token: result.token },
    result.replay ? 200 : 201,
  );
}
