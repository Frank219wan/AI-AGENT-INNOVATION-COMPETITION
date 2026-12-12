import { afterEach, describe, expect, it, vi } from "vitest";
import { mockQueueReadApi } from "../../../src/lib/mocks/client";
import { loadSharedSeed } from "../../../src/modules/student/adapters/shared";
import { StudentMock } from "../../../src/modules/student/mocks/student-mock";
import {
  StudentSync,
  SyntheticRealtime,
} from "../../../src/modules/student/services/realtime";
import type {
  StudentApi,
  StudentSnapshot,
} from "../../../src/modules/student/types";

async function setup(time = "2026-12-10T14:35:00+08:00") {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(time));
  const clock = { now: () => new Date() };
  const mock = new StudentMock({
    seed: await loadSharedSeed(mockQueueReadApi),
    clock,
    scenario: "waiting",
  });
  const read = vi.fn(() => mock.read());
  const api: StudentApi = {
    read,
    issue: (input) => mock.issue(input),
    cancel: (input) => mock.cancel(input),
  };
  const realtime = new SyntheticRealtime();
  let visible = true;
  let ticketPage = true;
  let onVisible: (() => void) | undefined;
  const sync = new StudentSync(api, realtime, clock, {
    isVisible: () => visible,
    isTicketPage: () => ticketPage,
    onChange: (callback) => {
      onVisible = callback;
      return () => {
        onVisible = undefined;
      };
    },
  });
  return {
    sync,
    realtime,
    read,
    mock,
    setVisible(value: boolean) {
      visible = value;
      onVisible?.();
    },
    setTicketPage(value: boolean) {
      ticketPage = value;
    },
    visibilitySubscribers: () => (onVisible ? 1 : 0),
  };
}
afterEach(() => vi.useRealTimers());
async function flush() {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

describe("Student refresh lifecycle", () => {
  it("loads once, deduplicates subscriptions, refetches every event/version gap, and never trusts event state", async () => {
    const { sync, read, realtime, mock } = await setup();
    sync.start();
    sync.start();
    await flush();
    expect(realtime.subscriptionCount).toBe(1);
    expect(read).toHaveBeenCalledTimes(1);
    realtime.emit({ kind: "hint", version: 99 });
    await flush();
    expect(read).toHaveBeenCalledTimes(2);
    expect(sync.getSnapshot().snapshot).toEqual(await mock.read());
    sync.stop();
  });
  it("polls only visible disconnected ticket pages at 10-second intervals, then refetches immediately on reconnect", async () => {
    const { sync, realtime, read, setVisible, setTicketPage } = await setup();
    sync.start();
    await flush();
    realtime.emit({ kind: "connection", connected: false });
    await vi.advanceTimersByTimeAsync(9_999);
    expect(read).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(read).toHaveBeenCalledTimes(2);
    setVisible(false);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(read).toHaveBeenCalledTimes(2);
    setVisible(true);
    await flush();
    expect(read).toHaveBeenCalledTimes(3);
    setTicketPage(false);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(read).toHaveBeenCalledTimes(3);
    realtime.emit({ kind: "connection", connected: true });
    await flush();
    expect(read).toHaveBeenCalledTimes(4);
    sync.stop();
  });
  it("refreshes on tab visibility return and cleans up all timers/listeners", async () => {
    const { sync, realtime, read, setVisible, visibilitySubscribers } =
      await setup();
    sync.start();
    await flush();
    setVisible(false);
    setVisible(true);
    await flush();
    expect(read).toHaveBeenCalledTimes(2);
    sync.stop();
    expect(realtime.subscriptionCount).toBe(0);
    expect(visibilitySubscribers()).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
    realtime.emit({ kind: "hint", version: 10 });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(read).toHaveBeenCalledTimes(2);
  });
  it("refreshes across the exact closing boundary without a realtime event", async () => {
    const { sync } = await setup("2026-12-10T16:59:50+08:00");
    sync.start();
    await flush();
    expect(sync.getSnapshot().snapshot?.ticket?.status).toBe("waiting");
    await vi.advanceTimersByTimeAsync(10_031);
    expect(sync.getSnapshot().snapshot?.ticket?.status).toBe("expired");
    expect(sync.getSnapshot().snapshot?.activeTicket).toBeNull();
    sync.stop();
  });
  it("retains stale data on failure and clears the error after a successful retry", async () => {
    const { sync, read } = await setup();
    sync.start();
    await flush();
    const previous = sync.getSnapshot().snapshot;
    read.mockRejectedValueOnce(new Error("network offline"));
    await sync.refresh();
    expect(sync.getSnapshot().snapshot).toBe(previous);
    expect(sync.getSnapshot().error).toBe("network offline");
    await sync.refresh();
    expect(sync.getSnapshot().error).toBeNull();
    sync.stop();
  });
  it("prevents an older request or an unmounted response from overwriting newer data", async () => {
    const { mock } = await setup();
    const snapshot = await mock.read();
    let resolveOld: ((value: StudentSnapshot) => void) | undefined;
    let resolveNew: ((value: StudentSnapshot) => void) | undefined;
    const read = vi
      .fn<() => Promise<StudentSnapshot>>()
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveOld = resolve;
          }),
      )
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveNew = resolve;
          }),
      );
    const sync = new StudentSync(
      {
        read,
        issue: (input) => mock.issue(input),
        cancel: (input) => mock.cancel(input),
      },
      new SyntheticRealtime(),
      { now: () => new Date() },
      {
        isVisible: () => true,
        isTicketPage: () => true,
        onChange: () => () => {},
      },
    );
    sync.start();
    sync.replaceSource({
      read,
      issue: (input) => mock.issue(input),
      cancel: (input) => mock.cancel(input),
    });
    resolveNew?.({ ...snapshot, queue: { ...snapshot.queue, version: 22 } });
    await flush();
    resolveOld?.(snapshot);
    await flush();
    expect(sync.getSnapshot().snapshot?.queue.version).toBe(22);
    let resolveUnmounted: ((value: StudentSnapshot) => void) | undefined;
    read.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveUnmounted = resolve;
        }),
    );
    const abandoned = sync.refresh();
    sync.stop();
    resolveUnmounted?.({
      ...snapshot,
      queue: { ...snapshot.queue, version: 90 },
    });
    await abandoned;
    expect(sync.getSnapshot().snapshot?.queue.version).toBe(22);
  });
});

describe("server-configured operating boundaries", () => {
  it.each(["15:00", "18:00"])(
    "replaces the initial default boundary with %s and cleans its timer",
    async (closes) => {
      const hour = Number(closes.slice(0, 2));
      const time =
        "2026-12-10T" + String(hour - 1).padStart(2, "0") + ":59:50+08:00";
      const f = await setup(time);
      const initial = await f.mock.read();
      f.read.mockImplementation(async () => ({
        ...initial,
        hours: { timezone: "Asia/Kuala_Lumpur", opens: "09:00", closes },
        queue: {
          ...initial.queue,
          operatingStatus:
            Date.now() >= Date.parse("2026-12-10T" + closes + ":00+08:00")
              ? "closed"
              : "open",
        },
      }));
      f.setTicketPage(false);
      f.sync.start();
      await flush();
      expect(f.read).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(10_029);
      expect(f.read).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(2);
      expect(f.read).toHaveBeenCalledTimes(2);
      expect(f.sync.getSnapshot().snapshot?.queue.operatingStatus).toBe(
        "closed",
      );
      f.sync.stop();
      expect(vi.getTimerCount()).toBe(0);
    },
  );
});
