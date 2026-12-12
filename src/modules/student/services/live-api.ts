import { z } from "zod";
import {
  apiErrorSchema,
  idempotencyKeySchema,
  ticketTokenSchema,
} from "@/lib/contracts/common";
import {
  issueTicketResponseSchema,
  queueSummarySchema,
  stationSettingsSchema,
  ticketViewSchema,
  type QueueSummary,
} from "@/lib/contracts/queue";
import {
  StudentError,
  isActive,
  type StudentApi,
  type StudentSnapshot,
  type StudentTicket,
} from "../types";

const hoursSchema = stationSettingsSchema
  .pick({ name: true, timezone: true, operatingHours: true })
  .extend(
    queueSummarySchema.pick({
      stationId: true,
      operatingStatus: true,
      pauseReason: true,
      version: true,
      updatedAt: true,
    }).shape,
  );
const pendingSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("issue"),
    key: idempotencyKeySchema,
    stationId: z.uuid(),
    retryAt: z.number().optional(),
  }),
  z.object({
    kind: z.literal("agent_issue"),
    key: idempotencyKeySchema,
    stationId: z.uuid(),
    operatingDate: z.iso.date(),
    retryAt: z.number().optional(),
  }),
  z.object({
    kind: z.literal("cancel"),
    key: idempotencyKeySchema,
    ticketId: z.uuid(),
    version: z.number().int().nonnegative(),
    private: z.boolean(),
    retryAt: z.number().optional(),
  }),
]);
type Pending = z.infer<typeof pendingSchema>;
type OrdinaryPending = Exclude<Pending, { kind: "agent_issue" }>;
const signatureOf = (record: Pending) =>
  JSON.stringify(
    record.kind === "issue" || record.kind === "agent_issue"
      ? [record.kind, record.key, record.stationId]
      : [
          record.kind,
          record.key,
          record.ticketId,
          record.version,
          record.private,
        ],
  );
