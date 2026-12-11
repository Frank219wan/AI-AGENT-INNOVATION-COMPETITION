import { NextRequest } from "next/server";
import {
  personalConsultationSchema,
  personalConsultRequestSchema,
} from "@/lib/contracts/agents";
import { configuredServerLlm } from "@/lib/llm/server-config";
import { consultPersonalAgent } from "@/modules/personal-agent/agent";
import {
  chargePersonalConsultation,
  createServerPersonalReadTools,
} from "@/modules/personal-agent/server-tools";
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

/** Bound, rate-charged planning only. Ticket writes use a separate approval route. */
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
    ? await readSmallJson(request)
    : { ok: false as const };
  const parsed = body.ok
    ? personalConsultRequestSchema.safeParse(body.value)
    : null;
  if (!parsed?.success) {
    return errorResponse("VALIDATION_ERROR", 400, "Invalid Agent request");
  }

  try {
    const charged = await chargePersonalConsultation({
      stationId: parsed.data.stationId,
      browserDigestHex: digest.toString("hex"),
    });
    if (charged.code === "RATE_LIMITED") {
      return errorResponse("RATE_LIMITED", 429, "Too many Agent requests", {
        retryAfter: charged.retryAfter,
      });
    }
    if (charged.code === "NOT_FOUND") {
      return errorResponse("NOT_FOUND", 404, "Station not found");
    }
    if (charged.code !== "OK") {
      return errorResponse("VALIDATION_ERROR", 400, "Invalid Agent request");
    }
    const llm = configuredServerLlm();
    const now = new Date();
    const result = await consultPersonalAgent({
      ...parsed.data,
      now,
      readTools: createServerPersonalReadTools({
        stationId: parsed.data.stationId,
        now: () => now,
      }),
      provider: llm?.provider,
      model: llm?.model,
    });
    return dataResponse(personalConsultationSchema.parse(result));
  } catch {
    return errorResponse(
      "UPSTREAM_UNAVAILABLE",
      503,
      "Personal Agent consultation is unavailable",
    );
  }
}
