import { NextRequest } from "next/server";
import { BROWSER_COOKIE_NAME } from "@/modules/queue/browser-session";
import { validateCancelRequest } from "@/modules/queue/cancel-request";
import { dataResponse, errorResponse } from "@/modules/queue/http";
import { cancelBrowserTicket } from "@/modules/queue/student-service";
import { browserCredentialDigest } from "@/modules/queue/token";

export const dynamic = "force-dynamic";

// Cancels the waiting ticket bound to this browser's HttpOnly cookie, for a
// browser that recovered its ticket through GET /api/tickets/me without a token.
export async function POST(request: NextRequest) {
  const validated = await validateCancelRequest(request);
  if (!validated.ok) {
    return errorResponse(
      validated.error.code,
      validated.error.status,
      validated.error.message,
    );
  }
  const credential = request.cookies.get(BROWSER_COOKIE_NAME)?.value;
  const digest = credential ? browserCredentialDigest(credential) : null;
  if (!digest) {
    return errorResponse("UNAUTHENTICATED", 401, "Browser session required");
  }
  try {
    const result = await cancelBrowserTicket({
      browserDigestHex: digest.toString("hex"),
      ...validated.value,
    });
    return result.ok
      ? dataResponse(result.ticket)
      : errorResponse(result.code, result.status, result.message, {
          details: result.reason ? { reason: result.reason } : undefined,
        });
  } catch {
    return errorResponse(
      "UPSTREAM_UNAVAILABLE",
      503,
      "Ticket cancellation is unavailable",
    );
  }
}
