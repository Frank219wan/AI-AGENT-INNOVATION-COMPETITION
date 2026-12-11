import {
  isActive,
  type Clock,
  type StudentApi,
  type StudentSnapshot,
  type StudentTicket,
} from "../types";
import { nextBoundary } from "../utilities/time";

export type StudentEvent =
  | { kind: "hint"; version: number }
  | { kind: "connection"; connected: boolean };
export interface StudentRealtime {
  subscribe(listener: (event: StudentEvent) => void): () => void;
}
export class SyntheticRealtime implements StudentRealtime {
  private listeners = new Set<(event: StudentEvent) => void>();
  subscribe(listener: (event: StudentEvent) => void) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
  emit(event: StudentEvent) {
    for (const listener of this.listeners) listener(event);
  }
  get subscriptionCount() {
    return this.listeners.size;
  }
}
export interface SyncState {
  snapshot: StudentSnapshot | null;
  loading: boolean;
  connected: boolean;
  error: string | null;
  confirmedWrite: StudentTicket | null;
  uncertainWrite: string | null;
}
export interface VisibilitySource {
  isVisible(): boolean;
  onChange(callback: () => void): () => void;
  isTicketPage(): boolean;
}
interface ReadRequest {
  controller: AbortController;
  epoch: number;
  writeRevision: number;
  timedOut: boolean;
  done: Promise<void>;
  timeout?: ReturnType<typeof setTimeout>;
}
// Ordinary hints coalesce. Only source replacement, confirmed writes and stop
// invalidate data. Ports must honor AbortSignal; failures never retry in a loop.
export class StudentSync {
  private state: SyncState = {
    snapshot: null,
    loading: true,
    connected: true,
    error: null,
    confirmedWrite: null,
    uncertainWrite: null,
  };
  private listeners = new Set<() => void>();
  private epoch = 0;
  private writeRevision = 0;
  private started = false;
  private active?: ReadRequest;
  private pendingRefresh = false;
  private unsubscribe?: () => void;
  private unwatch?: () => void;
  private poll?: ReturnType<typeof setInterval>;
  private boundary?: ReturnType<typeof setTimeout>;
  constructor(
    private api: StudentApi,
    private readonly realtime: StudentRealtime,
    private readonly clock: Clock,
    private readonly visibility: VisibilitySource,
    private readonly options: { requestTimeoutMs?: number } = {},
  ) {}
  subscribe = (callback: () => void) => {
    this.listeners.add(callback);
    return () => {
      this.listeners.delete(callback);
    };
  };
  getSnapshot = () => this.state;
  private publish(patch: Partial<SyncState>) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((callback) => callback());
  }
  refresh(): Promise<void> {
    if (!this.started) return Promise.resolve();
    if (this.active) {
      this.pendingRefresh = true;
      return this.active.done;
    }
    const request: ReadRequest = {
      controller: new AbortController(),
      epoch: this.epoch,
      writeRevision: this.writeRevision,
      timedOut: false,
      done: Promise.resolve(),
    };
    this.active = request;
    this.publish({ loading: true });
    const current = () =>
      this.started && this.active === request && this.epoch === request.epoch;
    request.timeout = setTimeout(() => {
      if (!current()) return;
      request.timedOut = true;
      this.pendingRefresh = false;
      this.publish({
        loading: false,
        error:
          "Refresh timed out. Your last state is preserved. Retry refresh to try again.",
      });
      request.controller.abort();
    }, this.options.requestTimeoutMs ?? 30_000);
    let success = false;
    let reading: Promise<StudentSnapshot>;
    try {
      reading = this.api.read({ signal: request.controller.signal });
    } catch (cause) {
      reading = Promise.reject(cause);
    }
    request.done = reading
      .then((snapshot) => {
        if (!current() || request.timedOut) return;
        success = true;
        if (request.writeRevision !== this.writeRevision) {
          this.pendingRefresh = true;
          return;
        }
        const known = this.state.confirmedWrite;
        const incoming = snapshot.ticket;
        if (
          known &&
          !(
            incoming &&
            ((incoming.id === known.id && incoming.version >= known.version) ||
              (incoming.id !== known.id &&
                Date.parse(incoming.updatedAt) > Date.parse(known.updatedAt)))
          )
        ) {
          this.publish({
            loading: false,
            error:
              "The read has not caught up with your confirmed ticket. Your confirmed result is preserved; retry refresh.",
          });
          return;
        }
        this.publish({
          snapshot,
          loading: false,
          error: null,
          confirmedWrite: null,
          uncertainWrite:
            snapshot.writePending !== undefined
              ? snapshot.writePending
              : this.state.uncertainWrite && !snapshot.activeTicket
                ? this.state.uncertainWrite
                : null,
        });
        // Replace the provisional timer when authoritative hours arrive/change.
        this.scheduleBoundary();
      })
      .catch((cause) => {
        if (current())
          this.publish({
            loading: false,
            error: request.timedOut
              ? "Refresh timed out. Your last state is preserved. Retry refresh to try again."
              : cause instanceof Error
                ? cause.message
                : "Unable to refresh. Please try again.",
          });
      })
      .finally(() => {
        clearTimeout(request.timeout);
        if (this.active !== request) return;
        this.active = undefined;
        const followUp = this.pendingRefresh && success && this.started;
        this.pendingRefresh = false;
        if (followUp) void this.refresh();
      });
    return request.done;
  }
  acceptTicket(ticket: StudentTicket) {
    if (!this.started) return;
    this.writeRevision++;
    if (this.active) this.pendingRefresh = true;
    const snapshot = this.state.snapshot;
    this.publish({
      confirmedWrite: ticket,
      uncertainWrite: null,
      error: null,
      snapshot: snapshot
        ? {
            ...snapshot,
            ticket,
            activeTicket: isActive(ticket) ? ticket : null,
          }
        : null,
    });
  }
  markWriteUnknown(message: string) {
    if (!this.started) return;
    this.writeRevision++;
    this.publish({ uncertainWrite: message });
  }
  replaceSource(api: StudentApi) {
    this.epoch++;
    this.writeRevision++;
    this.pendingRefresh = false;
    const old = this.active;
    this.active = undefined;
    clearTimeout(old?.timeout);
    old?.controller.abort();
    this.api = api;
    this.publish({
      snapshot: null,
      confirmedWrite: null,
      uncertainWrite: null,
      error: null,
      loading: this.started,
    });
    if (this.started) void this.refresh();
  }
  start() {
    if (this.started) return;
    this.started = true;
    const pending = this.api.pendingWriteMessage?.();
    if (pending) this.publish({ uncertainWrite: pending });
    this.unsubscribe = this.realtime.subscribe((event) => {
      if (event.kind === "connection") {
        this.publish({ connected: event.connected });
        if (event.connected) void this.refresh();
      } else void this.refresh();
    });
    this.unwatch = this.visibility.onChange(() => {
      if (this.visibility.isVisible()) void this.refresh();
    });
    this.poll = setInterval(() => {
      if (
        !this.state.connected &&
        this.visibility.isVisible() &&
        this.visibility.isTicketPage()
      )
        void this.refresh();
    }, 10_000);
    this.scheduleBoundary();
    void this.refresh();
  }
  private scheduleBoundary() {
    clearTimeout(this.boundary);
    this.boundary = setTimeout(
      () => {
        if (!this.started) return;
        void this.refresh();
        this.scheduleBoundary();
      },
      nextBoundary(this.clock.now(), this.state.snapshot?.hours) + 30,
    );
  }
  stop() {
    this.started = false;
    this.epoch++;
    this.pendingRefresh = false;
    const old = this.active;
    this.active = undefined;
    clearTimeout(old?.timeout);
    old?.controller.abort();
    this.unsubscribe?.();
    this.unwatch?.();
    clearInterval(this.poll);
    clearTimeout(this.boundary);
  }
}
