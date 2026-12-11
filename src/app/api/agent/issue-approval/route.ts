import { NextRequest } from "next/server";
import { issueApprovalRequestSchema } from "@/lib/contracts/approvals";
import { createIssueApproval } from "@/modules/queue/approval-service";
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

// The student presses "Confirm" on the Agent's proposal. The browser (not the
// model) calls this same-origin route with its HttpOnly cookie, then sends the
// returned approvalId with the Agent request; the executor passes it to the
// database outside the LLM tool arguments. Valid for 120 s, single use.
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
    ? issueApprovalRequestSchema.safeParse(body.value)
    : null;
  if (!parsed?.success) {
    return errorResponse("VALIDATION_ERROR", 400, "Invalid approval request");
  }
  try {
    const result = await createIssueApproval({
      stationId: parsed.data.stationId,
      browserDigestHex: digest.toString("hex"),
    });
    return result.ok
      ? dataResponse(result.approval, 201)
      : errorResponse(result.code, result.status, result.message);
  } catch {
    return errorResponse(
      "UPSTREAM_UNAVAILABLE",
      503,
      "Approval is unavailable",
    );
  }
}
