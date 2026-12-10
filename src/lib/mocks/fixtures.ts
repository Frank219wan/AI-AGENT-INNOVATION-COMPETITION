import type { QueueSummary, TicketView } from "../contracts/queue";

// Synthetic contract fixtures only. No production route imports this module.
export const mockQueueSummary: QueueSummary = {
  stationId: "00000000-0000-4000-8000-000000000001",
  stationName: "Demo Parcel Station",
  operatingDate: "2026-12-09",
  operatingStatus: "open",
  pauseReason: null,
  currentlyCalled: "A018",
  waitingCount: 5,
  announcement: null,
  updatedAt: "2026-12-09T07:00:00.000Z",
  version: 1,
};
export const mockTicket: TicketView = {
  id: "00000000-0000-4000-8000-000000000023",
  displayNumber: "A023",
  status: "waiting",
  version: 0,
  peopleAhead: 4,
  calledAt: null,
  updatedAt: "2026-12-09T07:00:00.000Z",
  operatingDate: "2026-12-09",
};
