import { issueTicketRequestSchema } from "../../lib/contracts/queue";
import { sameOriginWrite } from "./browser-session";
import { browserCredentialDigest, issueRequestFingerprint } from "./token";

export interface ValidatedIssueRequest {
  stationId: string;
  browserDigestHex: string;
  idempotencyKey: string;
  requestFingerprintHex: string;
}

type IssueRequestError = {
  code: "FORBIDDEN" | "UNAUTHENTICATED" | "VALIDATION_ERROR";
  status: 400 | 401 | 403;
  message: string;
};

type IssueRequestResult =
  | { ok: true; value: ValidatedIssueRequest }
  | { ok: false; error: IssueRequestError };

/** Prepare a browser issue command without issuing a ticket or exposing secrets. */
export async function validateIssueRequest(
  request: Request,
  browserCredential: string | undefined,
): Promise<IssueRequestResult> {
  if (!sameOriginWrite(request)) {
    return {
      ok: false,
      error: {
        code: "FORBIDDEN",
        status: 403,
        message: "Same-origin request required",
      },
    };
  }
  const browserDigest = browserCredential
    ? browserCredentialDigest(browserCredential)
    : null;
  if (!browserDigest) {
    return {
      ok: false,
      error: {
        code: "UNAUTHENTICATED",
        status: 401,
        message: "Browser session required",
      },
    };
  }
  const idempotencyKey = request.headers.get("idempotency-key");
  if (
    !idempotencyKey ||
    idempotencyKey.length < 16 ||
    idempotencyKey.length > 128 ||
    request.headers
      .get("content-type")
      ?.split(";", 1)[0]
      .trim()
      .toLowerCase() !== "application/json"
  ) {
    return {
      ok: false,
      error: {
        code: "VALIDATION_ERROR",
        status: 400,
        message: "Invalid ticket request",
      },
    };
  }
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return {
      ok: false,
      error: {
        code: "VALIDATION_ERROR",
        status: 400,
        message: "Invalid ticket request",
      },
    };
  }
  const parsed = issueTicketRequestSchema.safeParse(body);
  if (!parsed.success) {
    return {
      ok: false,
      error: {
        code: "VALIDATION_ERROR",
        status: 400,
        message: "Invalid ticket request",
      },
    };
  }
  return {
    ok: true,
    value: {
      stationId: parsed.data.stationId,
      browserDigestHex: browserDigest.toString("hex"),
      idempotencyKey,
      requestFingerprintHex: issueRequestFingerprint(
        parsed.data.stationId,
      ).toString("hex"),
    },
  };
}
