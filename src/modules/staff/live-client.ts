import { z } from "zod";
import {
  announcementApprovalRequestSchema,
  approvalHandleSchema,
  currentAnnouncementResultSchema,
  publishAnnouncementRequestSchema,
  publishAnnouncementResultSchema,
  withdrawAnnouncementRequestSchema,
  withdrawAnnouncementResultSchema,
} from "@/lib/contracts/approvals";
import { apiErrorSchema } from "@/lib/contracts/common";
import {
  issuanceStatusSchema,
  stationHoursResultSchema,
  noShowTimeoutResultSchema,
  staffActionResultSchema,
  staffQueueSnapshotSchema,
  type StaffAction,
} from "@/lib/contracts/queue";
import { StaffClientError, type QueueClient } from "./client";

const conflictMessages: Record<string, string> = {
  CALLED_TICKET_EXISTS:
    "Another operator already called a ticket. The queue has been refreshed.",
  QUEUE_EMPTY: "There are no tickets waiting.",
  STALE_VERSION:
    "The ticket or station changed. Review the refreshed queue before trying again.",
  NO_SHOW_TIMER: "The no-show wait for this ticket has not finished yet.",
  TICKET_EXPIRED: "This ticket has expired.",
  NOT_CALLED: "This ticket is no longer being served.",
  ACTIVE_TICKETS:
    "Finish or close out all waiting and called tickets before changing hours.",
  SERVING_TICKET:
    "Complete or skip the ticket being served before changing the no-show wait.",
};

export function createLiveStaffClient(
  getAccessToken: () => Promise<string | null>,
  send: typeof fetch = fetch,
): QueueClient {
  async function request<T>(
    path: string,
    schema: z.ZodType<T>,
    {
      body,
      actionKey,
      retryOnDisconnect = false,
      method = "POST",
    }: {
      body?: object;
      actionKey?: string;
      retryOnDisconnect?: boolean;
      method?: "POST" | "PUT";
    } = {},
  ): Promise<T> {
    const accessToken = await getAccessToken();
    if (!accessToken)
      throw new StaffClientError(
        "UNAUTHENTICATED",
        "Sign in again to access the staff queue.",
      );
    const headers = new Headers({ authorization: `Bearer ${accessToken}` });
    if (body) headers.set("content-type", "application/json");
    if (actionKey) headers.set("idempotency-key", actionKey);
    const serializedBody = body ? JSON.stringify(body) : undefined;
    const getResponse = () =>
      send(path, {
        method: body ? method : "GET",
        cache: "no-store",
        signal: AbortSignal.timeout(8000),
        headers,
        body: serializedBody,
      });

    let response: Response;
    try {
      try {
        response = await getResponse();
      } catch (error) {
        // Queue actions replay by idempotency key, announcements by approval ID.
        // An approval creation request itself must never retry here.
        if (!actionKey && !retryOnDisconnect) throw error;
        response = await getResponse();
      }
    } catch {
      throw new StaffClientError(
        "UPSTREAM_UNAVAILABLE",
        "Could not reach the queue service. Check your connection and refresh.",
      );
    }

    const envelope: unknown = await response.json().catch(() => null);
    if (!response.ok) {
      const parsed = apiErrorSchema.safeParse(envelope);
      if (parsed.success) {
        const { code, message, details } = parsed.data.error;
        const reason = details?.reason;
        throw new StaffClientError(
          code,
          typeof reason === "string"
            ? (conflictMessages[reason] ?? message)
            : message,
        );
      }
      if (response.status === 401) {
        throw new StaffClientError(
          "UNAUTHENTICATED",
          "Sign in again to access the staff queue.",
        );
      }
      if (response.status === 403) {
        throw new StaffClientError(
          "FORBIDDEN",
          "This account does not have access to the staff queue.",
        );
      }
      throw new StaffClientError(
        "UPSTREAM_UNAVAILABLE",
        "The queue service is unavailable. Refresh to try again.",
      );
    }
    const parsed = z.object({ data: schema }).safeParse(envelope);
    if (!parsed.success)
      throw new StaffClientError(
        "INTERNAL_ERROR",
        "The queue service returned an unexpected response.",
      );
    return parsed.data.data;
  }

  return {
    kind: "live",
    queue: () => request("/api/staff/queue", staffQueueSnapshotSchema),
    async act(action: StaffAction) {
      await request("/api/staff/queue/actions", staffActionResultSchema, {
        body: action,
        actionKey: crypto.randomUUID(),
      });
    },
    async setIssuance(input) {
      await request("/api/staff/issuance", issuanceStatusSchema, {
        body: input,
      });
    },
    async approve(input) {
      const body = announcementApprovalRequestSchema.parse(input);
      const handle = await request(
        "/api/staff/announcements/approval",
        approvalHandleSchema,
        { body },
      );
      if (handle.action !== "publish_announcement" || handle.text !== body.text)
        throw new StaffClientError(
          "APPROVAL_REQUIRED",
          "The approval did not match the reviewed text. Review and confirm again.",
        );
      return handle;
    },
    async publish(input) {
      const body = publishAnnouncementRequestSchema.parse(input);
      const { announcement } = await request(
        "/api/staff/announcements",
        publishAnnouncementResultSchema,
        { body, retryOnDisconnect: true },
      );
      if (announcement.text !== body.text)
        throw new StaffClientError(
          "INTERNAL_ERROR",
          "The returned announcement did not match the reviewed text.",
        );
      return announcement;
    },
    async currentAnnouncement() {
      const { announcement } = await request(
        "/api/staff/announcements",
        currentAnnouncementResultSchema,
      );
      return announcement;
    },
    async withdraw(announcementId) {
      // Withdrawal is idempotent by announcement ID, so one retry is safe.
      await request(
        "/api/staff/announcements/withdraw",
        withdrawAnnouncementResultSchema,
        {
          body: withdrawAnnouncementRequestSchema.parse({ announcementId }),
          retryOnDisconnect: true,
        },
      );
    },
    async setHours(input) {
      await request("/api/staff/settings/hours", stationHoursResultSchema, {
        body: input,
        method: "PUT",
      });
    },
    async setNoShowTimeout(input) {
      await request(
        "/api/staff/settings/no-show-timeout",
        noShowTimeoutResultSchema,
        { body: input, method: "PUT" },
      );
    },
  };
}
