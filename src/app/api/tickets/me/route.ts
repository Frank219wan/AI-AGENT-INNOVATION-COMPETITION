import { NextRequest } from "next/server";
import { BROWSER_COOKIE_NAME } from "@/modules/queue/browser-session";
import { recoverActiveTicket } from "@/modules/queue/db";
import { errorResponse, dataResponse } from "@/modules/queue/http";
import { browserCredentialDigest } from "@/modules/queue/token";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const credential = request.cookies.get(BROWSER_COOKIE_NAME)?.value;
  const digest = credential ? browserCredentialDigest(credential) : null;
  if (!digest) {
    return errorResponse("UNAUTHENTICATED", 401, "Browser session required");
  }
  try {
    const ticket = await recoverActiveTicket(digest.toString("hex"));
    return ticket
      ? dataResponse(ticket)
      : errorResponse("NOT_FOUND", 404, "Active ticket not found");
  } catch {
    return errorResponse(
      "UPSTREAM_UNAVAILABLE",
      503,
      "Ticket recovery is unavailable",
    );
  }
}
