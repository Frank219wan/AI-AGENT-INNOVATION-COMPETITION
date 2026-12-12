import "server-only";
import type {
  PersonalConsultRequest,
  PersonalConsultResponse,
} from "../../lib/contracts/agents";
import type { ApiError } from "../../lib/contracts/common";
import type { LlmProvider } from "../../lib/llm/provider";
import { configuredServerLlm } from "../../lib/llm/server-config";
import { chargeAgentRequest, recoverActiveTicket } from "../queue/db";
import { consultPersonalAgent } from "./agent";
import { createServerPersonalReadTools } from "./server-read-tools";

type Failure = {
  ok: false;
  code: ApiError["error"]["code"];
  status: number;
  message: string;
  retryAfter?: number;
};

const TICKET_INTENT =
  /\b(ticket|join|queue number|get a number)\b|取号|拿号|领号|排队|要号|号码/i;

export function wantsTicketFromMessage(message: string): boolean {
  return TICKET_INTENT.test(message);
}

function llmOrNull(): { provider: LlmProvider; model: string } | null | "bad" {
  try {
    return configuredServerLlm();
  } catch {
    // Misconfiguration must not break consultation: answer without the model.
    return "bad";
  }
}

/**
 * Personal Agent consultation for one browser. Order matters:
 * 1. charge the 10/minute/browser Agent bucket (fails closed),
 * 2. read public queue data and plan deterministically,
 * 3. only then, optionally, ask the LLM to explain.
 * The private ticket token and browser credential never reach the model, and
 * the result is a proposal only: issuing still needs the human confirmation
 * routes (/api/agent/issue-approval then /api/agent/issue-ticket).
 */
export async function runPersonalConsult(input: {
  request: PersonalConsultRequest;
  browserDigestHex: string;
  locale: "en" | "zh";
  now?: () => Date;
}): Promise<{ ok: true; data: PersonalConsultResponse } | Failure> {
  const now = input.now ?? (() => new Date());
  const { stationId, message } = input.request;

  let charge;
  try {
    charge = await chargeAgentRequest(stationId, input.browserDigestHex);
  } catch {
    return {
      ok: false,
      code: "UPSTREAM_UNAVAILABLE",
      status: 503,
      message: "Agent is unavailable; ordinary ticketing still works",
    };
  }
  if (charge.code === "RATE_LIMITED") {
    return {
      ok: false,
      code: "RATE_LIMITED",
      status: 429,
      message: "Too many Agent requests",
      retryAfter: charge.retryAfter,
    };
  }
  if (charge.code === "NOT_FOUND") {
    return {
      ok: false,
      code: "NOT_FOUND",
      status: 404,
      message: "Station not found",
    };
  }
  if (charge.code !== "OK") {
    return {
      ok: false,
      code: "VALIDATION_ERROR",
      status: 400,
      message: "Invalid Agent request",
    };
  }

  const at = now();
  const tools = createServerPersonalReadTools({ now });
  const llm = llmOrNull();
  let consultation;
  let hasActiveTicket;
  try {
    // Read privately here; only the boolean affects planning, never the model.
    hasActiveTicket =
      (await recoverActiveTicket(input.browserDigestHex)) !== null;
    consultation = await consultPersonalAgent({
      stationId,
      availability: input.request.availability ?? [
        {
          from: at.toISOString(),
          until: new Date(at.getTime() + 12 * 3_600_000).toISOString(),
        },
      ],
      wantsTicket:
        !hasActiveTicket &&
        (input.request.wantsTicket ?? wantsTicketFromMessage(message)),
      now: at,
      readTools: tools,
      question: message,
      locale: input.locale,
      ...(llm && llm !== "bad"
        ? { provider: llm.provider, model: llm.model }
        : {}),
    });
  } catch {
    return {
      ok: false,
      code: "UPSTREAM_UNAVAILABLE",
      status: 503,
      message: "Queue data is unavailable; try again shortly",
    };
  }

  const queue = tools.latestQueue();
  const warnings = [...consultation.warnings];
  if (hasActiveTicket) {
    warnings.push(
      "You already have an active ticket. Open My Ticket to see it; no new ticket is proposed.",
    );
  }
  const proposal =
    consultation.issueProposal && queue
      ? {
          action: "issue_ticket" as const,
          stationId: consultation.issueProposal.parameters.stationId,
          stationName: queue.stationName,
          queueVersion: queue.version,
          operatingDate: queue.operatingDate,
          createdAt: consultation.issueProposal.createdAt,
          expiresAt: consultation.issueProposal.expiresAt,
          requiresHumanConfirmation: true as const,
        }
      : null;
  return {
    ok: true,
    data: {
      reply: consultation.advice,
      warnings,
      estimatedCallAt: consultation.estimatedCallAt,
      estimate: consultation.estimate,
      suggestedWindow: consultation.suggestedWindow,
      proposal,
      hasActiveTicket,
      aiStatus: llm === "bad" ? "unavailable" : consultation.aiStatus,
      queueAsOf: consultation.queueAsOf,
    },
  };
}
