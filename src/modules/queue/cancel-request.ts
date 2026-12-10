import { cancelTicketRequestSchema } from "../../lib/contracts/queue";
import { sameOriginWrite } from "./browser-session";
import {
  isJsonContentType,
  readIdempotencyKey,
  readSmallJson,
} from "./request-guards";

export interface ValidatedCancelRequest {
  idempotencyKey: string;
  expectedVersion: number;
}

type CancelRequestResult =
  | { ok: true; value: ValidatedCancelRequest }
  | {
      ok: false;
      error: {
        code: "FORBIDDEN" | "VALIDATION_ERROR";
        status: 400 | 403;
        message: string;
      };
    };

const invalid: CancelRequestResult = {
  ok: false,
  error: {
    code: "VALIDATION_ERROR",
    status: 400,
    message: "Invalid cancellation request",
  },
};

/** Shared CSRF, retry-key and body validation for both cancellation routes. */
export async function validateCancelRequest(
  request: Request,
): Promise<CancelRequestResult> {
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
  const idempotencyKey = readIdempotencyKey(request);
  if (!idempotencyKey || !isJsonContentType(request)) return invalid;
  const body = await readSmallJson(request);
  if (!body.ok) return invalid;
  const parsed = cancelTicketRequestSchema.safeParse(body.value);
  if (!parsed.success) return invalid;
  return {
    ok: true,
    value: { idempotencyKey, expectedVersion: parsed.data.expectedVersion },
  };
}
