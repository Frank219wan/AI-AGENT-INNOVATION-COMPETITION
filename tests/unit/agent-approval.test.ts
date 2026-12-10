import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { RPC_SIGNATURES } from "../../src/modules/queue/rpc-signatures";
import {
  browserCredentialDigest,
  newBrowserCredential,
} from "../../src/modules/queue/token";

// Agent writes need a server-created human approval passed outside the LLM
// tool arguments. These tests cover the executor, services and routes; the
// database binding, expiry and single use are covered by approval_assertions.sql.
const db = vi.hoisted(() => ({
  callRpc: vi.fn(),
  studentWriteRpc: vi.fn(),
  readTicketRecordByDigest: vi.fn(),
  verifyAuthAccessToken: vi.fn(),
}));
vi.mock("@/modules/queue/db", () => db);
vi.mock("../../src/modules/queue/db", () => db);

const { executeIssueTicketTool, executePublishAnnouncementTool } =
  await import("../../src/modules/queue/agent-write-executor");
const { POST: issueApproval } =
  await import("../../src/app/api/agent/issue-approval/route");
const { POST: announcementApproval } =
  await import("../../src/app/api/staff/announcements/approval/route");
const { POST: publish } =
  await import("../../src/app/api/staff/announcements/route");

const stationId = "00000000-0000-4000-8000-000000000001";
const approvalId = "00000000-0000-4000-8000-0000000000c1";
const user = "00000000-0000-4000-8000-0000000000a1";
const jwt = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ4In0.c2lnbmF0dXJl";
const credential = newBrowserCredential();
const browserDigestHex = browserCredentialDigest(credential)!.toString("hex");

function exactArgs(name: keyof typeof RPC_SIGNATURES, args: object) {
  expect(Object.keys(args).sort()).toEqual([...RPC_SIGNATURES[name]].sort());
}

beforeEach(() => {
  vi.clearAllMocks();
  db.verifyAuthAccessToken.mockResolvedValue(user);
  process.env.TICKET_TOKEN_ACTIVE_KEY_VERSION = "v1";
  process.env.TICKET_TOKEN_HMAC_KEY_V1 = Buffer.alloc(32, 9).toString(
    "base64url",
  );
});

describe("Agent write executors", () => {
  it("rejects approval, credential or key fields in LLM tool arguments", async () => {
    for (const extra of [
      { approvalId },
      { approval: { approvalId } },
      { idempotencyKey: "x".repeat(20) },
      { browserCredential: credential },
    ]) {
      const result = await executeIssueTicketTool(
        { stationId, ...extra },
        {
          browserDigestHex,
          approvalId,
          idempotencyKey: "agent-key-0000000001",
        },
      );
      expect(result).toMatchObject({ ok: false, code: "VALIDATION_ERROR" });
    }
    const published = await executePublishAnnouncementTool(
      { stationId, text: "Hi", approvalId },
      { authUserId: user, approvalId },
    );
    expect(published).toMatchObject({ ok: false, code: "VALIDATION_ERROR" });
    expect(db.studentWriteRpc).not.toHaveBeenCalled();
    expect(db.callRpc).not.toHaveBeenCalled();
  });

  it("issues through the approval RPC with the context approval and hides the token from the model", async () => {
    db.studentWriteRpc.mockImplementation(async (_name, args) => {
      db.readTicketRecordByDigest.mockResolvedValue({
        stationId,
        keyVersion: "v1",
        tokenDigest: args.p_token_digest_hex,
        ticket: {
          id: args.p_ticket_id,
          displayNumber: "A001",
          status: "waiting",
          version: 0,
          peopleAhead: 0,
          calledAt: null,
          updatedAt: "2030-12-24T06:03:30Z",
          operatingDate: "2030-12-24",
        },
      });
      return {
        code: "OK",
        replay: false,
        ticketId: args.p_ticket_id,
        tokenDigest: args.p_token_digest_hex,
        keyVersion: "v1",
      };
    });
    const result = await executeIssueTicketTool(
      { stationId },
      { browserDigestHex, approvalId, idempotencyKey: "agent-key-0000000002" },
    );
    expect(result.ok).toBe(true);
    const [name, args] = db.studentWriteRpc.mock.calls[0];
    expect(name).toBe("issue_ticket_with_approval_hex");
    exactArgs("issue_ticket_with_approval_hex", args);
    expect(args.p_approval_id).toBe(approvalId);
    if (result.ok) {
      expect(JSON.stringify(result.toolOutput)).not.toContain(
        result.privateToken,
      );
      expect(result.privateToken).toMatch(/^pt1\.v1\./);
    }
  });

  it("maps a missing or expired approval without issuing", async () => {
    db.studentWriteRpc.mockResolvedValue({ code: "APPROVAL_EXPIRED" });
    const result = await executeIssueTicketTool(
      { stationId },
      { browserDigestHex, approvalId, idempotencyKey: "agent-key-0000000003" },
    );
    expect(result).toMatchObject({
      ok: false,
      code: "APPROVAL_EXPIRED",
      status: 409,
    });
  });

  it("publishes only via the approval RPC and marks the write as Agent", async () => {
    db.callRpc.mockResolvedValue({
      code: "OK",
      replay: false,
      announcement: {
        id: "00000000-0000-4000-8000-0000000000d1",
        text: "Queue closes at 17:00.",
        status: "published",
        publishedAt: "2030-12-24T08:03:30.000000Z",
      },
      queueVersion: 12,
    });
    const result = await executePublishAnnouncementTool(
      { stationId, text: "Queue closes at 17:00." },
      { authUserId: user, approvalId },
    );
    expect(result).toMatchObject({
      ok: true,
      toolOutput: { text: "Queue closes at 17:00." },
    });
    const [name, args] = db.callRpc.mock.calls[0];
    expect(name).toBe("publish_announcement");
    exactArgs("publish_announcement", args);
    expect(args).toMatchObject({
      p_via_agent: true,
      p_approval_id: approvalId,
    });
  });
});

