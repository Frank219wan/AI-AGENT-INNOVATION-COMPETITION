import { dataResponse, errorResponse } from "@/modules/queue/http";
import { readTicketRecordByDigest } from "@/modules/queue/db";
import {
  looksLikeTicketToken,
  signingKeyForVersion,
  ticketTokenDigest,
  verifyTicketToken,
} from "@/modules/queue/token";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ token: string }> },
) {
  const { token } = await params;
  if (!looksLikeTicketToken(token)) {
    return errorResponse("NOT_FOUND", 404, "Ticket not found");
  }
  try {
    const record = await readTicketRecordByDigest(
      ticketTokenDigest(token).toString("hex"),
    );
    if (
      !record ||
      !verifyTicketToken(
        token,
        record.stationId,
        record.ticket.id,
        Buffer.from(record.tokenDigest, "hex"),
        record.keyVersion,
        signingKeyForVersion(record.keyVersion),
      )
    ) {
      return errorResponse("NOT_FOUND", 404, "Ticket not found");
    }
    return dataResponse(record.ticket);
  } catch {
    return errorResponse(
      "UPSTREAM_UNAVAILABLE",
      503,
      "Ticket lookup is unavailable",
    );
  }
}
