import { z } from "zod";
import {
  personalConsultRequestSchema,
  personalConsultResponseSchema,
} from "@/lib/contracts/agents";
import { apiErrorSchema } from "@/lib/contracts/common";
import {
  approvalHandleSchema,
  issueApprovalRequestSchema,
} from "@/lib/contracts/approvals";
import { translateMessage } from "@/lib/i18n/translate";
import { formatTime, translate } from "../i18n/core";
import { isOpen, stationDate } from "../utilities/time";
import { subscribeQueueUpdates } from "@/lib/realtime/queue-updates";
import { LiveStudentApi } from "./live-api";
import { StudentSync, type StudentRealtime } from "./realtime";
import {
  StudentError,
  type StudentRuntime,
  type TicketProposal,
  type StudentTicket,
  isActive,
} from "../types";

export function createLiveRuntime(): StudentRuntime {
  // Fragment credentials never reach the page request/referrer. Remove before
  // fetching, retaining only in the HTTP adapter's private memory.
  const fragment = new URLSearchParams(window.location.hash.slice(1));
  const privateToken = fragment.has("ticket")
    ? fragment.get("ticket")!
    : undefined;
  if (fragment.has("ticket"))
    window.history.replaceState(
      null,
      "",
      window.location.pathname + window.location.search,
    );
  let journal: Storage | null = null;
  try {
    journal = window.sessionStorage;
  } catch {
    /* Writes fail closed; public reads remain usable. */
  }
  const api = new LiveStudentApi({
    fetch: window.fetch.bind(window),
    journal,
    origin: window.location.origin,
    privateToken,
  });
  const clock = { now: () => new Date() };
  const events: StudentRealtime = {
    subscribe(listener) {
      listener({ kind: "connection", connected: false });
      const online = () => listener({ kind: "hint", version: 0 });
      window.addEventListener("online", online);
      // Supabase Realtime version hints (public station_realtime mirror only).
      // StudentSync already refetches on connect, visibility and its own 10 s
      // poll, so only a version change needs a hint here.
      let stopRealtime = () => {};
      try {
        stopRealtime = subscribeQueueUpdates({
          refetch: (reason) => {
            if (reason === "version") online();
          },
          onConnectionChange: (connected) =>
            listener({ kind: "connection", connected }),
        });
      } catch {
        /* Public Supabase config missing: HTTP polling only. */
      }
      return () => {
        stopRealtime();
        window.removeEventListener("online", online);
      };
    },
  };
  const sync = new StudentSync(api, events, clock, {
    isVisible: () => document.visibilityState === "visible",
    isTicketPage: () => window.location.pathname === "/student/ticket",
    onChange(callback) {
      document.addEventListener("visibilitychange", callback);
      return () => document.removeEventListener("visibilitychange", callback);
    },
  });
  const fetcher = window.fetch.bind(window);
  let sessionReady: Promise<void> | null = null;
  let consultRetryAt = 0;
  const proposals = new Map<
    string,
    {
      proposal: TicketProposal;
      state: "pending" | "executing" | "declined" | "consumed";
      inFlight?: Promise<StudentTicket>;
    }
  >();
  const errorMessage = (code: string) => {
    switch (code) {
      case "APPROVAL_EXPIRED":
        return "This approval expired. Ask for a fresh proposal.";
      case "APPROVAL_USED":
        return "This approval was already used. Recover your ticket before trying again.";
      case "APPROVAL_REQUIRED":
        return "Server approval is required before Agent ticketing.";
      case "CONFLICT":
        return "Your ticket or queue changed. Refresh and ask for a new proposal.";
      case "STATION_CLOSED":
        return "The station is closed. Ask again during opening hours.";
      case "ISSUANCE_PAUSED":
        return "New tickets are paused. Ask again when issuance resumes.";
      case "UNAUTHENTICATED":
        return "Browser session is unavailable. Refresh and try again.";
      case "FORBIDDEN":
        return "This request was not authorized. Reload the student page.";
      case "VALIDATION_ERROR":
        return "The request was rejected. Review your message or proposal.";
      default:
        return "Personal Agent service is unavailable. Ordinary ticketing still works.";
    }
  };
  async function post<T>(
    path: string,
    schema: z.ZodType<T>,
    body?: object,
    timeoutMs = 50_000,
  ): Promise<T> {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetcher(path, {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        referrerPolicy: "no-referrer",
        headers: body ? { "Content-Type": "application/json" } : undefined,
        body: body ? JSON.stringify(body) : undefined,
        signal: controller.signal,
      });
      const payload: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        const parsed = apiErrorSchema.safeParse(payload);
        const code = parsed.success
          ? parsed.data.error.code
          : "UPSTREAM_UNAVAILABLE";
        const reason = parsed.success
          ? parsed.data.error.details?.reason
          : undefined;
        const retry = response.headers.get("Retry-After");
        const seconds =
          retry && /^\d+$/.test(retry)
            ? Number(retry)
            : retry
              ? Math.max(0, (Date.parse(retry) - Date.now()) / 1000)
              : 0;
        const retryAt =
          seconds > 0 && Number.isFinite(seconds)
            ? Date.now() + Math.min(seconds, 86400) * 1000
            : undefined;
        if (path === "/api/agent/consult" && code === "RATE_LIMITED")
          consultRetryAt = retryAt ?? 0;
        if (code === "UNAUTHENTICATED") sessionReady = null;
        throw new StudentError(
          reason === "APPROVAL_USED" ? "APPROVAL_USED" : code,
          code === "RATE_LIMITED"
            ? `Too many Agent requests. Retry after ${Math.ceil(seconds)} seconds.`
            : errorMessage(reason === "APPROVAL_USED" ? "APPROVAL_USED" : code),
          retryAt,
        );
      }
      const parsed = z.object({ data: schema }).safeParse(payload);
      if (!parsed.success)
        throw new StudentError(
          "UPSTREAM_UNAVAILABLE",
          "The service response could not be verified. No success has been assumed.",
        );
      return parsed.data.data;
    } catch (error) {
      if (error instanceof StudentError) throw error;
      throw new StudentError(
        "NETWORK",
        "The service could not be reached. No Mock fallback is enabled; retry the read.",
      );
    } finally {
      window.clearTimeout(timer);
    }
  }
  async function ensureSession() {
    sessionReady ??= post(
      "/api/browser-session",
      z.object({ ready: z.literal(true) }),
      undefined,
      15_000,
    )
      .then(() => undefined)
      .catch((error) => {
        sessionReady = null;
        throw error;
      });
    await sessionReady;
  }
  return {
    api,
    clock,
    sync,
    agentAvailable: true,
    agentIssueAvailable: true,
    agent: {
      async consult(message) {
        if (Date.now() < consultRetryAt)
          throw new StudentError(
            "RATE_LIMITED",
            `Too many Agent requests. Retry after ${Math.ceil((consultRetryAt - Date.now()) / 1000)} seconds.`,
            consultRetryAt,
          );
        const stationId = sync.getSnapshot().snapshot?.queue.stationId;
        if (!stationId)
          throw new StudentError(
            "UPSTREAM_UNAVAILABLE",
            "Queue data is unavailable; try again shortly",
          );
        const locale =
          document
            .querySelector("#student-main")
            ?.closest("[lang]")
            ?.getAttribute("lang") === "zh-CN"
            ? "zh"
            : "en";
        const request = personalConsultRequestSchema.parse({
          stationId,
          message,
          locale,
        });
        await ensureSession();
        const result = await post(
          "/api/agent/consult",
          personalConsultResponseSchema,
          request,
        );
        const studentLocale = locale === "zh" ? "zh-CN" : "en";
        const guidance =
          result.aiStatus === "completed"
            ? result.reply
            : result.reply
                .split("\n")
                .map((line) => translateMessage(locale, line))
                .join("\n");
        const warnings = result.warnings.map((warning) =>
          translateMessage(locale, warning),
        );
        const modelNote =
          result.aiStatus === "completed"
            ? ""
            : translate(
                studentLocale,
                result.aiStatus === "not_configured"
                  ? "assistant.modelNotConfigured"
                  : "assistant.modelUnavailable",
              );
        const details = [
          result.estimate.minutes === null
            ? ""
            : translate(studentLocale, "assistant.estimate", {
                minutes: result.estimate.minutes,
              }),
          translate(studentLocale, "assistant.estimateBasis", {
            basis: translate(
              studentLocale,
              `assistant.basis.${result.estimate.basis}`,
            ),
            samples: result.estimate.sampleSize,
            uncertainty: translateMessage(locale, result.estimate.uncertainty),
            caveat: translateMessage(locale, result.estimate.caveat),
          }),
          result.estimatedCallAt
            ? translate(studentLocale, "assistant.callAt", {
                time: formatTime(result.estimatedCallAt, studentLocale),
              })
            : "",
          result.suggestedWindow
            ? translate(studentLocale, "assistant.window", {
                from: formatTime(result.suggestedWindow.from, studentLocale),
                until: formatTime(result.suggestedWindow.until, studentLocale),
              })
            : "",
          result.hasActiveTicket
            ? translate(studentLocale, "assistant.activeTicket")
            : "",
          translate(studentLocale, "assistant.asOf", {
            time: formatTime(result.queueAsOf, studentLocale),
          }),
        ];
        const proposal = result.proposal
          ? {
              id: `live-consult-${crypto.randomUUID()}`,
              action: result.proposal.action,
              stationId: result.proposal.stationId,
              stationName: result.proposal.stationName,
              queueVersion: result.proposal.queueVersion,
              operatingDate: result.proposal.operatingDate,
              createdAt: result.proposal.createdAt,
              expiresAt: result.proposal.expiresAt,
              requiresHumanConfirmation:
                result.proposal.requiresHumanConfirmation,
            }
          : undefined;
        if (proposal) {
          for (const entry of proposals.values())
            if (entry.state === "pending") entry.state = "declined";
          proposals.set(proposal.id, { proposal, state: "pending" });
        }
        return {
          text: [guidance, ...warnings, ...details, modelNote]
            .filter(Boolean)
            .join("\n\n"),
          proposal,
        };
      },
      confirm(id) {
        const entry = proposals.get(id);
        if (!entry || entry.state === "declined")
          return Promise.reject(
            new StudentError(
              "PROPOSAL_CHANGED",
              "The proposal is no longer available. Ask again.",
            ),
          );
        if (entry.inFlight) return entry.inFlight;
        if (entry.state === "consumed")
          return Promise.reject(
            new StudentError(
              "APPROVAL_USED",
              "This proposal was already confirmed. Check My Ticket.",
            ),
          );
        entry.state = "executing";
        const validate = (snapshot: Awaited<ReturnType<typeof api.read>>) => {
          const proposal = entry.proposal;
          if (
            entry.state !== "executing" ||
            proposal.action !== "issue_ticket" ||
            !proposal.requiresHumanConfirmation
          )
            throw new StudentError(
              "PROPOSAL_CHANGED",
              "The confirmed action changed. Ask for a new proposal.",
            );
          if (clock.now().getTime() >= Date.parse(proposal.expiresAt))
            throw new StudentError(
              "APPROVAL_EXPIRED",
              "This proposal expired. Ask for a new proposal.",
            );
          if (
            snapshot.queue.stationId !== proposal.stationId ||
            snapshot.queue.operatingDate !== proposal.operatingDate ||
            stationDate(clock.now()) !== proposal.operatingDate
          )
            throw new StudentError(
              "PROPOSAL_CHANGED",
              "The queue or operating day changed. Ask for a new proposal.",
            );
          if (snapshot.queue.operatingStatus === "paused")
            throw new StudentError(
              "ISSUANCE_PAUSED",
              "New tickets are paused. Ask again when issuance resumes.",
            );
          if (
            snapshot.queue.operatingStatus !== "open" ||
            !isOpen(clock.now(), snapshot.hours)
          )
            throw new StudentError(
              "STATION_CLOSED",
              "Ticketing is closed. Ask again when the station is open.",
            );
          if (isActive(snapshot.activeTicket))
            throw new StudentError(
              "CONFLICT",
              "You already have an active ticket. Check My Ticket.",
            );
        };
        const operation = (async () => {
          await ensureSession();
          validate(await api.read());
          const approval = await post(
            "/api/agent/issue-approval",
            approvalHandleSchema,
            issueApprovalRequestSchema.parse({
              stationId: entry.proposal.stationId,
            }),
          );
          if (
            approval.action !== "issue_ticket" ||
            clock.now().getTime() >= Date.parse(approval.expiresAt)
          )
            throw new StudentError(
              "APPROVAL_EXPIRED",
              "This approval expired. Ask for a new proposal.",
            );
          validate(await api.read());
          return api.issueAgent({
            stationId: entry.proposal.stationId,
            operatingDate: entry.proposal.operatingDate,
            approvalId: approval.approvalId,
            approvalExpiresAt: approval.expiresAt,
            idempotencyKey: `student-agent-${crypto.randomUUID()}`,
          });
        })()
          .then((ticket) => {
            entry.state = "consumed";
            return ticket;
          })
          .catch((error) => {
            entry.state =
              error instanceof StudentError && error.code === "OUTCOME_UNKNOWN"
                ? "consumed"
                : "declined";
            throw error;
          })
          .finally(() => {
            entry.inFlight = undefined;
          });
        entry.inFlight = operation;
        return operation;
      },
      decline(id) {
        const entry = proposals.get(id);
        if (entry?.state === "pending") entry.state = "declined";
      },
    },
    start() {
      sync.start();
      return () => sync.stop();
    },
  };
}
