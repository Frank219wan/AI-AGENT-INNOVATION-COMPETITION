import { NextRequest } from "next/server";
import { confirmedAgentIssueRequestSchema } from "@/lib/contracts/approvals";
import { errorCodeSchema } from "@/lib/contracts/common";
import { executeIssueTicketTool } from "@/modules/queue/agent-write-executor";
import {
  BROWSER_COOKIE_NAME,
  sameOriginWrite,
} from "@/modules/queue/browser-session";
import { dataResponse, errorResponse } from "@/modules/queue/http";
import {
  isJsonContentType,
  readIdempotencyKey,
  readSmallJson,
} from "@/modules/queue/request-guards";
import { browserCredentialDigest } from "@/modules/queue/token";

export const dynamic = "force-dynamic";

/** Human-approved Agent issuance. No LLM-controlled approval or credential. */
export async function POST(request: NextRequest) {
  if (!sameOriginWrite(request)) {
    return errorResponse("FORBIDDEN", 403, "Same-origin request required");
  }
  const credential = request.cookies.get(BROWSER_COOKIE_NAME)?.value;
  const digest = credential ? browserCredentialDigest(credential) : null;
  if (!digest) {
    return errorResponse("UNAUTHENTICATED", 401, "Browser session required");
  }
  const idempotencyKey = readIdempotencyKey(request);
  const body = isJsonContentType(request)
    ? await readSmallJson(request)
    : { ok: false as const };
  const parsed = body.ok
    ? confirmedAgentIssueRequestSchema.safeParse(body.value)
    : null;
  if (!idempotencyKey || !parsed?.success) {
    return errorResponse(
      "VALIDATION_ERROR",
      400,
      "Invalid Agent ticket request",
    );
  }
  try {
    const result = await executeIssueTicketTool(
      { stationId: parsed.data.stationId },
      {
        browserDigestHex: digest.toString("hex"),
        approvalId: parsed.data.approvalId,
        idempotencyKey,
      },
    );
    if (!result.ok) {
      const code = errorCodeSchema.safeParse(result.code);
      return errorResponse(
        code.success ? code.data : "INTERNAL_ERROR",
        result.status,
        result.message,
        {
          retryAfter: result.retryAfter,
          details: result.reason ? { reason: result.reason } : undefined,
        },
      );
    }
    // The private token is delivered only in this no-store browser response.
    return dataResponse(
      { ticket: result.toolOutput.ticket, token: result.privateToken },
      result.replay ? 200 : 201,
    );
  } catch {
    return errorResponse(
      "UPSTREAM_UNAVAILABLE",
      503,
      "Agent ticket issuance is unavailable",
    );
  }
}
