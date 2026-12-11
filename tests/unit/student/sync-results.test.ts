import { afterEach, describe, expect, it, vi } from "vitest";
import { mockQueueReadApi } from "../../../src/lib/mocks/client";
import { loadSharedSeed } from "../../../src/modules/student/adapters/shared";
import { StudentMock } from "../../../src/modules/student/mocks/student-mock";
import {
  StudentSync,
  SyntheticRealtime,
} from "../../../src/modules/student/services/realtime";
import { delay } from "../../../src/modules/student/utilities/async";
import type {
  StudentApi,
  StudentRuntime,
  StudentSnapshot,
} from "../../../src/modules/student/types";

const instances = new Set<StudentSync>();
afterEach(() => {
  instances.forEach((sync) => sync.stop());
  instances.clear();
  vi.useRealTimers();
});
function deferred<T>() {
  let resolve: (value: T) => void = () => {
    throw new Error("Deferred not initialized");
  };
  const promise = new Promise<T>((yes) => {
    resolve = yes;
  });
  return { promise, resolve };
}
async function fixture() {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-10T14:35:00+08:00"));
  const clock = { now: () => new Date() };
  const seed = await loadSharedSeed(mockQueueReadApi);
  const api = new StudentMock({ seed, clock });
  const snapshot = await api.read();
  const realtime = new SyntheticRealtime();
  function syncFor(client: StudentApi, timeout = 30_000) {
    const sync = new StudentSync(
      client,
      realtime,
      clock,
      {
        isVisible: () => true,
        isTicketPage: () => true,
        onChange: () => () => {},
      },
      { requestTimeoutMs: timeout },
    );
    instances.add(sync);
    return sync;
  }
  return { clock, api, seed, snapshot, realtime, syncFor };
}
describe("Refresh coordination and confirmed write results", () => {
  it("coalesces an event storm into one read and one trailing authoritative refresh", async () => {
    const f = await fixture();
    const first = deferred<StudentSnapshot>();
    const second = deferred<StudentSnapshot>();
    const read = vi
      .fn<StudentApi["read"]>()
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);
    const sync = f.syncFor({
      read,
      issue: (input) => f.api.issue(input),
      cancel: (input) => f.api.cancel(input),
    });
    sync.start();
    for (let i = 0; i < 100; i++) f.realtime.emit({ kind: "hint", version: i });
    expect(read).toHaveBeenCalledTimes(1);
    first.resolve(f.snapshot);
    await vi.advanceTimersByTimeAsync(0);
    expect(sync.getSnapshot().snapshot).toEqual(f.snapshot);
    expect(read).toHaveBeenCalledTimes(2);
    const fresh = { ...f.snapshot, queue: { ...f.snapshot.queue, version: 8 } };
    second.resolve(fresh);
    await vi.advanceTimersByTimeAsync(0);
    expect(sync.getSnapshot().snapshot?.queue.version).toBe(8);
    expect(read).toHaveBeenCalledTimes(2);
  });
  it("times out an abortable read, stops its resources, and recovers on explicit retry", async () => {
    const f = await fixture();
    let transports = 0;
    const read = vi
      .fn<StudentApi["read"]>()
      .mockImplementationOnce(async (options) => {
        transports++;
        try {
          await delay(60_000, options?.signal);
          return f.snapshot;
        } finally {
          transports--;
        }
      })
      .mockResolvedValue(f.snapshot);
    const sync = f.syncFor(
      {
        read,
        issue: (input) => f.api.issue(input),
        cancel: (input) => f.api.cancel(input),
      },
      1_000,
    );
    sync.start();
    await vi.advanceTimersByTimeAsync(1_001);
    expect(transports).toBe(0);
    expect(sync.getSnapshot().loading).toBe(false);
    expect(sync.getSnapshot().error).toContain("timed out");
    expect(read).toHaveBeenCalledTimes(1);
    await sync.refresh();
    expect(sync.getSnapshot().snapshot).toEqual(f.snapshot);
    expect(sync.getSnapshot().error).toBeNull();
    sync.stop();
    expect(vi.getTimerCount()).toBe(0);
  });
  it("does not fork repeated requests when a nonconforming port ignores abort", async () => {
    const f = await fixture();
    const gate = deferred<StudentSnapshot>();
    const read = vi.fn(() => gate.promise);
    const sync = f.syncFor(
      {
        read,
        issue: (input) => f.api.issue(input),
        cancel: (input) => f.api.cancel(input),
      },
      500,
    );
    sync.start();
    f.realtime.emit({ kind: "connection", connected: false });
    await vi.advanceTimersByTimeAsync(40_000);
    expect(read).toHaveBeenCalledTimes(1);
    expect(sync.getSnapshot().loading).toBe(false);
    expect(sync.getSnapshot().error).toContain("timed out");
    gate.resolve(f.snapshot);
    await vi.advanceTimersByTimeAsync(0);
    expect(sync.getSnapshot().snapshot).toBeNull();
    await sync.refresh();
    expect(sync.getSnapshot().snapshot).toEqual(f.snapshot);
  });
  it("keeps a successful issue through read failure, then clears confirmation after verified recovery", async () => {
    const f = await fixture();
    const read = vi
      .fn<StudentApi["read"]>()
      .mockResolvedValueOnce(f.snapshot)
      .mockRejectedValueOnce(new Error("read failed"));
    const sync = f.syncFor({
      read,
      issue: (input) => f.api.issue(input),
      cancel: (input) => f.api.cancel(input),
    });
    sync.start();
    await vi.advanceTimersByTimeAsync(0);
    const ticket = await f.api.issue({
      stationId: f.seed.queue.stationId,
      idempotencyKey: "confirmed-write-then-failed-read",
    });
    sync.acceptTicket(ticket);
    await sync.refresh();
    expect(sync.getSnapshot().snapshot?.ticket).toEqual(ticket);
    expect(sync.getSnapshot().snapshot?.activeTicket?.id).toBe(ticket.id);
    expect(sync.getSnapshot().confirmedWrite).toEqual(ticket);
    expect(sync.getSnapshot().error).toBe("read failed");
    read.mockResolvedValueOnce(await f.api.read());
    await sync.refresh();
    expect(sync.getSnapshot().confirmedWrite).toBeNull();
    expect(sync.getSnapshot().snapshot?.ticket).toEqual(ticket);
  });
  it("does not restore a cancelled ticket from an older in-flight read or a failed subsequent read", async () => {
    const f = await fixture();
    const issued = await f.api.issue({
      stationId: f.seed.queue.stationId,
      idempotencyKey: "cancelled-write-race-issue",
    });
    const waiting = await f.api.read();
    const old = deferred<StudentSnapshot>();
    const read = vi
      .fn<StudentApi["read"]>()
      .mockResolvedValueOnce(waiting)
      .mockReturnValueOnce(old.promise)
      .mockRejectedValueOnce(new Error("post-cancel read failed"));
    const sync = f.syncFor({
      read,
      issue: (input) => f.api.issue(input),
      cancel: (input) => f.api.cancel(input),
    });
    sync.start();
    await vi.advanceTimersByTimeAsync(0);
    void sync.refresh();
    const cancelled = await f.api.cancel({
      ticketId: issued.id,
      expectedVersion: issued.version,
    });
    sync.acceptTicket(cancelled);
    old.resolve(waiting);
    await vi.advanceTimersByTimeAsync(0);
    expect(sync.getSnapshot().snapshot?.ticket).toEqual(cancelled);
    expect(sync.getSnapshot().snapshot?.activeTicket).toBeNull();
    expect(sync.getSnapshot().error).toBe("post-cancel read failed");
    read.mockResolvedValueOnce(waiting);
    await sync.refresh();
    expect(sync.getSnapshot().snapshot?.ticket?.status).toBe("cancelled");
    expect(sync.getSnapshot().confirmedWrite).toEqual(cancelled);
    read.mockResolvedValueOnce(await f.api.read());
    await sync.refresh();
    expect(sync.getSnapshot().confirmedWrite).toBeNull();
  });
  it("never assumes unknown writes succeeded or permits another write before observed recovery", async () => {
    const f = await fixture();
    const sync = f.syncFor(f.api);
    sync.start();
    await vi.advanceTimersByTimeAsync(0);
    sync.markWriteUnknown("Request outcome is unknown");
    await sync.refresh();
    expect(sync.getSnapshot().uncertainWrite).toBeTruthy();
    expect(sync.getSnapshot().confirmedWrite).toBeNull();
    expect(sync.getSnapshot().snapshot?.ticket).toBeNull();
    const recovered = await f.api.issue({
      stationId: f.seed.queue.stationId,
      idempotencyKey: "unknown-request-observed-recovery",
    });
    await sync.refresh();
    expect(sync.getSnapshot().uncertainWrite).toBeNull();
    expect(sync.getSnapshot().snapshot?.ticket?.id).toBe(recovered.id);
  });
  it("accepts a neutral runtime and Agent client without any Mock-only members", async () => {
    const f = await fixture();
    const api: StudentApi = {
      read: async () => f.snapshot,
      issue: (input) => f.api.issue(input),
      cancel: (input) => f.api.cancel(input),
    };
    const runtime: StudentRuntime = {
      api,
      clock: f.clock,
      sync: f.syncFor(api),
      start: () => {
        runtime.sync.start();
        return () => runtime.sync.stop();
      },
      agent: {
        consult: async () => ({ text: "Neutral adapter" }),
        confirm: async () => {
          throw new Error("No approved service configured");
        },
        decline: () => {},
      },
    };
    const stop = runtime.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(runtime.demo).toBeUndefined();
    expect((await runtime.agent.consult("hello")).text).toBe("Neutral adapter");
    stop();
    expect(vi.getTimerCount()).toBe(0);
  });
});
