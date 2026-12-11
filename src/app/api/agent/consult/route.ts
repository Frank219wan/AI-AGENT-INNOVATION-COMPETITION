import { NextRequest } from "next/server";
import { COMPETITION_RULES } from "@/lib/business-rules";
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

function beforeDeadline<T>(
  work: () => Promise<T>,
  deadlineAtMs: number,
): Promise<T> {
  const remaining = deadlineAtMs - Date.now();
  if (remaining <= 0)
    return Promise.reject(new Error("Agent deadline reached"));
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error("Agent deadline reached")),
      remaining,
    );
    work().then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

/** Bound, rate-charged planning only. Ticket writes use a separate approval route. */
export async function POST(request: NextRequest) {
  const deadlineAtMs =
    Date.now() + COMPETITION_RULES.agent.totalTimeoutSeconds * 1000;
  if (!sameOriginWrite(request)) {
    return errorResponse("FORBIDDEN", 403, "Same-origin request required");
  }
  const credential = request.cookies.get(BROWSER_COOKIE_NAME)?.value;
  const digest = credential ? browserCredentialDigest(credential) : null;
  if (!digest) {
    return errorResponse("UNAUTHENTICATED", 401, "Browser session required");
  }
  try {
    const body = isJsonContentType(request)
      ? await beforeDeadline(() => readSmallJson(request), deadlineAtMs)
      : { ok: false as const };
    const parsed = body.ok
      ? personalConsultRequestSchema.safeParse(body.value)
      : null;
    if (!parsed?.success) {
      return errorResponse("VALIDATION_ERROR", 400, "Invalid Agent request");
    }
    const charged = await beforeDeadline(
      () =>
        chargePersonalConsultation({
          stationId: parsed.data.stationId,
          browserDigestHex: digest.toString("hex"),
        }),
      deadlineAtMs,
    );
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
    const result = await beforeDeadline(
      () =>
        consultPersonalAgent({
          ...parsed.data,
          now,
          deadlineAtMs,
          readTools: createServerPersonalReadTools({
            stationId: parsed.data.stationId,
            now: () => now,
          }),
          provider: llm?.provider,
          model: llm?.model,
        }),
      deadlineAtMs,
    );
    return dataResponse(personalConsultationSchema.parse(result));
  } catch {
    return errorResponse(
      "UPSTREAM_UNAVAILABLE",
      503,
      "Personal Agent consultation is unavailable",
    );
  }
}
