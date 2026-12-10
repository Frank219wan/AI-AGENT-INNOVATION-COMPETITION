import type { QueueReadApi } from "../../../lib/mocks/client";
import type { TicketView } from "../../../lib/contracts/queue";
import type { StudentTicket } from "../types";

// Synthetic seed adapter reuses approved shared reads and ticket versions.
export function toStudentTicket(ticket: TicketView): StudentTicket {
  return { ...ticket };
}
export async function loadSharedSeed(api: QueueReadApi) {
  const [queue, ticket] = await Promise.all([
    api.getQueue(),
    api.getMyTicket(),
  ]);
  return { queue, ticket: toStudentTicket(ticket) };
}
