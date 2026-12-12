import "server-only";
import { z } from "zod";
import type { ApiError } from "@/lib/contracts/common";
import {
  approvalHandleSchema,
  currentAnnouncementResultSchema,
  publishAnnouncementResultSchema,
  withdrawAnnouncementResultSchema,
  type ApprovalHandle,
  type PublishAnnouncementResult,
} from "@/lib/contracts/approvals";

type CurrentAnnouncementResult = z.infer<
  typeof currentAnnouncementResultSchema
>;
type WithdrawAnnouncementResult = z.infer<
  typeof withdrawAnnouncementResultSchema
>;
import { callRpc } from "./db";

export type ApprovalFailure = {
  ok: false;
  code: ApiError["error"]["code"];
  status: number;
  message: string;
  details?: Record<string, unknown>;
};

const KNOWN: Record<string, { status: number; message: string }> = {
  VALIDATION_ERROR: { status: 400, message: "Invalid approval request" },
  FORBIDDEN: { status: 403, message: "Active staff membership required" },
  NOT_FOUND: { status: 404, message: "Station not found" },
  APPROVAL_REQUIRED: {
    status: 403,
    message: "Fresh human confirmation of this exact action is required",
  },
  APPROVAL_EXPIRED: {
    status: 409,
    message: "Confirmation expired or already used; confirm again",
  },
  CONFLICT: { status: 409, message: "Station changed; refresh and retry" },
};

function code(raw: unknown): string | null {
  return typeof raw === "object" &&
    raw !== null &&
    "code" in raw &&
    typeof raw.code === "string"
    ? raw.code
    : null;
}

function failure(raw: unknown): ApprovalFailure {
  const sql = code(raw) ?? "INTERNAL_ERROR";
  const mapped = KNOWN[sql];
  if (!mapped) throw new Error("Unexpected database approval result");
  const reason = (raw as Record<string, unknown>).reason;
  return {
    ok: false,
    code: sql as ApprovalFailure["code"],
    status: mapped.status,
    message: mapped.message,
    details:
      reason === "STALE_VERSION" || reason === "APPROVAL_USED"
        ? { reason }
        : undefined,
  };
}

/** Called only from the same-origin browser confirmation route. */
export async function createIssueApproval(input: {
  stationId: string;
  browserDigestHex: string;
}): Promise<{ ok: true; approval: ApprovalHandle } | ApprovalFailure> {
  const raw = await callRpc("create_issue_approval_hex", {
    p_station_id: input.stationId,
    p_browser_digest_hex: input.browserDigestHex,
  });
  if (code(raw) !== "OK") return failure(raw);
  return { ok: true, approval: approvalHandleSchema.parse(raw) };
}

/** Called only from the authenticated staff confirmation route. */
export async function createAnnouncementApproval(input: {
  authUserId: string;
  stationId: string;
  text: string;
}): Promise<{ ok: true; approval: ApprovalHandle } | ApprovalFailure> {
  const raw = await callRpc("create_announcement_approval", {
    p_auth_user_id: input.authUserId,
    p_station_id: input.stationId,
    p_text: input.text,
  });
  if (code(raw) !== "OK") return failure(raw);
  return { ok: true, approval: approvalHandleSchema.parse(raw) };
}

export async function publishAnnouncement(input: {
  authUserId: string;
  approvalId: string;
  text: string;
  expectedVersion?: number;
  viaAgent: boolean;
}): Promise<
  | { ok: true; result: PublishAnnouncementResult; replay: boolean }
  | ApprovalFailure
> {
  const raw = await callRpc("publish_announcement", {
    p_auth_user_id: input.authUserId,
    p_approval_id: input.approvalId,
    p_text: input.text,
    p_expected_version: input.expectedVersion ?? null,
    p_via_agent: input.viaAgent,
  });
  if (code(raw) !== "OK") return failure(raw);
  const result = publishAnnouncementResultSchema.parse(raw);
  if (result.announcement.text !== input.text) {
    throw new Error("Published announcement text mismatch");
  }
  return {
    ok: true,
    result,
    replay: (raw as { replay?: unknown }).replay === true,
  };
}

const currentOk = currentAnnouncementResultSchema.extend({
  code: z.literal("OK"),
});
const withdrawOk = withdrawAnnouncementResultSchema.extend({
  code: z.literal("OK"),
});

/** Live announcement for the staff member's station, or null. */
export async function readCurrentAnnouncement(
  authUserId: string,
): Promise<{ ok: true; result: CurrentAnnouncementResult } | ApprovalFailure> {
  const raw = await callRpc("staff_current_announcement", {
    p_auth_user_id: authUserId,
  });
  if (code(raw) !== "OK") return failure(raw);
  const { announcement, queueVersion } = currentOk.parse(raw);
  return { ok: true, result: { announcement, queueVersion } };
}

/** Direct staff withdrawal confirmed in the console. Agents have no route to it. */
export async function withdrawAnnouncement(input: {
  authUserId: string;
  announcementId: string;
}): Promise<
  { ok: true; result: WithdrawAnnouncementResult } | ApprovalFailure
> {
  const raw = await callRpc("staff_withdraw_announcement", {
    p_auth_user_id: input.authUserId,
    p_announcement_id: input.announcementId,
  });
  if (code(raw) !== "OK") {
    const result = failure(raw);
    return result.code === "NOT_FOUND"
      ? { ...result, message: "Announcement not found" }
      : result;
  }
  const { changed, queueVersion } = withdrawOk.parse(raw);
  return { ok: true, result: { changed, queueVersion } };
}
