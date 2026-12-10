import { z } from "zod";
import {
  queueSummarySchema,
  ticketViewSchema,
} from "../../../lib/contracts/queue";
import {
  idempotencyKeySchema,
  ticketStatusSchema,
} from "../../../lib/contracts/common";
import {
  isActive,
  StudentError,
  type Clock,
  type StudentApi,
  type StudentTicket,
  type SyntheticStorage,
  type StudentSnapshot,
} from "../types";
import { isOpen, stationDate, stationMinutes } from "../utilities/time";
import type { loadSharedSeed } from "../adapters/shared";
import { withAbort } from "../utilities/async";

// M3-only persistence validation. Reuses shared fields and adds the one pending
// presentation status/version; this is not an HTTP schema or authentication.
const localTicketSchema = ticketViewSchema.extend({
  status: z.enum([...ticketStatusSchema.options, "expired"]),
  version: z.number().int().nonnegative(),
});
const stateSchema = z.object({
  queue: queueSummarySchema,
  tickets: z.array(localTicketSchema),
  nextSequence: z.number().int().positive(),
  replays: z.array(z.object({ key: z.string(), ticketId: z.string() })),
});
type MockState = z.infer<typeof stateSchema>;
export const scenarioSchema = z.enum([
  "home",
  "waiting",
  "next",
  "called",
  "completed",
  "skipped",
  "cancelled",
  "expired",
  "closed",
  "paused",
  "late",
  "network-error",
  "issue-error",
  "conflict",
  "agent-unavailable",
  "issue-read-error",
  "cancel-read-error",
  "issue-unknown",
  "issue-unknown-empty",
]);
export type DemoScenario = z.infer<typeof scenarioSchema>;
export interface MockOptions {
  clock: Clock;
  seed: Awaited<ReturnType<typeof loadSharedSeed>>;
  storage?: SyntheticStorage;
  storageKey?: string;
  scenario?: DemoScenario;
  delay?: (signal?: AbortSignal) => Promise<void>;
}
// A mock-only commit gate. It has no real credential or authorization meaning.
export interface MockIssueApproval {
  validate(snapshot: StudentSnapshot): void;
  consume(): void;
}
export interface MockApprovalIssuer {
  issueApproved(
    input: { stationId: string; idempotencyKey: string },
    approval: MockIssueApproval,
  ): Promise<StudentTicket>;
}
export class StudentMock implements StudentApi {
  private state: MockState;
  private persistenceAvailable = true;
  private readFailure: boolean;
  private issueFailure: boolean;
  private cancelConflict: boolean;
  private readonly scenario: DemoScenario;
  private readonly key: string;
  private readonly delay: (signal?: AbortSignal) => Promise<void>;

