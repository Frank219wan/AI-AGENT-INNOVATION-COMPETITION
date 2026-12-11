import { NextRequest, NextResponse } from "next/server";
import {
  BROWSER_COOKIE_MAX_AGE,
  BROWSER_COOKIE_NAME,
  getOrCreateBrowserCredential,
  sameOriginWrite,
} from "@/modules/queue/browser-session";
import { errorResponse } from "@/modules/queue/http";

export const dynamic = "force-dynamic";

export function POST(request: NextRequest): NextResponse {
  if (!sameOriginWrite(request)) {
    return errorResponse("FORBIDDEN", 403, "Same-origin request required");
  }
  const session = getOrCreateBrowserCredential(
    request.cookies.get(BROWSER_COOKIE_NAME)?.value,
  );
  const response = NextResponse.json(
    { data: { ready: true } },
    {
      headers: {
        "Cache-Control": "no-store",
        "Referrer-Policy": "no-referrer",
      },
    },
  );
  if (session.created) {
    response.cookies.set(BROWSER_COOKIE_NAME, session.credential, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "strict",
      path: "/",
      maxAge: BROWSER_COOKIE_MAX_AGE,
    });
  }
  return response;
}
