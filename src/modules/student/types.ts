import type { QueueSummary, TicketView } from "@/lib/contracts/queue";
import type { TicketStatus, ApiError } from "@/lib/contracts/common";
import type { StudentSync } from "./services/realtime";

// Presentation aliases now consume the approved main contracts directly.
export type StudentTicketStatus = TicketStatus;
export type StudentTicket = TicketView;
export interface StationHours {
  timezone: "Asia/Kuala_Lumpur";
  opens: string;
  closes: string;
}
export interface StudentSnapshot {
  queue: QueueSummary;
  ticket: StudentTicket | null;
  activeTicket: StudentTicket | null;
  // Business Rules v1.2: one daily window set by a station manager ("HH:MM").
  hours: StationHours;
  estimate: {
    minutes: number;
    sampleSize: number;
    basis: string;
    caveat: string;
  };
  asOf: string;
  persistenceAvailable: boolean;
  writePending?: string | null;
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
  pendingWriteMessage?(): string | null;
  retryPending?(): Promise<StudentTicket>;
  privateTicketLink?(ticketId: string): string | null;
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
  readonly createdAt: string;
  readonly expiresAt: string;
  readonly requiresHumanConfirmation: true;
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
  agentAvailable?: boolean;
  agentIssueAvailable?: boolean;
}
export interface SyntheticStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}
export type StudentErrorCode =
  | ApiError["error"]["code"]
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
    public readonly retryAt?: number,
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