type Journal = Pick<Storage, "getItem" | "setItem" | "removeItem">;
export const LIVE_REQUEST_KEY = "parcelflow.student.http.pending.v1";
const messages: Record<string, string> = {
  CONFLICT:
    "Your ticket or queue changed. Refresh and review before trying again.",
  RATE_LIMITED: "Too many requests. Wait before retrying the same request.",
  NOT_FOUND:
    "The requested ticket was not found. Check browser recovery or your private link.",
  STATION_CLOSED:
    "Ticketing is closed. Return during the station's opening hours (Kuala Lumpur time).",
  ISSUANCE_PAUSED:
    "New tickets are paused. Please review the latest station status.",
  UNAUTHENTICATED:
    "Browser recovery is unavailable. Reopen your private link if you have one.",
  FORBIDDEN:
    "This request was not authorized. Reload this site's student page.",
  VALIDATION_ERROR:
    "The request was rejected. Refresh and review before trying again.",
  UPSTREAM_UNAVAILABLE:
    "The ticket service is unavailable. No Mock fallback has been enabled.",
};
export interface LiveApiOptions {
  fetch: typeof fetch;
  journal: Journal | null;
  origin: string;
  privateToken?: string;
  now?: () => number;
  timeoutMs?: number;
}
// Same-origin HTTP only. Cookies are browser-managed; private tokens remain in
// memory and explicit fragment links, never journals, ViewModels or Agent input.
export class LiveStudentApi implements StudentApi {
  private pending: Pending | null = null;
  private journalBroken = false;
  private token: string | null;
  private tokenTicketId: string | null = null;
  private invalidPrivateLink = false;
  private known: StudentTicket | null = null;
  private inFlight?: { signature: string; promise: Promise<StudentTicket> };
  // The approval handle is deliberately memory-only. A reload can recover a
  // committed ticket by reading, but cannot replay an approval credential.
  private agentReplay: {
    approvalId: string;
    expiresAt: number;
    key: string;
  } | null = null;
  private readonly now: () => number;
  constructor(private readonly options: LiveApiOptions) {
    this.now = options.now ?? Date.now;
    const parsed = ticketTokenSchema.safeParse(options.privateToken);
    this.token = parsed.success ? parsed.data : null;
    this.invalidPrivateLink =
      options.privateToken !== undefined && !parsed.success;
    try {
      const raw = options.journal?.getItem(LIVE_REQUEST_KEY);
      if (raw) {
        const record = pendingSchema.safeParse(JSON.parse(raw));
        if (!record.success) this.journalBroken = true;
        else this.pending = record.data;
      }
    } catch {
      this.journalBroken = true;
    }
  }
  pendingWriteMessage() {
    if (this.journalBroken)
      return "Request recovery storage cannot be verified. New writes are blocked; use browser/private-link recovery and ask for help.";
    if (!this.pending) return null;
    return this.pending.kind === "agent_issue"
      ? "An Agent ticket write has an unknown outcome. Recover the ticket before any new request; a refreshed page cannot replay its approval."
      : this.pending.kind === "issue"
        ? "A confirmed ticket request still needs a verified outcome. Retry that same request, not a new ticket."
        : "A cancellation still needs a verified outcome. Retry that same cancellation before any new write.";
  }
  private save(record: Pending | null) {
    try {
      if (!this.options.journal) throw new Error("No request journal");
      if (record)
        this.options.journal.setItem(LIVE_REQUEST_KEY, JSON.stringify(record));
      else this.options.journal.removeItem(LIVE_REQUEST_KEY);
      this.pending = record;
    } catch {
      this.journalBroken = true;
      throw new StudentError(
        "NETWORK",
        "Browser request recovery storage is unavailable. No new ticket request will be sent; keep this page open and restore storage before retrying.",
      );
    }
  }
  private async request<T>(
    path: string,
    schema: z.ZodType<T>,
    init: RequestInit = {},
    uncertainWrite = false,
  ): Promise<T> {
    const controller = new AbortController();
    const abort = () => controller.abort();
    if (init.signal?.aborted) abort();
    else init.signal?.addEventListener("abort", abort, { once: true });
    const timer = setTimeout(abort, this.options.timeoutMs ?? 15_000);
    try {
      const response = await this.options.fetch(path, {
        ...init,
        credentials: "same-origin",
        cache: "no-store",
        referrerPolicy: "no-referrer",
        signal: controller.signal,
      });
      const payload: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        const parsed = apiErrorSchema.safeParse(payload);
        const code = parsed.success
          ? parsed.data.error.code
          : "UPSTREAM_UNAVAILABLE";
        const retry = response.headers.get("Retry-After");
        const seconds =
          retry && /^\d+$/.test(retry)
            ? Number(retry)
            : retry
              ? Math.max(0, (Date.parse(retry) - this.now()) / 1000)
              : 0;
        const retryAt =
          Number.isFinite(seconds) && seconds > 0
            ? this.now() + Math.min(seconds, 86400) * 1000
            : undefined;
        if (uncertainWrite && response.status >= 500)
          throw new StudentError(
            "OUTCOME_UNKNOWN",
            "The write outcome is unknown. Retry the original request safely; no success has been assumed.",
            retryAt,
          );
        throw new StudentError(
          parsed.success &&
            parsed.data.error.details?.reason === "APPROVAL_USED"
            ? "APPROVAL_USED"
            : code,
          (messages[code] ??
            "The service rejected this request. Refresh before retrying.") +
            (retryAt ? ` Retry after ${Math.ceil(seconds)} seconds.` : ""),
          retryAt,
        );
      }
      const result = z.object({ data: schema }).safeParse(payload);
      if (!result.success)
        throw new StudentError(
          uncertainWrite ? "OUTCOME_UNKNOWN" : "UPSTREAM_UNAVAILABLE",
          "The service response could not be verified. No success has been assumed.",
        );
      return result.data.data;
    } catch (error) {
      if (error instanceof StudentError) throw error;
      if (init.signal?.aborted)
        throw new DOMException("Read cancelled", "AbortError");
      throw new StudentError(
        uncertainWrite ? "OUTCOME_UNKNOWN" : "NETWORK",
        uncertainWrite
          ? "The write response was interrupted. Retry the same request to recover its outcome."
          : "The service could not be reached. No Mock fallback is enabled; retry the read.",
      );
    } finally {
      clearTimeout(timer);
      init.signal?.removeEventListener("abort", abort);
    }
  }
  async read(options?: { signal?: AbortSignal }): Promise<StudentSnapshot> {
    if (this.invalidPrivateLink)
      throw new StudentError(
        "NOT_FOUND",
        "This private link is not valid. No other ticket has been substituted.",
      );
    const init = { signal: options?.signal };
    const [initialQueue, hours] = await Promise.all([
      this.request("/api/stations/current/queue", queueSummarySchema, init),
      this.request("/api/stations/current/hours", hoursSchema, init),
    ]);
    let queue = initialQueue;
    if (
      queue.stationId !== hours.stationId ||
      // Business Rules v1.2: one window, identical on every day.
      Object.values(hours.operatingHours).some(
        (day) =>
          day.length !== 1 ||
          day[0].open !== hours.operatingHours.monday[0]?.open ||
          day[0].close !== hours.operatingHours.monday[0]?.close ||
          !(day[0].open < day[0].close),
      )
    )
      throw new StudentError(
        "UPSTREAM_UNAVAILABLE",
        "The station hours response does not match the approved queue contract.",
      );
    if (queue.operatingStatus !== hours.operatingStatus)
      queue = await this.request(
        "/api/stations/current/queue",
        queueSummarySchema,
        init,
      );
    let active: StudentTicket | null;
    try {
      active = await this.request("/api/tickets/me", ticketViewSchema, init);
    } catch (error) {
      if (
        error instanceof StudentError &&
        ["NOT_FOUND", "UNAUTHENTICATED"].includes(error.code)
      )
        active = null;
      else throw error;
    }
    let ticket = active;
    if (this.token) {
      // A broken private link is not silently replaced by another ticket.
      ticket = await this.request(
        `/api/tickets/${encodeURIComponent(this.token)}`,
        ticketViewSchema,
        init,
      );
      this.tokenTicketId = ticket.id;
    } else if (!ticket && this.known && !isActive(this.known))
      ticket = this.known;
    if (ticket) this.known = ticket;
    return {
      queue,
      ticket,
      activeTicket: active,
      hours: {
        timezone: hours.timezone,
        opens: hours.operatingHours.monday[0].open,
        closes: hours.operatingHours.monday[0].close,
      },
      estimate: this.estimate(queue, active),
      asOf: new Date(this.now()).toISOString(),
      persistenceAvailable: true,
      writePending: this.pendingWriteMessage(),
    };
  }
  private estimate(queue: QueueSummary, active: StudentTicket | null) {
    const ahead =
      active?.status === "waiting"
        ? (active.peopleAhead ?? 0)
        : queue.waitingCount;
    return {
      minutes:
        queue.operatingStatus === "closed" || active?.status === "called"
          ? 0
          : ahead * 2 + (queue.currentlyCalled ? 1 : 0),
      sampleSize: 0,
      basis:
        "Assumed 2 min per waiting person + 1 min remaining for a current call.",
      caveat:
        "Based on the server queue, with no measured service-duration samples. Excludes travel and your service; not a promise.",
    };
  }
  issue(input: { stationId: string; idempotencyKey: string }) {
    return this.execute({
      kind: "issue",
      stationId: input.stationId,
      key: input.idempotencyKey,
    });
  }
  issueAgent(input: {
    stationId: string;
    operatingDate: string;
    approvalId: string;
    approvalExpiresAt: string;
    idempotencyKey: string;
  }): Promise<StudentTicket> {
    const record: Pending = {
      kind: "agent_issue",
      stationId: input.stationId,
      operatingDate: input.operatingDate,
      key: input.idempotencyKey,
    };
    const signature = signatureOf(record);
    if (this.inFlight)
      return this.inFlight.signature === signature
        ? this.inFlight.promise
        : Promise.reject(
            new StudentError("CONFLICT", "Another write is still running."),
          );
    if (this.journalBroken || this.pending)
      return Promise.reject(
        new StudentError(
          "OUTCOME_UNKNOWN",
          this.pendingWriteMessage() ?? "A previous request must be recovered.",
        ),
      );
    const operation = this.submitAgent(
      record,
      input.approvalId,
      input.approvalExpiresAt,
    ).finally(() => {
      this.inFlight = undefined;
    });
    this.inFlight = { signature, promise: operation };
    return operation;
  }
  private async submitAgent(
    record: Extract<Pending, { kind: "agent_issue" }>,
    approvalId: string,
    expiresAt: string,
  ): Promise<StudentTicket> {
    if (this.now() >= Date.parse(expiresAt))
      throw new StudentError(
        "APPROVAL_EXPIRED",
        "This approval expired. Ask for a fresh proposal.",
      );
    this.save(record); // Non-secret intent only, before the HTTP write.
    this.agentReplay = {
      approvalId,
      expiresAt: Date.parse(expiresAt),
      key: record.key,
    };
    return this.sendAgent(record, approvalId);
  }
  private async sendAgent(
    record: Extract<Pending, { kind: "agent_issue" }>,
    approvalId: string,
  ): Promise<StudentTicket> {
    try {
      const result = await this.request(
        "/api/agent/issue-ticket",
        issueTicketResponseSchema,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Idempotency-Key": record.key,
          },
          body: JSON.stringify({ stationId: record.stationId, approvalId }),
        },
        true,
      );
      if (result.ticket.operatingDate !== record.operatingDate)
        throw new StudentError(
          "OUTCOME_UNKNOWN",
          "The Agent ticket result did not match the confirmed operating day. Recover before another write.",
        );
      this.token = result.token;
      this.tokenTicketId = result.ticket.id;
      this.known = result.ticket;
      this.agentReplay = null;
      try {
        this.save(null);
      } catch {
        this.pending = null;
      }
      return result.ticket;
    } catch (error) {
      if (
        error instanceof StudentError &&
        error.code !== "OUTCOME_UNKNOWN" &&
        error.code !== "RATE_LIMITED"
      ) {
        this.agentReplay = null;
        this.save(null);
      } else if (error instanceof StudentError && error.retryAt) {
        this.save({ ...record, retryAt: error.retryAt });
      }
      throw error;
    }
  }
  private async recoverAgent(
    record: Extract<Pending, { kind: "agent_issue" }>,
  ): Promise<StudentTicket> {
    if (record.retryAt && this.now() < record.retryAt)
      throw new StudentError(
        "RATE_LIMITED",
        "Wait for Retry-After before recovery.",
        record.retryAt,
      );
    try {
      const ticket = await this.request("/api/tickets/me", ticketViewSchema);
      if (ticket.operatingDate === record.operatingDate && isActive(ticket)) {
        this.known = ticket;
        this.agentReplay = null;
        try {
          this.save(null);
        } catch {
          this.pending = null;
        }
        return ticket;
      }
    } catch (error) {
      if (!(error instanceof StudentError && error.code === "NOT_FOUND"))
        throw error;
    }
    if (
      this.agentReplay?.key === record.key &&
      this.now() < this.agentReplay.expiresAt
    )
      return this.sendAgent(record, this.agentReplay.approvalId);
    throw new StudentError(
      "OUTCOME_UNKNOWN",
      "No Agent ticket was recovered. Keep this request blocked; ask support to verify the outcome before trying again.",
    );
  }
  cancel(input: { ticketId: string; expectedVersion: number }) {
    const record =
      this.pending?.kind === "cancel" &&
      this.pending.ticketId === input.ticketId &&
      this.pending.version === input.expectedVersion
        ? this.pending
        : {
            kind: "cancel" as const,
            ticketId: input.ticketId,
            version: input.expectedVersion,
            key: `student-cancel-${crypto.randomUUID()}`,
            private:
              this.tokenTicketId === input.ticketId && Boolean(this.token),
          };
    return this.execute(record);
  }
  retryPending() {
    if (!this.pending)
      return Promise.reject(
        new StudentError(
          "CONFLICT",
          "No original request is available to replay. Refresh browser recovery.",
        ),
      );
    if (this.pending.kind !== "agent_issue") return this.execute(this.pending);
    const record = this.pending;
    const signature = signatureOf(record);
    if (this.inFlight)
      return this.inFlight.signature === signature
        ? this.inFlight.promise
        : Promise.reject(
            new StudentError("CONFLICT", "Another write is still running."),
          );
    const operation = this.recoverAgent(record).finally(() => {
      this.inFlight = undefined;
    });
    this.inFlight = { signature, promise: operation };
    return operation;
  }
  private execute(record: OrdinaryPending): Promise<StudentTicket> {
    const signature = signatureOf(record);
    if (this.pending?.kind === "agent_issue")
      return Promise.reject(
        new StudentError("OUTCOME_UNKNOWN", this.pendingWriteMessage()!),
      );
    if (this.inFlight)
      return this.inFlight.signature === signature
        ? this.inFlight.promise
        : Promise.reject(
            new StudentError("CONFLICT", "Another write is still running."),
          );
    if (this.journalBroken)
      return Promise.reject(
        new StudentError("OUTCOME_UNKNOWN", this.pendingWriteMessage()!),
      );
    if (this.pending && signatureOf(this.pending) !== signature)
      return Promise.reject(
        new StudentError("OUTCOME_UNKNOWN", this.pendingWriteMessage()!),
      );
    const operation = this.submit(this.pending ?? record).finally(() => {
      this.inFlight = undefined;
    });
    this.inFlight = { signature, promise: operation };
    return operation;
  }
  private async submit(record: OrdinaryPending): Promise<StudentTicket> {
    if (record.retryAt && this.now() < record.retryAt)
      throw new StudentError(
        "RATE_LIMITED",
        "Wait for Retry-After before replaying the original request.",
        record.retryAt,
      );
    if (
      !pendingSchema.safeParse(record).success ||
      !/^[\x21-\x7e]{16,128}$/.test(record.key)
    )
      throw new StudentError(
        "VALIDATION_ERROR",
        "The local request was not valid. No write was sent.",
      );
    if (record.kind === "cancel" && record.private && !this.token)
      throw new StudentError(
        "OUTCOME_UNKNOWN",
        "Reopen the same private ticket link to safely retry this cancellation. No new write was sent.",
      );
    if (
      record.kind === "cancel" &&
      record.private &&
      this.tokenTicketId !== record.ticketId
    ) {
      const recovered = await this.request(
        `/api/tickets/${encodeURIComponent(this.token!)}`,
        ticketViewSchema,
      );
      if (recovered.id !== record.ticketId)
        throw new StudentError(
          "OUTCOME_UNKNOWN",
          "This private link belongs to a different ticket. Reopen the original ticket link; no cancellation was sent.",
        );
      this.tokenTicketId = recovered.id;
    }
    if (!this.pending) {
      // Bootstrap sets/preserves the HttpOnly cookie; JS never reads it.
      if (record.kind === "issue")
        await this.request(
          "/api/browser-session",
          z.object({ ready: z.literal(true) }),
          { method: "POST" },
        );
      else if (!record.private) {
        const current = await this.request("/api/tickets/me", ticketViewSchema);
        if (
          current.id !== record.ticketId ||
          current.version !== record.version ||
          current.status !== "waiting"
        )
          throw new StudentError(
            "CONFLICT",
            "The recovered ticket changed. Refresh and review it before cancellation.",
          );
      }
      this.save(record); // Persist non-secret intent before sending any ticket write.
    }
    let ticket: StudentTicket;
    try {
      const init: RequestInit = {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": record.key,
        },
        body: JSON.stringify(
          record.kind === "issue"
            ? { stationId: record.stationId }
            : { expectedVersion: record.version },
        ),
      };
      if (record.kind === "issue") {
        const result = await this.request(
          "/api/tickets",
          issueTicketResponseSchema,
          init,
          true,
        );
        ticket = result.ticket;
        this.token = result.token;
        this.tokenTicketId = ticket.id;
      } else {
        const endpoint = record.private
          ? `/api/tickets/${encodeURIComponent(this.token!)}/cancel`
          : "/api/tickets/me/cancel";
        ticket = await this.request(endpoint, ticketViewSchema, init, true);
        if (ticket.id !== record.ticketId || ticket.status !== "cancelled")
          throw new StudentError(
            "OUTCOME_UNKNOWN",
            "The cancellation result did not match the reviewed ticket. Recover the original request before any new write.",
          );
      }
    } catch (error) {
      if (
        error instanceof StudentError &&
        (error.code === "RATE_LIMITED" ||
          (error.code === "OUTCOME_UNKNOWN" && error.retryAt))
      )
        this.save({ ...record, retryAt: error.retryAt });
      else if (
        error instanceof StudentError &&
        error.code !== "OUTCOME_UNKNOWN"
      )
        this.save(null);
      throw error;
    }
    // Do not discard a known successful response if clearing local intent fails.
    this.known = ticket;
    try {
      this.save(null);
    } catch {
      this.pending = null;
    }
    return ticket;
  }
  privateTicketLink(ticketId: string) {
    return this.token && this.tokenTicketId === ticketId
      ? `${this.options.origin}/student/ticket#ticket=${encodeURIComponent(this.token)}`
      : null;
  }
}
