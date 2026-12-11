import { z } from "zod";
import { approvalHandleSchema } from "../../lib/contracts/approvals";
import { apiErrorSchema } from "../../lib/contracts/common";
import { issueTicketResponseSchema } from "../../lib/contracts/queue";
import type { ApprovedIssueService } from "./agent";

const approvalEnvelope = z.object({ data: approvalHandleSchema });
const issueEnvelope = z.object({ data: issueTicketResponseSchema });

export class PersonalIssueError extends Error {
  constructor(
    readonly code: string,
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "PersonalIssueError";
  }
}

/** Browser-only flow, invoked after the student clicks Confirm. */
export function createHttpApprovedIssueService(
  options: { fetcher?: typeof fetch; baseUrl?: string } = {},
): ApprovedIssueService {
  const fetcher = options.fetcher ?? fetch;
  const address = (path: string) =>
    options.baseUrl ? new URL(path, options.baseUrl).toString() : path;

  async function post(path: string, body?: object, idempotencyKey?: string) {
    const response = await fetcher(address(path), {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      headers: {
        ...(body ? { "Content-Type": "application/json" } : {}),
        ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    if (!response.ok) {
      const parsed = apiErrorSchema.safeParse(
        await response.json().catch(() => null),
      );
      throw new PersonalIssueError(
        parsed.success ? parsed.data.error.code : "UPSTREAM_UNAVAILABLE",
        response.status,
        parsed.success
          ? parsed.data.error.message
          : "Ticket issuance unavailable",
      );
    }
    return response.json();
  }

  return {
    async requestApprovedIssue({ stationId }) {
      // The cookie is HttpOnly; the browser never supplies it in JSON.
      await post("/api/browser-session");
      const approval = approvalEnvelope.parse(
        await post("/api/agent/issue-approval", { stationId }),
      ).data;
      if (approval.action !== "issue_ticket") {
        throw new Error("Unexpected approval action");
      }
      // A retry of this same confirmed action must reuse the key and approval.
      const idempotencyKey = crypto.randomUUID();
      const issue = () =>
        post(
          "/api/agent/issue-ticket",
          { stationId, approvalId: approval.approvalId },
          idempotencyKey,
        );
      let result: unknown;
      try {
        result = await issue();
      } catch (error) {
        if (error instanceof PersonalIssueError && error.status !== 503) {
          throw error;
        }
        result = await issue();
      }
      return issueEnvelope.parse(result).data;
    },
  };
}
