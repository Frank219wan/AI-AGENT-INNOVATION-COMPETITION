import { NextRequest } from "next/server";
import { personalConsultRequestSchema } from "@/lib/contracts/agents";
import { LOCALE_COOKIE, parseLocale } from "@/lib/i18n/translate";
import { runPersonalConsult } from "@/modules/personal-agent/consult-service";
import {
  BROWSER_COOKIE_NAME,
  sameOriginWrite,
} from "@/modules/queue/browser-session";
import { dataResponse, errorResponse } from "@/modules/queue/http";
import {
  isJsonContentType,
  readSmallJson,
} from "@/modules/queue/request-guards";
import { browserCredentialDigest } from "@/modules/queue/token";

export const dynamic = "force-dynamic";
// The shared runtime stops the model after 30 s; leave room for DB reads.
export const maxDuration = 45;

// A 500-character question in Chinese is about 1.5 KB of UTF-8.
const MAX_CONSULT_BODY_BYTES = 4096;

/**
 * Personal Agent consultation (read-only). Same-origin, cookie-bound, and
 * charged against the 10/minute/browser Agent limit before any LLM call.
 * Returns advice and, at most, an unconfirmed issue proposal.
 */
export async function POST(request: NextRequest) {
  if (!sameOriginWrite(request)) {
    return errorResponse("FORBIDDEN", 403, "Same-origin request required");
  }
  const credential = request.cookies.get(BROWSER_COOKIE_NAME)?.value;
  const digest = credential ? browserCredentialDigest(credential) : null;
  if (!digest) {
    return errorResponse("UNAUTHENTICATED", 401, "Browser session required");
  }
  const body = isJsonContentType(request)
    ? await readSmallJson(request, MAX_CONSULT_BODY_BYTES)
    : { ok: false as const };
  const parsed = body.ok
    ? personalConsultRequestSchema.safeParse(body.value)
    : null;
  if (!parsed?.success) {
    return errorResponse("VALIDATION_ERROR", 400, "Invalid Agent request");
  }
  const result = await runPersonalConsult({
    request: parsed.data,
    browserDigestHex: digest.toString("hex"),
    locale:
      parsed.data.locale ??
      parseLocale(request.cookies.get(LOCALE_COOKIE)?.value),
  });
  return result.ok
    ? dataResponse(result.data)
    : errorResponse(result.code, result.status, result.message, {
        retryAfter: result.retryAfter,
      });
}