  constructor(private readonly options: MockOptions) {
    if (process.env.NODE_ENV === "production")
      throw new Error("Student synthetic mocks are disabled in production.");
    this.scenario = options.scenario ?? "home";
    this.key = options.storageKey ?? "parcelflow.student.synthetic.v1";
    this.delay = options.delay ?? (() => Promise.resolve());
    this.readFailure = this.scenario === "network-error";
    this.issueFailure = this.scenario === "issue-error";
    this.cancelConflict = this.scenario === "conflict";
    const day = stationDate(options.clock.now());
    const queue = {
      ...structuredClone(options.seed.queue),
      operatingDate: day,
      updatedAt: options.clock.now().toISOString(),
      stationName: "Campus Parcel Station",
    };
    const ticket = {
      ...structuredClone(options.seed.ticket),
      operatingDate: day,
      updatedAt: queue.updatedAt,
      version: queue.version,
    };
    const tickets: StudentTicket[] = [];
    switch (this.scenario) {
      case "waiting":
      case "conflict":
      case "cancel-read-error":
        tickets.push({ ...ticket, peopleAhead: 3 });
        queue.waitingCount = 4;
        break;
      case "next":
        tickets.push({ ...ticket, peopleAhead: 0 });
        queue.waitingCount = 1;
        break;
      case "called":
        tickets.push({
          ...ticket,
          status: "called",
          calledAt: queue.updatedAt,
          peopleAhead: null,
        });
        queue.currentlyCalled = ticket.displayNumber;
        queue.waitingCount = 3;
        break;
      case "expired":
      case "completed":
      case "skipped":
      case "cancelled":
        tickets.push({ ...ticket, status: this.scenario, peopleAhead: null });
        break;
    }
    if (this.scenario === "paused") {
      queue.operatingStatus = "paused";
      queue.pauseReason =
        "The counter is temporarily catching up. Please check again shortly.";
    }
    this.state = { queue, tickets, nextSequence: 24, replays: [] };
    this.load();
    this.reconcile();
    this.save();
  }
  private load() {
    // Once persistence fails, this instance's memory is authoritative. A still
    // readable stale journal must never undo successful session operations.
    if (!this.persistenceAvailable) return;
    try {
      const raw = this.options.storage?.getItem(this.key);
      if (raw) {
        const parsed = stateSchema.safeParse(JSON.parse(raw));
        if (parsed.success) this.state = parsed.data;
      }
    } catch {
      this.persistenceAvailable = false;
    }
  }
  private save() {
    if (!this.persistenceAvailable) return;
    try {
      this.options.storage?.setItem(this.key, JSON.stringify(this.state));
    } catch {
      this.persistenceAvailable = false;
    }
  }
  private reconcile() {
    const now = this.options.clock.now();
    const day = stationDate(now);
    let changed = false;
    this.state.tickets = this.state.tickets.map((ticket) => {
      if (
        isActive(ticket) &&
        (ticket.operatingDate !== day || stationMinutes(now) >= 1020)
      ) {
        changed = true;
        return {
          ...ticket,
          status: "expired",
          peopleAhead: null,
          version: ticket.version + 1,
          updatedAt: now.toISOString(),
        };
      }
      return ticket;
    });
    if (this.state.queue.operatingDate !== day) {
      this.state.queue = {
        ...this.state.queue,
        operatingDate: day,
        waitingCount: 0,
        currentlyCalled: null,
        operatingStatus: "closed",
        pauseReason: null,
      };
      this.state.nextSequence = 1;
      changed = true;
    }
    if (!isOpen(now)) {
      if (
        this.state.queue.operatingStatus !== "closed" ||
        this.state.queue.waitingCount > 0 ||
        this.state.queue.currentlyCalled !== null
      )
        changed = true;
      this.state.queue.operatingStatus = "closed";
      this.state.queue.waitingCount = 0;
      this.state.queue.currentlyCalled = null;
    } else if (this.state.queue.operatingStatus === "closed") {
      this.state.queue.operatingStatus = "open";
      changed = true;
    }
    if (changed) this.bump();
  }
  private bump() {
    this.state.queue.version++;
    this.state.queue.updatedAt = this.options.clock.now().toISOString();
  }
  private snapshot(): StudentSnapshot {
    const activeTicket = this.state.tickets.find(isActive) ?? null;
    const ahead =
      activeTicket?.status === "waiting"
        ? (activeTicket.peopleAhead ?? 0)
        : this.state.queue.waitingCount;
    const minutes =
      this.state.queue.operatingStatus === "closed" ||
      activeTicket?.status === "called"
        ? 0
        : ahead * 2 + (this.state.queue.currentlyCalled ? 1 : 0);
    return structuredClone({
      queue: this.state.queue,
      ticket: this.state.tickets.at(-1) ?? null,
      activeTicket,
      hours: { timezone: "Asia/Kuala_Lumpur", opens: "14:00", closes: "17:00" },
      estimate: {
        minutes,
        sampleSize: 0,
        basis:
          "Assumed 2 min per person + 1 min remaining for the current call.",
        caveat:
          "Synthetic estimate, not a promise. No measured service samples; excludes travel and your own service time.",
      },
      asOf: this.options.clock.now().toISOString(),
      persistenceAvailable: this.persistenceAvailable,
    });
  }
  async read(options?: { signal?: AbortSignal }) {
    await withAbort(this.delay(options?.signal), options?.signal);
    if (this.readFailure) {
      this.readFailure = false;
      throw new StudentError(
        "NETWORK",
        "We couldn’t refresh the queue. Your last update may be out of date.",
      );
    }
    this.load();
    this.reconcile();
    this.save();
    return this.snapshot();
  }
  async issue(input: { stationId: string; idempotencyKey: string }) {
    await this.delay();
    if (this.issueFailure) {
      this.issueFailure = false;
      throw new StudentError(
        "NETWORK",
        "Your ticket request didn’t go through. No ticket was issued. Please try again.",
      );
    }
    if (this.scenario === "issue-unknown-empty")
      throw new StudentError(
        "OUTCOME_UNKNOWN",
        "The ticket request outcome is unknown. Recover this session before trying any new ticket request.",
      );
    return this.commitIssue(input);
  }
  async issueApproved(
    input: { stationId: string; idempotencyKey: string },
    approval: MockIssueApproval,
  ) {
    await this.delay();
    return this.commitIssue(input, approval);
  }
  private commitIssue(
    input: { stationId: string; idempotencyKey: string },
    approval?: MockIssueApproval,
  ): StudentTicket {
    this.load();
    this.reconcile();
    this.save();
    if (
      input.stationId !== this.state.queue.stationId ||
      !idempotencyKeySchema.safeParse(input.idempotencyKey).success
    )
      throw new StudentError(
        "INVALID_REQUEST",
        "The ticket request is invalid.",
      );
    const replay = this.state.replays.find(
      (item) => item.key === input.idempotencyKey,
    );
    const replayTicket =
      replay &&
      this.state.tickets.find((ticket) => ticket.id === replay.ticketId);
    if (replayTicket) return structuredClone(replayTicket);
    // Everything from this validation through consume/save is synchronous.
    // Replays return the original current ticket without consuming twice.
    approval?.validate(this.snapshot());
    const active = this.state.tickets.find(isActive);
    if (active) return structuredClone(active);
    if (!isOpen(this.options.clock.now()))
      throw new StudentError(
        "STATION_CLOSED",
        "Ticket issuance is available daily from 2:00 PM to 5:00 PM.",
      );
    if (this.state.queue.operatingStatus === "paused")
      throw new StudentError(
        "ISSUANCE_PAUSED",
        "New tickets are temporarily paused. Please try again shortly.",
      );
    const ticket: StudentTicket = {
      id: crypto.randomUUID(),
      displayNumber: `A${String(this.state.nextSequence).padStart(3, "0")}`,
      status: "waiting",
      peopleAhead: this.state.queue.waitingCount,
      calledAt: null,
      updatedAt: this.options.clock.now().toISOString(),
      operatingDate: this.state.queue.operatingDate,
      version: 1,
    };
    // Synthetic record IDs have no token, credential, or authorization meaning.
    this.state.nextSequence++;
    this.state.queue.waitingCount++;
    this.state.tickets.push(ticket);
    this.state.replays.push({ key: input.idempotencyKey, ticketId: ticket.id });
    approval?.consume();
    this.bump();
    this.save();
    if (this.scenario === "issue-read-error") this.readFailure = true;
    if (this.scenario === "issue-unknown")
      throw new StudentError(
        "OUTCOME_UNKNOWN",
        "The ticket request outcome is unknown. Refresh to recover this synthetic session; do not request a second ticket.",
      );
    return structuredClone(ticket);
  }
  async cancel(input: { ticketId: string; expectedVersion: number }) {
    await this.delay();
    this.load();
    this.reconcile();
    this.save();
    const ticket = this.state.tickets.find(
      (item) => item.id === input.ticketId,
    );
    if (ticket && this.cancelConflict) {
      this.cancelConflict = false;
      ticket.version++;
      ticket.peopleAhead = 0;
      ticket.updatedAt = this.options.clock.now().toISOString();
      this.bump();
      this.save();
      throw new StudentError(
        "CONFLICT",
        "The queue changed. We’ve refreshed your ticket; review it before trying again.",
      );
    }
    if (
      !ticket ||
      ticket.status !== "waiting" ||
      ticket.version !== input.expectedVersion
    )
      throw new StudentError(
        "CONFLICT",
        "Your ticket changed. Refresh and review its current status.",
      );
    ticket.status = "cancelled";
    ticket.peopleAhead = null;
    ticket.version++;
    ticket.updatedAt = this.options.clock.now().toISOString();
    this.state.queue.waitingCount = Math.max(
      0,
      this.state.queue.waitingCount - 1,
    );
    this.bump();
    this.save();
    if (this.scenario === "cancel-read-error") this.readFailure = true;
    return structuredClone(ticket);
  }
}
