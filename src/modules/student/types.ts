import type { QueueSummary, TicketView } from "@/lib/contracts/queue";
import type { TicketStatus } from "@/lib/contracts/common";
import type { StudentSync } from "./services/realtime";

// Temporary M3 presentation boundary until reviewed v1.1 contracts reach main.
// These are UI/demo types, never a replacement shared or HTTP contract.
export type StudentTicketStatus = TicketStatus | "expired";
export interface StudentTicket extends Omit<TicketView, "status"> {
  status: StudentTicketStatus;
  version: number;
}
export interface StudentSnapshot {
  queue: QueueSummary;
  ticket: StudentTicket | null;
  activeTicket: StudentTicket | null;
  hours: { timezone: "Asia/Kuala_Lumpur"; opens: "14:00"; closes: "17:00" };
  estimate: {
    minutes: number;
    sampleSize: number;
    basis: string;
    caveat: string;
  };
  asOf: string;
  persistenceAvailable: boolean;
}
export interface StudentApi {
  // Live adapters must abort their transport when this signal is aborted.
  read(options?: { signal?: AbortSignal }): Promise<StudentSnapshot>;
  issue(input: {
    stationId: string;
    idempotencyKey: string;
  }): Promise<StudentTicket>;
  cancel(input: {
    ticketId: string;
    expectedVersion: number;
  }): Promise<StudentTicket>;
}
export interface Clock {
  now(): Date;
}
// Student-local UI ports, not proposed shared Agent/HTTP contracts.
export interface TicketProposal {
  readonly id: string;
  readonly stationId: string;
  readonly stationName: string;
  readonly queueVersion: number;
  readonly operatingDate: string;
  readonly expiresAt: string;
  readonly action: "issue_ticket";
}
export interface AgentReply {
  text: string;
  proposal?: TicketProposal;
}
export interface StudentAgentClient {
  consult(message: string): Promise<AgentReply>;
  confirm(proposalId: string): Promise<StudentTicket>;
  decline(proposalId: string): void;
}
export interface StudentDemoPort {
  scenario: string;
  scenarios: readonly string[];
  setConnected(connected: boolean): void;
  sendHint(): void;
  reset(): void;
}
export interface StudentRuntime {
  api: StudentApi;
  agent: StudentAgentClient;
  clock: Clock;
  sync: StudentSync;
  start(): () => void;
  demo?: StudentDemoPort;
}
export interface SyntheticStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}
export type StudentErrorCode =
  | "NETWORK"
  | "CONFLICT"
  | "STATION_CLOSED"
  | "ISSUANCE_PAUSED"
  | "APPROVAL_EXPIRED"
  | "APPROVAL_USED"
  | "PROPOSAL_CHANGED"
  | "AGENT_UNAVAILABLE"
  | "INVALID_REQUEST"
  | "OUTCOME_UNKNOWN";
export class StudentError extends Error {
  constructor(
    public readonly code: StudentErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "StudentError";
  }
}
export function isActive(
  ticket: StudentTicket | null,
): ticket is StudentTicket {
  return ticket?.status === "waiting" || ticket?.status === "called";
}
