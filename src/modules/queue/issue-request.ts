import { issueTicketRequestSchema } from "../../lib/contracts/queue";
import { sameOriginWrite } from "./browser-session";
import {
  isJsonContentType,
  readIdempotencyKey,
  readSmallJson,
} from "./request-guards";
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
  const idempotencyKey = readIdempotencyKey(request);
  if (!idempotencyKey || !isJsonContentType(request)) {
    return {
      ok: false,
      error: {
        code: "VALIDATION_ERROR",
        status: 400,
        message: "Invalid ticket request",
      },
    };
  }
  const body = await readSmallJson(request);
  if (!body.ok) {
    return {
      ok: false,
      error: {
        code: "VALIDATION_ERROR",
        status: 400,
        message: "Invalid ticket request",
      },
    };
  }
  const parsed = issueTicketRequestSchema.safeParse(body.value);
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
