import type { QueueSummary, TicketView } from "../contracts/queue";
import { mockQueueSummary, mockTicket } from "./fixtures";

export interface QueueReadApi {
  getQueue(): Promise<QueueSummary>;
  getMyTicket(): Promise<TicketView>;
}

// Local in-process adapter. It cannot issue or mutate tickets.
export const mockQueueReadApi: QueueReadApi = {
  async getQueue() {
    return structuredClone(mockQueueSummary);
  },
  async getMyTicket() {
    return structuredClone(mockTicket);
  },
};
