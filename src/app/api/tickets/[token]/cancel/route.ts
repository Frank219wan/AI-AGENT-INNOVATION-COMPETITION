import { validateCancelRequest } from "@/modules/queue/cancel-request";
import { dataResponse, errorResponse } from "@/modules/queue/http";
import { cancelStudentTicket } from "@/modules/queue/student-service";

export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ token: string }> },
) {
  const validated = await validateCancelRequest(request);
  if (!validated.ok) {
    return errorResponse(
      validated.error.code,
      validated.error.status,
      validated.error.message,
    );
  }
  const { token } = await params;
  try {
    const result = await cancelStudentTicket({ token, ...validated.value });
    return result.ok
      ? dataResponse(result.ticket)
      : errorResponse(result.code, result.status, result.message, {
          details: result.reason ? { reason: result.reason } : undefined,
        });
  } catch {
    return errorResponse(
      "UPSTREAM_UNAVAILABLE",
      503,
      "Ticket cancellation is unavailable",
    );
  }
}
