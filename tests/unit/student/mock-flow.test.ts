import { describe, expect, it, vi } from "vitest";
import { createStudentRuntime } from "../../../src/modules/student/services/runtime";
import { mockQueueReadApi } from "../../../src/lib/mocks/client";
import { loadSharedSeed } from "../../../src/modules/student/adapters/shared";
import {
  StudentMock,
  type DemoScenario,
} from "../../../src/modules/student/mocks/student-mock";
import { SyntheticAgent } from "../../../src/modules/student/mocks/agent-mock";
import type {
  Clock,
  SyntheticStorage,
} from "../../../src/modules/student/types";

class TestClock implements Clock {
  constructor(private iso = "2026-12-10T14:35:00+08:00") {}
  now() {
    return new Date(this.iso);
  }
  set(iso: string) {
    this.iso = iso;
  }
}
class MemoryStorage implements SyntheticStorage {
  values = new Map<string, string>();
  getItem(key: string) {
    return this.values.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    this.values.set(key, value);
  }
}
async function demo(
  scenario: DemoScenario = "home",
  clock = new TestClock(),
  storage = new MemoryStorage(),
) {
  const seed = await loadSharedSeed(mockQueueReadApi);
  const api = new StudentMock({ seed, clock, storage, scenario });
  const issue = async (key = "student-test-request-0001") =>
    api.issue({
      stationId: (await api.read()).queue.stationId,
      idempotencyKey: key,
    });
  return { api, clock, storage, seed, issue };
}

