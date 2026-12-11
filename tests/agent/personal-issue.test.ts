import { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";
import {
  createHttpApprovedIssueService,
  PersonalIssueError,
} from "../../src/modules/personal-agent/http-approved-issue";
import {
  browserCredentialDigest,
  newBrowserCredential,
} from "../../src/modules/queue/token";

const stationId = "00000000-0000-4000-8000-000000000001";
const approvalId = "00000000-0000-4000-8000-0000000000c1";
const ticket = {
  id: "00000000-0000-4000-8000-0000000000d1",
  displayNumber: "A001",
  status: "waiting",
  version: 0,
  peopleAhead: 0,
  calledAt: null,
  updatedAt: "2030-12-24T06:03:30Z",
  operatingDate: "2030-12-24",
};
const token = "pt1.v1.synthetic-private-ticket-token-0123456789";

describe("Personal Agent confirmed browser service", () => {
  it("gets a browser-bound approval and issues with a stable retry key", async () => {
    let issueAttempts = 0;
    const fetcher = vi.fn(async (url: RequestInfo | URL) => {
      const path = String(url);
      if (path.endsWith("/api/browser-session")) {
        return Response.json({ data: { ready: true } });
      }
      if (path.endsWith("/api/agent/issue-approval")) {
        return Response.json({
          data: {
            approvalId,
            action: "issue_ticket",
            expiresAt: "2030-12-24T06:05:00Z",
          },
        });
      }
      issueAttempts++;
      return issueAttempts === 1
        ? Response.json(
            {
              error: {
                code: "UPSTREAM_UNAVAILABLE",
                message: "Temporary failure",
                requestId: "synthetic",
              },
            },
            { status: 503 },
          )
        : Response.json({ data: { ticket, token } }, { status: 201 });
    });
    const service = createHttpApprovedIssueService({ fetcher });
    await expect(service.requestApprovedIssue({ stationId })).resolves.toEqual({
      ticket,
      token,
    });
    expect(fetcher).toHaveBeenCalledTimes(4);
    const calls = fetcher.mock.calls as unknown as [
      RequestInfo | URL,
      RequestInit,
    ][];
    expect(calls.map(([url]) => String(url))).toEqual([
      "/api/browser-session",
      "/api/agent/issue-approval",
      "/api/agent/issue-ticket",
      "/api/agent/issue-ticket",
    ]);
    const first = calls[2][1];
    const second = calls[3][1];
    expect(first.credentials).toBe("same-origin");
    expect(first.cache).toBe("no-store");
    expect(JSON.parse(first.body as string)).toEqual({ stationId, approvalId });
    expect((first.headers as Record<string, string>)["Idempotency-Key"]).toBe(
      (second.headers as Record<string, string>)["Idempotency-Key"],
    );
    expect(first.body).not.toContain(token);
  });

  it("stops on approval errors without attempting an issue", async () => {
    const fetcher = vi.fn(async (url: RequestInfo | URL) =>
      String(url).endsWith("browser-session")
        ? Response.json({ data: { ready: true } })
        : Response.json(
            {
              error: {
                code: "STATION_CLOSED",
                message: "Closed",
                requestId: "synthetic",
              },
            },
            { status: 409 },
          ),
    );
    const service = createHttpApprovedIssueService({ fetcher });
    await expect(
      service.requestApprovedIssue({ stationId }),
    ).rejects.toMatchObject({
      code: "STATION_CLOSED",
      status: 409,
    } satisfies Partial<PersonalIssueError>);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
});

const executor = vi.hoisted(() => ({ executeIssueTicketTool: vi.fn() }));
vi.mock("@/modules/queue/agent-write-executor", () => executor);
const { POST } = await import("../../src/app/api/agent/issue-ticket/route");

const credential = newBrowserCredential();
function request(
  body: unknown,
  options: { origin?: string; cookie?: boolean; idempotencyKey?: string } = {},
) {
  return new NextRequest("https://example.test/api/agent/issue-ticket", {
    method: "POST",
    headers: {
      origin: options.origin ?? "https://example.test",
      host: "example.test",
      "content-type": "application/json",
      ...(options.cookie === false
        ? {}
        : { cookie: `pf_browser=${credential}` }),
      ...(options.idempotencyKey === ""
        ? {}
        : {
            "idempotency-key": options.idempotencyKey ?? "agent-issue-key-0001",
          }),
    },
    body: JSON.stringify(body),
  });
}

describe("POST /api/agent/issue-ticket", () => {
  it("rejects cross-origin, missing session, malformed key and model fields", async () => {
    executor.executeIssueTicketTool.mockReset();
    expect(
      (
        await POST(
          request({ stationId, approvalId }, { origin: "https://evil.test" }),
        )
      ).status,
    ).toBe(403);
    expect(
      (await POST(request({ stationId, approvalId }, { cookie: false })))
        .status,
    ).toBe(401);
    expect(
      (await POST(request({ stationId, approvalId }, { idempotencyKey: "" })))
        .status,
    ).toBe(400);
    expect(
      (
        await POST(
          request({ stationId, approvalId, browserDigestHex: "forged" }),
        )
      ).status,
    ).toBe(400);
    expect(executor.executeIssueTicketTool).not.toHaveBeenCalled();
  });

  it("passes only station tool input, keeps approval in server context and returns the private token to the browser", async () => {
    executor.executeIssueTicketTool.mockReset();
    executor.executeIssueTicketTool.mockResolvedValue({
      ok: true,
      toolOutput: { ticket },
      privateToken: token,
      replay: false,
    });
    const response = await POST(request({ stationId, approvalId }));
    expect(response.status).toBe(201);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({ data: { ticket, token } });
    expect(executor.executeIssueTicketTool).toHaveBeenCalledWith(
      { stationId },
      {
        browserDigestHex: browserCredentialDigest(credential)!.toString("hex"),
        approvalId,
        idempotencyKey: "agent-issue-key-0001",
      },
    );
  });

  it("returns an exact replay without creating a second ticket", async () => {
    executor.executeIssueTicketTool.mockReset();
    executor.executeIssueTicketTool.mockResolvedValue({
      ok: true,
      toolOutput: { ticket },
      privateToken: token,
      replay: true,
    });
    const response = await POST(request({ stationId, approvalId }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ data: { ticket, token } });
  });

  it("passes an expired approval error through without exposing a token", async () => {
    executor.executeIssueTicketTool.mockReset();
    executor.executeIssueTicketTool.mockResolvedValue({
      ok: false,
      code: "APPROVAL_EXPIRED",
      status: 409,
      message: "Confirmation expired or already used; confirm again",
    });
    const response = await POST(request({ stationId, approvalId }));
    expect(response.status).toBe(409);
    expect((await response.json()).error).toMatchObject({
      code: "APPROVAL_EXPIRED",
    });
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("preserves rate-limit retry information from the executor", async () => {
    executor.executeIssueTicketTool.mockReset();
    executor.executeIssueTicketTool.mockResolvedValue({
      ok: false,
      code: "RATE_LIMITED",
      status: 429,
      message: "Too many ticket requests",
      retryAfter: 31,
    });
    const response = await POST(request({ stationId, approvalId }));
    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("31");
  });
});
