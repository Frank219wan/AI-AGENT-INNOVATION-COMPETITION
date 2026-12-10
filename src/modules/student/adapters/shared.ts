import type { QueueReadApi } from "../../../lib/mocks/client";
import type { TicketView } from "../../../lib/contracts/queue";
import type { StudentTicket } from "../types";

// v0.1 reads can be reused without pretending its write/approval types are v1.1.
export function toStudentTicket(
  ticket: TicketView,
  version: number,
): StudentTicket {
  return { ...ticket, version };
}
export async function loadSharedSeed(api: QueueReadApi) {
  const [queue, ticket] = await Promise.all([
    api.getQueue(),
    api.getMyTicket(),
  ]);
  return { queue, ticket: toStudentTicket(ticket, queue.version) };
}