describe("M3 synthetic ticket flows", () => {
  it("keeps a failed issuance retry safe with the same request key", async () => {
    const { api, issue } = await demo("issue-error");
    await expect(issue()).rejects.toMatchObject({ code: "NETWORK" });
    expect((await api.read()).ticket).toBeNull();
    expect((await issue()).displayNumber).toBe("A024");
    expect((await api.read()).queue.waitingCount).toBe(6);
  });
  it("never instantiates the synthetic runtime or write adapter in production", async () => {
    const { seed, clock } = await demo();
    vi.stubEnv("NODE_ENV", "production");
    try {
      expect(() => new StudentMock({ seed, clock })).toThrow(
        "disabled in production",
      );
      await expect(createStudentRuntime()).rejects.toThrow(
        "only in local development",
      );
    } finally {
      vi.unstubAllEnvs();
    }
  });
  it("issues one ticket under simultaneous independent clicks, excludes called from peopleAhead, and replays the key", async () => {
    const { api } = await demo();
    const before = await api.read();
    const [first, duplicate, another] = await Promise.all([
      api.issue({
        stationId: before.queue.stationId,
        idempotencyKey: "student-parallel-click-01",
      }),
      api.issue({
        stationId: before.queue.stationId,
        idempotencyKey: "student-parallel-click-01",
      }),
      api.issue({
        stationId: before.queue.stationId,
        idempotencyKey: "student-parallel-click-02",
      }),
    ]);
    expect(first.id).toBe(duplicate.id);
    expect(first.id).toBe(another.id);
    expect(first.peopleAhead).toBe(before.queue.waitingCount);
    expect((await api.read()).queue.waitingCount).toBe(
      before.queue.waitingCount + 1,
    );
  });
  it.each(["2026-12-10T13:59:59+08:00", "2026-12-10T17:00:00+08:00"])(
    "rejects issuance outside hours: %s",
    async (time) => {
      const { issue } = await demo("home", new TestClock(time));
      await expect(issue()).rejects.toMatchObject({ code: "STATION_CLOSED" });
    },
  );
  it.each(["2026-12-10T14:00:00+08:00", "2026-12-10T16:59:59+08:00"])(
    "allows issuance at the valid boundary: %s",
    async (time) => {
      const { issue } = await demo("home", new TestClock(time));
      expect((await issue()).status).toBe("waiting");
    },
  );
  it("rejects issuance while paused", async () => {
    const { issue } = await demo("paused");
    await expect(issue()).rejects.toMatchObject({ code: "ISSUANCE_PAUSED" });
  });
  it("recovers the same synthetic ticket after a fresh client instance", async () => {
    const { api, issue, seed, clock, storage } = await demo();
    const ticket = await issue();
    const restored = new StudentMock({ seed, clock, storage });
    expect((await restored.read()).activeTicket?.id).toBe(ticket.id);
    expect((await api.read()).activeTicket?.id).toBe(ticket.id);
  });
  it("cancels waiting tickets and replays their current terminal state", async () => {
    const { api, issue } = await demo();
    const ticket = await issue();
    const cancelled = await api.cancel({
      ticketId: ticket.id,
      expectedVersion: ticket.version,
    });
    expect(cancelled.status).toBe("cancelled");
    expect((await api.read()).activeTicket).toBeNull();
    expect((await issue()).status).toBe("cancelled");
    expect((await issue("student-fresh-after-cancel")).id).not.toBe(ticket.id);
  });
  it.each([
    "called",
    "completed",
    "skipped",
    "cancelled",
    "expired",
  ] satisfies DemoScenario[])(
    "does not cancel %s tickets",
    async (scenario) => {
      const { api } = await demo(scenario);
      const ticket = (await api.read()).ticket;
      if (!ticket) throw new Error("Missing scenario ticket");
      await expect(
        api.cancel({ ticketId: ticket.id, expectedVersion: ticket.version }),
      ).rejects.toMatchObject({ code: "CONFLICT" });
    },
  );
  it("refetches an actual changed version after a cancellation conflict", async () => {
    const { api } = await demo("conflict");
    const ticket = (await api.read()).ticket;
    if (!ticket) throw new Error("Missing scenario ticket");
    await expect(
      api.cancel({ ticketId: ticket.id, expectedVersion: ticket.version }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    const refreshed = (await api.read()).ticket;
    expect(refreshed?.version).toBeGreaterThan(ticket.version);
    expect(refreshed?.peopleAhead).toBe(0);
    expect(refreshed?.status).toBe("waiting");
  });
  it.each(["waiting", "called"] satisfies DemoScenario[])(
    "expires %s once at 17:00 with no active public queue",
    async (scenario) => {
      const { api, clock } = await demo(scenario);
      clock.set("2026-12-10T17:00:00+08:00");
      const first = await api.read();
      const second = await api.read();
      expect(first.ticket?.status).toBe("expired");
      expect(first.activeTicket).toBeNull();
      expect(first.queue.waitingCount).toBe(0);
      expect(first.queue.currentlyCalled).toBeNull();
      expect(second.ticket?.version).toBe(first.ticket?.version);
      expect(second.queue.version).toBe(first.queue.version);
    },
  );
  it.each(["completed", "cancelled", "skipped"] satisfies DemoScenario[])(
    "preserves %s at closing",
    async (scenario) => {
      const { api, clock } = await demo(scenario);
      clock.set("2026-12-10T17:00:00+08:00");
      expect((await api.read()).ticket?.status).toBe(scenario);
    },
  );
  it("does not recover yesterday as active, returns historical replay, and starts the next day at A001", async () => {
    const { api, clock, issue } = await demo();
    const ticket = await issue();
    clock.set("2026-12-11T14:00:00+08:00");
    const snapshot = await api.read();
    expect(snapshot.activeTicket).toBeNull();
    expect(snapshot.ticket?.status).toBe("expired");
    expect((await issue()).id).toBe(ticket.id);
    expect((await issue()).status).toBe("expired");
    const next = await issue("student-next-operating-day");
    expect(next.displayNumber).toBe("A001");
    expect(next.peopleAhead).toBe(0);
  });
  it("recovers after a synthetic network failure without losing a ticket", async () => {
    const { api, seed } = await demo("network-error");
    const issued = await api.issue({
      stationId: seed.queue.stationId,
      idempotencyKey: "network-recovery-ticket",
    });
    await expect(api.read()).rejects.toMatchObject({ code: "NETWORK" });
    const recovered = await api.read();
    expect(recovered.ticket).toEqual(issued);
    expect(recovered.activeTicket?.id).toBe(issued.id);
  });
  it("handles denied storage explicitly without crashing", async () => {
    const { clock, seed } = await demo();
    const denied: SyntheticStorage = {
      getItem() {
        throw new Error("denied");
      },
      setItem() {
        throw new Error("denied");
      },
    };
    const api = new StudentMock({ clock, seed, storage: denied });
    expect((await api.read()).persistenceAvailable).toBe(false);
  });
});

describe("M3 synthetic Agent confirmation boundary", () => {
  it("does not reuse a previous conversation's issuance key after cancellation and refresh", async () => {
    const { api, clock } = await demo();
    const firstAgent = new SyntheticAgent(api, clock);
    const first = await firstAgent.consult("Get a ticket");
    if (!first.proposal) throw new Error("Missing proposal");
    const oldTicket = await firstAgent.confirm(first.proposal.id);
    await api.cancel({
      ticketId: oldTicket.id,
      expectedVersion: oldTicket.version,
    });
    const nextAgent = new SyntheticAgent(api, clock);
    const next = await nextAgent.consult("Get a ticket");
    if (!next.proposal) throw new Error("Missing proposal");
    expect(next.proposal.id).not.toBe(first.proposal.id);
    const ticket = await nextAgent.confirm(next.proposal.id);
    expect(ticket.id).not.toBe(oldTicket.id);
    expect(ticket.displayNumber).toBe("A025");
    expect(ticket.status).toBe("waiting");
  });
  it("rechecks proposal expiry after an asynchronous authoritative read", async () => {
    const { api, clock } = await demo();
    const read = vi.fn(() => api.read());
    const agent = new SyntheticAgent(
      {
        read,
        issueApproved: (input, approval) => api.issueApproved(input, approval),
        issue: (input) => api.issue(input),
        cancel: (input) => api.cancel(input),
      },
      clock,
    );
    const { proposal } = await agent.consult("Get a ticket");
    if (!proposal) throw new Error("Missing proposal");
    read.mockImplementationOnce(async () => {
      clock.set("2026-12-10T14:37:00+08:00");
      return api.read();
    });
    await expect(agent.confirm(proposal.id)).rejects.toMatchObject({
      code: "APPROVAL_EXPIRED",
    });
    expect((await api.read()).ticket).toBeNull();
  });
  it("consults and proposes without issuing; only confirmation executes and duplicates cannot consume twice", async () => {
    const { api, clock } = await demo();
    const agent = new SyntheticAgent(api, clock);
    expect((await agent.consult("How long is the queue?")).text).toContain(
      "0 measured samples",
    );
    const { proposal } = await agent.consult("Can I get a ticket now?");
    if (!proposal) throw new Error("Missing proposal");
    expect((await api.read()).ticket).toBeNull();
    const result = await agent.confirm(proposal.id);
    expect(result.status).toBe("waiting");
    expect((await api.read()).activeTicket?.id).toBe(result.id);
    const replay = await agent.confirm(proposal.id);
    expect(replay.id).toBe(result.id);
    expect((await api.read()).queue.waitingCount).toBe(6);
  });
  it("declines without issuing", async () => {
    const { api, clock } = await demo();
    const agent = new SyntheticAgent(api, clock);
    const { proposal } = await agent.consult("Get a ticket");
    if (!proposal) throw new Error("Missing proposal");
    agent.decline(proposal.id);
    await expect(agent.confirm(proposal.id)).rejects.toMatchObject({
      code: "APPROVAL_USED",
    });
    expect((await api.read()).ticket).toBeNull();
  });
  it("expires approval at exactly 120 seconds", async () => {
    const { api, clock } = await demo();
    const agent = new SyntheticAgent(api, clock);
    const { proposal } = await agent.consult("Get a ticket");
    if (!proposal) throw new Error("Missing proposal");
    clock.set("2026-12-10T14:37:00+08:00");
    await expect(agent.confirm(proposal.id)).rejects.toMatchObject({
      code: "APPROVAL_EXPIRED",
    });
    expect((await api.read()).ticket).toBeNull();
  });
  it("requires a fresh confirmation after the queue changes", async () => {
    const { api, clock, issue } = await demo();
    const agent = new SyntheticAgent(api, clock);
    const { proposal } = await agent.consult("Get a ticket");
    if (!proposal) throw new Error("Missing proposal");
    await issue("student-independent-issuance");
    await expect(agent.confirm(proposal.id)).rejects.toMatchObject({
      code: "PROPOSAL_CHANGED",
    });
  });
  it("supersedes old proposals rather than broadening their action", async () => {
    const { api, clock } = await demo();
    const agent = new SyntheticAgent(api, clock);
    const first = await agent.consult("Get a ticket");
    await agent.consult("Can I get a ticket now?");
    if (!first.proposal) throw new Error("Missing proposal");
    await expect(agent.confirm(first.proposal.id)).rejects.toMatchObject({
      code: "APPROVAL_USED",
    });
    expect((await api.read()).ticket).toBeNull();
  });
  it("leaves ordinary ticketing usable during an Agent outage", async () => {
    const { api, clock, issue } = await demo();
    const agent = new SyntheticAgent(api, clock, true);
    await expect(agent.consult("Hello")).rejects.toMatchObject({
      code: "AGENT_UNAVAILABLE",
    });
    expect((await issue()).status).toBe("waiting");
  });
  it("warns about closing, handles class availability, and never offers reservations", async () => {
    const { api, clock } = await demo(
      "late",
      new TestClock("2026-12-10T16:58:00+08:00"),
    );
    const agent = new SyntheticAgent(api, clock);
    expect((await agent.consult("Will I have enough time?")).text).toContain(
      "not be enough time",
    );
    expect((await agent.consult("I have class until 3:30 PM.")).text).toContain(
      "within opening hours",
    );
    clock.set("2026-12-10T17:00:00+08:00");
    const reply = await agent.consult("Get a ticket");
    expect(reply.proposal).toBeUndefined();
    expect(reply.text).toContain("cannot reserve");
  });
});
