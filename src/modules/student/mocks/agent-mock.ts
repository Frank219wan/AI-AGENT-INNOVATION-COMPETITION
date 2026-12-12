import {
  StudentError,
  type Clock,
  type StudentApi,
  type StudentAgentClient,
  type StudentTicket,
  type TicketProposal,
  type AgentReply,
  type StudentSnapshot,
} from "../types";
import type { MockApprovalIssuer } from "./student-mock";
import { stationMinutes } from "../utilities/time";
import { translate } from "../i18n/core";
import type { Translate } from "../i18n/types";

type ProposalState =
  "pending" | "executing" | "consumed" | "declined" | "superseded";

// Deterministic conversation/demo state only. No LLM, tool executor, secure
// approval handle, cookie, or authentication mechanism is implemented here.
export class SyntheticAgent implements StudentAgentClient {
  private proposals = new Map<
    string,
    {
      proposal: TicketProposal;
      state: ProposalState;
      inFlight?: Promise<StudentTicket>;
    }
  >();
  constructor(
    private readonly api: StudentApi & MockApprovalIssuer,
    private readonly clock: Clock,
    private readonly unavailable = false,
    private readonly delay: () => Promise<void> = () => Promise.resolve(),
  ) {}
  async consult(message: string): Promise<AgentReply> {
    const locale = /[\u3400-\u9fff]/.test(message) ? "zh-CN" : "en";
    const say: Translate = (key, values) => translate(locale, key, values);
    await this.delay();
    if (this.unavailable)
      throw new StudentError(
        "AGENT_UNAVAILABLE",
        "The demo assistant is unavailable. You can still get a ticket from Home.",
      );
    const snapshot = await this.api.read();
    const { queue, estimate } = snapshot;
    const remaining = 1020 - stationMinutes(this.clock.now());
    const risk =
      remaining <= estimate.minutes + 2 ? say("mock.risk") : say("mock.extra");
    if (queue.operatingStatus === "closed")
      return {
        text: say("mock.closed"),
      };
    if (queue.operatingStatus === "paused")
      return {
        text: say("mock.paused"),
      };
    if (/ticket|join.*queue|取号|加入.*[队排]/i.test(message)) {
      if (snapshot.activeTicket)
        return {
          text: say("mock.active", {
            number: snapshot.activeTicket.displayNumber,
          }),
        };
      for (const entry of this.proposals.values())
        if (entry.state === "pending") entry.state = "superseded";
      const proposal: TicketProposal = {
        id: `synthetic-proposal-${crypto.randomUUID()}`,
        action: "issue_ticket",
        stationId: queue.stationId,
        stationName: queue.stationName,
        queueVersion: queue.version,
        operatingDate: queue.operatingDate,
        createdAt: this.clock.now().toISOString(),
        expiresAt: new Date(this.clock.now().getTime() + 120_000).toISOString(),
        requiresHumanConfirmation: true,
      };
      this.proposals.set(proposal.id, { proposal, state: "pending" });
      return {
        text: say("mock.proposal", { minutes: estimate.minutes, risk }),
        proposal: structuredClone(proposal),
      };
    }
    const time = message.match(/(\d{1,2}):(\d{2})\s*(AM|PM)?/i);
    if (time) {
      let hour = Number(time[1]);
      const minute = Number(time[2]);
      const period = time[3]?.toUpperCase();
      if (!period && /下午|中午|晚上/.test(message) && hour < 12) hour += 12;
      if (!period && /上午|早上/.test(message) && hour === 12) hour = 0;
      if (period === "PM" && hour < 12) hour += 12;
      if (period === "AM" && hour === 12) hour = 0;
      const available = hour * 60 + minute;
      if (minute > 59 || hour > 23)
        return {
          text: say("mock.invalidTime"),
        };
      if (available >= 1020)
        return {
          text: say("mock.late"),
        };
      return {
        text: say("mock.time", {
          time:
            locale === "zh-CN"
              ? `${hour.toString().padStart(2, "0")}:${minute.toString().padStart(2, "0")}`
              : time[0],
          opening: say(available < 840 ? "mock.before" : "mock.within"),
          minutes: estimate.minutes,
          risk,
        }),
      };
    }
    return {
      text: say("mock.queue", {
        count: queue.waitingCount,
        serving: queue.currentlyCalled
          ? say("mock.serving", { number: queue.currentlyCalled })
          : say("mock.noServing"),
        minutes: estimate.minutes,
        risk,
      }),
    };
  }
  decline(id: string) {
    const entry = this.proposals.get(id);
    if (entry && (entry.state === "pending" || entry.state === "executing"))
      entry.state = "declined";
  }
  async confirm(id: string) {
    const entry = this.proposals.get(id);
    if (!entry || entry.state === "declined" || entry.state === "superseded")
      throw new StudentError(
        "APPROVAL_USED",
        "This proposal is no longer available. Ask for a new proposal.",
      );
    if (entry.inFlight) return entry.inFlight;
    if (entry.state !== "consumed") entry.state = "executing";
    const validate = (snapshot: StudentSnapshot) => {
      if (entry.state !== "executing")
        throw new StudentError(
          "APPROVAL_USED",
          "This proposal is no longer pending. Ask for a fresh proposal.",
        );
      if (
        this.clock.now().getTime() >=
        new Date(entry.proposal.expiresAt).getTime()
      )
        throw new StudentError(
          "APPROVAL_EXPIRED",
          "This proposal expired while refreshing. Review a fresh proposal before continuing.",
        );
      if (
        snapshot.queue.stationId !== entry.proposal.stationId ||
        snapshot.queue.version !== entry.proposal.queueVersion ||
        snapshot.queue.operatingDate !== entry.proposal.operatingDate
      ) {
        entry.state = "superseded";
        throw new StudentError(
          "PROPOSAL_CHANGED",
          "The queue or operating day changed. Review a new proposal before confirming.",
        );
      }
      if (
        snapshot.queue.operatingStatus !== "open" ||
        snapshot.activeTicket ||
        entry.proposal.action !== "issue_ticket"
      )
        throw new StudentError(
          "PROPOSAL_CHANGED",
          "Ticketing or your active ticket changed. Review a new proposal.",
        );
    };
    entry.inFlight = (async () => {
      await this.api.read();
      return this.api.issueApproved(
        {
          stationId: entry.proposal.stationId,
          idempotencyKey: `student-demo-agent-${id}`,
        },
        {
          validate,
          consume: () => {
            entry.state = "consumed";
          },
        },
      );
    })()
      .then((ticket) => {
        entry.state = "consumed";
        return ticket;
      })
      .catch((error) => {
        if (entry.state === "executing") entry.state = "pending";
        throw error;
      })
      .finally(() => {
        entry.inFlight = undefined;
      });
    return entry.inFlight;
  }
}
