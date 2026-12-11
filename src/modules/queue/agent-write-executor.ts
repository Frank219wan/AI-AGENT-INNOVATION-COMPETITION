import "server-only";
import {
  issueTicketToolInputSchema,
  publishAnnouncementToolInputSchema,
} from "@/lib/contracts/agents";
import type { TicketView } from "@/lib/contracts/queue";
import { publishAnnouncement } from "./approval-service";
import { issueStudentTicket } from "./student-service";
import { issueRequestFingerprint } from "./token";

/**
 * Server-side executors for the two Agent write tools (M2 Personal Agent,
 * M5 Operations Agent). The LLM supplies only the strict tool input. The
 * approval id, browser digest / staff identity and idempotency key come from
 * the confirming human request through `context`, never from tool arguments.
 * The database rejects the write unless the approval matches that actor and
 * the exact parameters, is under 120 seconds old and unused, and consumes it in
 * the same transaction as the write.
 */

type ExecutorFailure = {
  ok: false;
  code: string;
  status: number;
  message: string;
  retryAfter?: number;
  reason?: string;
};

const invalidToolInput: ExecutorFailure = {
  ok: false,
  code: "VALIDATION_ERROR",
  status: 400,
  message: "Invalid tool arguments",
};

export interface IssueTicketToolContext {
  /** Digest of the HttpOnly browser cookie on the confirming request. */
  browserDigestHex: string;
  /** From POST /api/agent/issue-approval, carried by the browser request. */
  approvalId: string;
  /** Generated per confirmed action by the executor, reused on retry. */
  idempotencyKey: string;
}

export async function executeIssueTicketTool(
  toolInput: unknown,
  context: IssueTicketToolContext,
): Promise<
  | {
      ok: true;
      /** Safe for the model transcript: actual ticket state, no token. */
      toolOutput: { ticket: TicketView };
      /** Deliver to the browser only (HTTP response), never to the model. */
      privateToken: string;
      replay: boolean;
    }
  | ExecutorFailure
> {
  const parsed = issueTicketToolInputSchema.safeParse(toolInput);
  if (!parsed.success) return invalidToolInput;
  const result = await issueStudentTicket(
    {
      stationId: parsed.data.stationId,
      browserDigestHex: context.browserDigestHex,
      idempotencyKey: context.idempotencyKey,
      requestFingerprintHex: issueRequestFingerprint(
        parsed.data.stationId,
      ).toString("hex"),
    },
    context.approvalId,
  );
  if (!result.ok) return result;
  return {
    ok: true,
    toolOutput: { ticket: result.ticket },
    privateToken: result.token,
    replay: result.replay,
  };
}

export interface PublishAnnouncementToolContext {
  /** Verified Supabase Auth user of the staff dashboard request. */
  authUserId: string;
  /** From POST /api/staff/announcements/approval for this exact text. */
  approvalId: string;
}

export async function executePublishAnnouncementTool(
  toolInput: unknown,
  context: PublishAnnouncementToolContext,
): Promise<
  | {
      ok: true;
      /** Announcement ID/text/time, as in the API contract tool table. */
      toolOutput: { id: string; text: string; publishedAt: string };
      replay: boolean;
    }
  | ExecutorFailure
> {
  const parsed = publishAnnouncementToolInputSchema.safeParse(toolInput);
  if (!parsed.success) return invalidToolInput;
  const result = await publishAnnouncement({
    authUserId: context.authUserId,
    approvalId: context.approvalId,
    text: parsed.data.text,
    viaAgent: true,
  });
  if (!result.ok) return result;
  const { announcement } = result.result;
  return {
    ok: true,
    toolOutput: {
      id: announcement.id,
      text: announcement.text,
      publishedAt: announcement.publishedAt,
    },
    replay: result.replay,
  };
}
