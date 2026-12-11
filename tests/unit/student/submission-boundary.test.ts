import { describe, expect, it, vi } from "vitest";
import { mockQueueReadApi } from "../../../src/lib/mocks/client";
import { loadSharedSeed } from "../../../src/modules/student/adapters/shared";
import { StudentMock } from "../../../src/modules/student/mocks/student-mock";
import { SyntheticAgent } from "../../../src/modules/student/mocks/agent-mock";

function barrier() {
  let release: () => void = () => {
    throw new Error("Barrier not initialized");
  };
  let enter: () => void = () => {
    throw new Error("Barrier not initialized");
  };
  const entered = new Promise<void>((resolve) => {
    enter = resolve;
  });
  const waiting = new Promise<void>((resolve) => {
    release = resolve;
  });
  return {
    entered,
    release,
    async wait() {
      enter();
      await waiting;
    },
  };
}
async function fixture(time = "2026-12-10T14:35:00+08:00") {
  const seed = await loadSharedSeed(mockQueueReadApi);
  let now = Date.parse(time);
  const clock = { now: () => new Date(now) };
  const values = new Map<string, string>();
  let writesFail = false;
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem(key: string, value: string) {
      if (writesFail) throw new Error("quota");
      values.set(key, value);
    },
  };
  const gate = barrier();
  let armed = false;
  let calls = 0;
  const api = new StudentMock({
    seed,
    clock,
    storage,
    delay: async () => {
      if (armed && ++calls === 2) await gate.wait();
    },
  });
  const agent = new SyntheticAgent(api, clock);
  const proposal = (await agent.consult("Get a ticket")).proposal;
  if (!proposal) throw new Error("Missing proposal");
  return {
    seed,
    clock,
    api,
    agent,
    proposal,
    gate,
    storage,
    arm() {
      armed = true;
      calls = 0;
    },
    setTime(iso: string) {
      now = Date.parse(iso);
    },
    failWrites() {
      writesFail = true;
    },
  };
}
describe("Mock submission boundary with explicit asynchronous barriers", () => {
  it("expires a proposal while the final write is blocked, without allocating a ticket", async () => {
    const f = await fixture();
    f.arm();
    const pending = f.agent.confirm(f.proposal.id);
    const assertion = expect(pending).rejects.toMatchObject({
      code: "APPROVAL_EXPIRED",
    });
    await f.gate.entered;
    f.setTime(f.proposal.expiresAt);
    f.gate.release();
    await assertion;
    expect((await f.api.read()).ticket).toBeNull();
    expect((await f.api.read()).queue.waitingCount).toBe(5);
  });
  it("rejects a new conflicting active ticket introduced during the blocked write", async () => {
    const f = await fixture();
    f.arm();
    const pending = f.agent.confirm(f.proposal.id);
    const assertion = expect(pending).rejects.toMatchObject({
      code: "PROPOSAL_CHANGED",
    });
    await f.gate.entered;
    const other = new StudentMock({
      seed: f.seed,
      clock: f.clock,
      storage: f.storage,
    });
    const ticket = await other.issue({
      stationId: f.seed.queue.stationId,
      idempotencyKey: "other-browser-tab-request",
    });
    f.gate.release();
    await assertion;
    const state = await f.api.read();
    expect(state.ticket?.id).toBe(ticket.id);
    expect(state.queue.waitingCount).toBe(6);
  });
  it("joins concurrent confirmation and safely replays the current original ticket", async () => {
    const f = await fixture();
    const spy = vi.spyOn(f.api, "issueApproved");
    f.arm();
    const first = f.agent.confirm(f.proposal.id);
    await f.gate.entered;
    const second = f.agent.confirm(f.proposal.id);
    f.gate.release();
    const [a, b] = await Promise.all([first, second]);
    expect(a.id).toBe(b.id);
    expect(spy).toHaveBeenCalledTimes(1);
    expect((await f.api.read()).queue.waitingCount).toBe(6);
    f.setTime("2026-12-10T17:00:00+08:00");
    const replay = await f.agent.confirm(f.proposal.id);
    expect(replay.id).toBe(a.id);
    expect(replay.status).toBe("expired");
    expect((await f.api.read()).activeTicket).toBeNull();
  });
  it("does not commit a proposal declined while its write is waiting", async () => {
    const f = await fixture();
    f.arm();
    const pending = f.agent.confirm(f.proposal.id);
    const assertion = expect(pending).rejects.toMatchObject({
      code: "APPROVAL_USED",
    });
    await f.gate.entered;
    f.agent.decline(f.proposal.id);
    f.gate.release();
    await assertion;
    expect((await f.api.read()).ticket).toBeNull();
  });
  it("rejects a commit at exactly 17:00 even while its proposal has not expired", async () => {
    const f = await fixture("2026-12-10T16:59:59.900+08:00");
    f.arm();
    const pending = f.agent.confirm(f.proposal.id);
    const assertion = expect(pending).rejects.toMatchObject({
      code: "PROPOSAL_CHANGED",
    });
    await f.gate.entered;
    f.setTime("2026-12-10T17:00:00+08:00");
    f.gate.release();
    await assertion;
    const state = await f.api.read();
    expect(state.ticket).toBeNull();
    expect(state.queue.operatingStatus).toBe("closed");
    expect(state.queue.waitingCount).toBe(0);
  });
  it("keeps canonical proposal fields isolated from the presented copy", async () => {
    const f = await fixture();
    Object.assign(f.proposal, {
      stationId: "00000000-0000-4000-8000-000000009999",
      action: "other_action",
    });
    const ticket = await f.agent.confirm(f.proposal.id);
    expect(ticket.status).toBe("waiting");
    expect((await f.api.read()).queue.stationId).toBe(f.seed.queue.stationId);
  });
  it("preserves cancellation and day rollover after a formerly healthy journal stops accepting writes", async () => {
    const f = await fixture();
    const ticket = await f.api.issue({
      stationId: f.seed.queue.stationId,
      idempotencyKey: "healthy-journal-first-issue",
    });
    f.failWrites();
    const cancelled = await f.api.cancel({
      ticketId: ticket.id,
      expectedVersion: ticket.version,
    });
    expect((await f.api.read()).ticket).toEqual(cancelled);
    f.setTime("2026-12-11T14:00:00+08:00");
    const next = await f.api.issue({
      stationId: f.seed.queue.stationId,
      idempotencyKey: "memory-journal-next-day",
    });
    expect(next.displayNumber).toBe("A001");
    expect((await f.api.read()).ticket).toEqual(next);
    expect((await f.api.read()).persistenceAvailable).toBe(false);
  });
});
