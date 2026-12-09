import { errorResponse } from "@/modules/queue/http";

// M1/M2 security review of digest-only replay is required before routing live issuance.
// The isolated SQL function and token primitives are tested locally, but this endpoint
// deliberately performs no write or paid operation until that review is recorded.
export async function POST() {
  return errorResponse(
    "UPSTREAM_UNAVAILABLE",
    503,
    "Ticket issuance is awaiting security review",
  );
}