function browserRequest(
  body: unknown,
  opts: { origin?: string; cookie?: boolean } = {},
) {
  const headers: Record<string, string> = {
    origin: opts.origin ?? "https://example.test",
    host: "example.test",
    "content-type": "application/json",
  };
  if (opts.cookie !== false) headers.cookie = `pf_browser=${credential}`;
  return new NextRequest("https://example.test/api/agent/issue-approval", {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
}

describe("POST /api/agent/issue-approval", () => {
  it("requires same-origin and the browser cookie", async () => {
    expect(
      (
        await issueApproval(
          browserRequest({ stationId }, { origin: "https://evil.test" }),
        )
      ).status,
    ).toBe(403);
    expect(
      (await issueApproval(browserRequest({ stationId }, { cookie: false })))
        .status,
    ).toBe(401);
    expect(db.callRpc).not.toHaveBeenCalled();
  });

  it("creates an approval bound to the cookie digest", async () => {
    db.callRpc.mockResolvedValue({
      code: "OK",
      approvalId,
      action: "issue_ticket",
      expiresAt: "2030-12-24T06:02:00.000000Z",
    });
    const response = await issueApproval(browserRequest({ stationId }));
    expect(response.status).toBe(201);
    const [name, args] = db.callRpc.mock.calls[0];
    expect(name).toBe("create_issue_approval_hex");
    exactArgs("create_issue_approval_hex", args);
    expect(args.p_browser_digest_hex).toBe(browserDigestHex);
  });
});

function staffRequest(path: string, body: unknown) {
  return new Request(`https://example.test${path}`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${jwt}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  });
}

describe("staff announcement routes", () => {
  it("creates an approval for the exact text", async () => {
    db.callRpc.mockResolvedValue({
      code: "OK",
      approvalId,
      action: "publish_announcement",
      text: "Counter reopened.",
      expiresAt: "2030-12-24T08:07:00.000000Z",
    });
    const response = await announcementApproval(
      staffRequest("/api/staff/announcements/approval", {
        stationId,
        text: "Counter reopened.",
      }),
    );
    expect(response.status).toBe(201);
    exactArgs("create_announcement_approval", db.callRpc.mock.calls[0][1]);
  });

  it("refuses publication without a matching approval", async () => {
    db.callRpc.mockResolvedValue({ code: "APPROVAL_REQUIRED" });
    const response = await publish(
      staffRequest("/api/staff/announcements", {
        text: "Counter reopened.",
        approvalId,
      }),
    );
    expect(response.status).toBe(403);
    expect((await response.json()).error.code).toBe("APPROVAL_REQUIRED");
    expect(db.callRpc.mock.calls[0][1]).toMatchObject({ p_via_agent: false });
  });
});
