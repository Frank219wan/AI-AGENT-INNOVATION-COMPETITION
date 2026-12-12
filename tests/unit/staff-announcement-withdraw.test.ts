import { beforeEach, describe, expect, it, vi } from "vitest";
import { RPC_SIGNATURES } from "../../src/modules/queue/rpc-signatures";

// Migration 011: staff read the live announcement and can withdraw it.
const db = vi.hoisted(() => ({
  callRpc: vi.fn(),
  verifyAuthAccessToken: vi.fn(),
}));
vi.mock("@/modules/queue/db", () => db);
vi.mock("../../src/modules/queue/db", () => db);

const { GET } = await import("../../src/app/api/staff/announcements/route");
const { POST } =
  await import("../../src/app/api/staff/announcements/withdraw/route");

const jwt = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ4In0.c2lnbmF0dXJl";
const user = "00000000-0000-4000-8000-0000000000a1";
const announcementId = "00000000-0000-4000-8000-0000000000f1";
const live = {
  id: announcementId,
  text: "Synthetic notice: counter closes early today.",
  status: "published",
  publishedAt: "2031-01-06T02:00:00.000000Z",
  visibleToStudents: true,
};

function request(method: "GET" | "POST", body?: unknown, auth = true) {
  const headers: Record<string, string> = {};
  if (auth) headers.authorization = `Bearer ${jwt}`;
  if (body !== undefined) headers["content-type"] = "application/json";
  return new Request("https://example.test/api/staff/announcements/withdraw", {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  db.verifyAuthAccessToken.mockResolvedValue(user);
});

describe("GET /api/staff/announcements", () => {
  it("returns the live announcement with student visibility", async () => {
    db.callRpc.mockResolvedValue({
      code: "OK",
      announcement: live,
      queueVersion: 9,
    });
    const response = await GET(request("GET"));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      data: { announcement: live, queueVersion: 9 },
    });
    const [name, args] = db.callRpc.mock.calls[0];
    expect(name).toBe("staff_current_announcement");
    expect(Object.keys(args).sort()).toEqual(
      [...RPC_SIGNATURES.staff_current_announcement].sort(),
    );
    expect(args.p_auth_user_id).toBe(user);
  });

  it("returns null when nothing is live", async () => {
    db.callRpc.mockResolvedValue({
      code: "OK",
      announcement: null,
      queueVersion: 3,
    });
    const body = await (await GET(request("GET"))).json();
    expect(body.data.announcement).toBeNull();
  });

  it("requires a staff bearer token", async () => {
    const response = await GET(request("GET", undefined, false));
    expect(response.status).toBe(401);
    expect(db.callRpc).not.toHaveBeenCalled();
  });

  it("maps a non-member to 403", async () => {
    db.callRpc.mockResolvedValue({ code: "FORBIDDEN" });
    expect((await GET(request("GET"))).status).toBe(403);
  });
});

describe("POST /api/staff/announcements/withdraw", () => {
  it("withdraws by ID with the locked RPC parameter names", async () => {
    db.callRpc.mockResolvedValue({
      code: "OK",
      changed: true,
      queueVersion: 10,
    });
    const response = await POST(request("POST", { announcementId }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      data: { changed: true, queueVersion: 10 },
    });
    const [name, args] = db.callRpc.mock.calls[0];
    expect(name).toBe("staff_withdraw_announcement");
    expect(Object.keys(args).sort()).toEqual(
      [...RPC_SIGNATURES.staff_withdraw_announcement].sort(),
    );
    expect(args).toEqual({
      p_auth_user_id: user,
      p_announcement_id: announcementId,
    });
  });

  it("rejects bad bodies before touching the database", async () => {
    for (const body of [
      {},
      { announcementId: "x" },
      { announcementId, extra: 1 },
    ]) {
      expect((await POST(request("POST", body))).status).toBe(400);
    }
    expect(db.callRpc).not.toHaveBeenCalled();
  });

  it("maps an unknown announcement to 404", async () => {
    db.callRpc.mockResolvedValue({ code: "NOT_FOUND" });
    const response = await POST(request("POST", { announcementId }));
    expect(response.status).toBe(404);
    expect((await response.json()).error.message).toBe(
      "Announcement not found",
    );
  });

  it("returns 503 when the database is unavailable", async () => {
    db.callRpc.mockRejectedValue(new Error("down"));
    expect((await POST(request("POST", { announcementId }))).status).toBe(503);
  });
});
