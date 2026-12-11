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
      remaining <= estimate.minutes + 2
        ? " There may not be enough time before 5:00 PM. Unfinished tickets expire at closing; consider the next opening day. No place is reserved."
        : " Allow extra time: this estimate does not include travel or your own service.";
    if (queue.operatingStatus === "closed")
      return {
        text: "The station is closed. Ticketing is available daily from 2:00 PM to 5:00 PM (Kuala Lumpur time). You can return during the next opening period; I cannot reserve a future ticket.",
      };
    if (queue.operatingStatus === "paused")
      return {
        text: "New tickets are temporarily paused. Existing tickets remain readable. Please check the station status again before joining.",
      };
    if (/ticket|join.*queue/i.test(message)) {
      if (snapshot.activeTicket)
        return {
          text: `You already have active ticket ${snapshot.activeTicket.displayNumber}. Open My Ticket to see its actual status. I haven’t issued another ticket.`,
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
        expiresAt: new Date(this.clock.now().getTime() + 120_000).toISOString(),
      };
      this.proposals.set(proposal.id, { proposal, state: "pending" });
      return {
        text: `I can help you join today’s queue. About ${estimate.minutes} minutes until a new ticket is called, based on an assumed 2 minutes per person and remaining current service.${risk} Review the proposal below. Nothing happens until you confirm.`,
        proposal: structuredClone(proposal),
      };
    }
    const time = message.match(/(\d{1,2}):(\d{2})\s*(AM|PM)?/i);
    if (time) {
      let hour = Number(time[1]);
      const minute = Number(time[2]);
      const period = time[3]?.toUpperCase();
      if (period === "PM" && hour < 12) hour += 12;
      if (period === "AM" && hour === 12) hour = 0;
      const available = hour * 60 + minute;
      if (minute > 59 || hour > 23)
        return {
          text: "Please enter a valid availability time, such as 3:30 PM.",
        };
      if (available >= 1020)
        return {
          text: "Your class ends after ticketing closes at 5:00 PM. Consider another day between 2:00 PM and 5:00 PM. I cannot reserve a place or promise parcel readiness.",
        };
      return {
        text: `After class, check the live queue again before travelling. ${time[0]} ${available < 840 ? "is before opening; ticketing begins at 2:00 PM" : "is within opening hours"}. Today’s synthetic estimate is about ${estimate.minutes} minutes. Future queues may change; this is not a reservation.${risk}`,
      };
    }
    return {
      text: `There are ${queue.waitingCount} people waiting; ${queue.currentlyCalled ? `ticket ${queue.currentlyCalled} is being called` : "nobody is currently called"}. The estimated time to a new call is about ${estimate.minutes} minutes (0 measured samples; assumed 2 minutes per person plus remaining current service).${risk} A queue ticket does not confirm that your parcel is ready.`,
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
