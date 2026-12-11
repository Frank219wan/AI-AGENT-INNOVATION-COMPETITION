import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { subscribeQueueUpdates } from "../../src/lib/realtime/queue-updates";

function fakeClient() {
  const state: {
    onChange?: (payload: { new?: Record<string, unknown> }) => void;
    onStatus?: (status: string) => void;
    filter?: unknown;
    removed: boolean;
  } = { removed: false };
  const channel = {
    on(_type: string, filter: unknown, cb: typeof state.onChange) {
      state.filter = filter;
      state.onChange = cb;
      return channel;
    },
    subscribe(cb: typeof state.onStatus) {
      state.onStatus = cb;
      return channel;
    },
  };
  const client = {
    channel: vi.fn(() => channel),
    removeChannel: vi.fn(async () => {
      state.removed = true;
      return "ok";
    }),
  };
  return { client, state };
}

function fakeDoc() {
  const listeners = new Set<() => void>();
  return {
    visibilityState: "visible" as DocumentVisibilityState,
    addEventListener: (_: string, fn: () => void) => listeners.add(fn),
    removeEventListener: (_: string, fn: () => void) => listeners.delete(fn),
    fire: () => listeners.forEach((fn) => fn()),
    listeners,
  };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("subscribeQueueUpdates", () => {
  it("subscribes to the public version table and refetches on hints", () => {
    const { client, state } = fakeClient();
    const doc = fakeDoc();
    const refetch = vi.fn();
    const stop = subscribeQueueUpdates({
      refetch,
      client: client as never,
      doc: doc as never,
    });
    expect(state.filter).toEqual({
      event: "*",
      schema: "public",
      table: "station_realtime",
    });
    state.onStatus?.("SUBSCRIBED");
    expect(refetch).toHaveBeenLastCalledWith("subscribed");
    state.onChange?.({ new: { version: 5 } });
    state.onChange?.({ new: { version: 5 } }); // duplicate delivery ignored
    state.onChange?.({ new: { version: 6 } });
    expect(refetch.mock.calls.filter(([r]) => r === "version")).toHaveLength(2);
    doc.fire();
    expect(refetch).toHaveBeenLastCalledWith("visible");
    stop();
    expect(state.removed).toBe(true);
    expect(doc.listeners.size).toBe(0);
  });

  it("polls every 10 seconds while disconnected and visible, and refetches on reconnect", () => {
    const { client, state } = fakeClient();
    const doc = fakeDoc();
    const refetch = vi.fn();
    const connection = vi.fn();
    const stop = subscribeQueueUpdates({
      refetch,
      onConnectionChange: connection,
      client: client as never,
      doc: doc as never,
    });
    vi.advanceTimersByTime(10_000);
    expect(refetch).toHaveBeenLastCalledWith("poll");
    state.onStatus?.("SUBSCRIBED");
    refetch.mockClear();
    vi.advanceTimersByTime(30_000);
    expect(refetch).not.toHaveBeenCalled();

    state.onStatus?.("CHANNEL_ERROR");
    expect(connection).toHaveBeenLastCalledWith(false);
    vi.advanceTimersByTime(10_000);
    expect(refetch).toHaveBeenCalledTimes(1);
    doc.visibilityState = "hidden";
    vi.advanceTimersByTime(20_000);
    expect(refetch).toHaveBeenCalledTimes(1);

    state.onStatus?.("SUBSCRIBED");
    expect(refetch).toHaveBeenLastCalledWith("reconnected");
    stop();
  });
});
