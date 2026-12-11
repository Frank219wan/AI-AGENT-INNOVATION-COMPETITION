import { z } from "zod";
import { apiErrorSchema } from "@/lib/contracts/common";
import {
  issuanceStatusSchema,
  stationHoursResultSchema,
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
  NO_SHOW_TIMER: "Wait 3 minutes from the first call before skipping.",
  TICKET_EXPIRED: "This ticket has expired.",
  NOT_CALLED: "This ticket is no longer being served.",
  ACTIVE_TICKETS:
    "Finish or close out all waiting and called tickets before changing hours.",
};

export function createLiveStaffClient(
  getAccessToken: () => Promise<string | null>,
  send: typeof fetch = fetch,
): QueueClient {
  async function request<T>(
    path: string,
    schema: z.ZodType<T>,
    body?: object,
    actionKey?: string,
    method: "POST" | "PUT" = "POST",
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
    const getResponse = () =>
      send(path, {
        method: body ? method : "GET",
        cache: "no-store",
        signal: AbortSignal.timeout(8000),
        headers,
        body: body ? JSON.stringify(body) : undefined,
      });

    let response: Response;
    try {
      try {
        response = await getResponse();
      } catch (error) {
        // An interrupted action may already have committed. Retry the exact command
        // once with the original key so the server can replay it.
        if (!actionKey) throw error;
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
      await request(
        "/api/staff/queue/actions",
        staffActionResultSchema,
        action,
        crypto.randomUUID(),
      );
    },
    async setIssuance(input) {
      await request("/api/staff/issuance", issuanceStatusSchema, input);
    },
    async setHours(input) {
      await request(
        "/api/staff/settings/hours",
        stationHoursResultSchema,
        input,
        undefined,
        "PUT",
      );
    },
  };
}
