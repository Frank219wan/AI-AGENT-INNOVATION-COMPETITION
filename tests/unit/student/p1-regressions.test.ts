import { afterEach, describe, expect, it, vi } from "vitest";
import { mockQueueReadApi } from "../../../src/lib/mocks/client";
import { loadSharedSeed } from "../../../src/modules/student/adapters/shared";
import { StudentMock } from "../../../src/modules/student/mocks/student-mock";
import { SyntheticAgent } from "../../../src/modules/student/mocks/agent-mock";
import {
  StudentSync,
  SyntheticRealtime,
} from "../../../src/modules/student/services/realtime";

class Clock {
  ms = Date.parse("2026-12-10T14:35:00+08:00");
  now() {
    return new Date(this.ms);
  }
}
class Journal {
  values = new Map<string, string>();
  rejectWrites = false;
  getItem(key: string) {
    return this.values.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    if (this.rejectWrites) throw new Error("quota");
    this.values.set(key, value);
  }
}
afterEach(() => vi.useRealTimers());
describe("Phase 1C reproduced P1 regressions", () => {
  it("P1-1 retains the actual issued and cancelled ticket when reads work but writes fail", async () => {
    const seed = await loadSharedSeed(mockQueueReadApi);
    const clock = new Clock();
    const storage = new Journal();
    const api = new StudentMock({ seed, clock, storage });
    await api.read();
    storage.rejectWrites = true;
    const issued = await api.issue({
      stationId: seed.queue.stationId,
      idempotencyKey: "regression-quota-request",
    });
    const after = await api.read();
    expect(after.ticket).toEqual(issued);
    expect(after.persistenceAvailable).toBe(false);
    const cancelled = await api.cancel({
      ticketId: issued.id,
      expectedVersion: issued.version,
    });
    expect((await api.read()).ticket).toEqual(cancelled);
    expect((await api.read()).activeTicket).toBeNull();
  });
  it("P1-2 rejects expiry during the last asynchronous issue wait", async () => {
    const seed = await loadSharedSeed(mockQueueReadApi);
    const clock = new Clock();
    let armed = false;
    let calls = 0;
    const api = new StudentMock({
      seed,
      clock,
      storage: new Journal(),
      delay: async () => {
        if (armed && ++calls === 2) clock.ms += 200;
      },
    });
    const agent = new SyntheticAgent(api, clock);
    const { proposal } = await agent.consult("Get a ticket");
    if (!proposal) throw new Error("Missing proposal");
    clock.ms = Date.parse(proposal.expiresAt) - 100;
    armed = true;
    await expect(agent.confirm(proposal.id)).rejects.toMatchObject({
      code: "APPROVAL_EXPIRED",
    });
    expect((await api.read()).ticket).toBeNull();
  });
  it("P1-2 rejects a changed queue during the last asynchronous issue wait", async () => {
    const seed = await loadSharedSeed(mockQueueReadApi);
    const clock = new Clock();
    const storage = new Journal();
    let armed = false;
    let calls = 0;
    const api = new StudentMock({
      seed,
      clock,
      storage,
      delay: async () => {
        if (armed && ++calls === 2) {
          const other = new StudentMock({ seed, clock, storage });
          const ticket = await other.issue({
            stationId: seed.queue.stationId,
            idempotencyKey: "regression-interleaved-issue",
          });
          await other.cancel({
            ticketId: ticket.id,
            expectedVersion: ticket.version,
          });
        }
      },
    });
    const agent = new SyntheticAgent(api, clock);
    const { proposal } = await agent.consult("Get a ticket");
    if (!proposal) throw new Error("Missing proposal");
    armed = true;
    await expect(agent.confirm(proposal.id)).rejects.toMatchObject({
      code: "PROPOSAL_CHANGED",
    });
    expect((await api.read()).activeTicket).toBeNull();
  });
  it("P1-3 displays a slow read despite repeated ten-second polling", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-10T14:35:00+08:00"));
    const clock = { now: () => new Date() };
    const seed = await loadSharedSeed(mockQueueReadApi);
    const mock = new StudentMock({ seed, clock });
    const snapshot = await mock.read();
    const read = vi.fn(
      () =>
        new Promise<typeof snapshot>((resolve) =>
          setTimeout(() => resolve(snapshot), 15_000),
        ),
    );
    const realtime = new SyntheticRealtime();
    const sync = new StudentSync(
      {
        read,
        issue: (input) => mock.issue(input),
        cancel: (input) => mock.cancel(input),
      },
      realtime,
      clock,
      {
        isVisible: () => true,
        isTicketPage: () => true,
        onChange: () => () => {},
      },
    );
    try {
      sync.start();
      realtime.emit({ kind: "connection", connected: false });
      await vi.advanceTimersByTimeAsync(15_001);
      expect(sync.getSnapshot().snapshot).toEqual(snapshot);
      expect(read).toHaveBeenCalledTimes(2);
    } finally {
      sync.stop();
    }
  });
});
