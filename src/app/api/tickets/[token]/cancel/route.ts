import { cancelTicketRequestSchema } from "@/lib/contracts/queue";
import { sameOriginWrite } from "@/modules/queue/browser-session";
import { dataResponse, errorResponse } from "@/modules/queue/http";
import { cancelStudentTicket } from "@/modules/queue/student-service";

export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ token: string }> },
) {
  if (!sameOriginWrite(request)) {
    return errorResponse("FORBIDDEN", 403, "Same-origin request required");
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
    return errorResponse(
      "VALIDATION_ERROR",
      400,
      "Invalid cancellation request",
    );
  }
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return errorResponse(
      "VALIDATION_ERROR",
      400,
      "Invalid cancellation request",
    );
  }
  const parsed = cancelTicketRequestSchema.safeParse(body);
  if (!parsed.success) {
    return errorResponse(
      "VALIDATION_ERROR",
      400,
      "Invalid cancellation request",
    );
  }
  const { token } = await params;
  try {
    const result = await cancelStudentTicket({
      token,
      idempotencyKey,
      expectedVersion: parsed.data.expectedVersion,
    });
    return result.ok
      ? dataResponse(result.ticket)
      : errorResponse(result.code, result.status, result.message);
  } catch {
    return errorResponse(
      "UPSTREAM_UNAVAILABLE",
      503,
      "Ticket cancellation is unavailable",
    );
  }
}
