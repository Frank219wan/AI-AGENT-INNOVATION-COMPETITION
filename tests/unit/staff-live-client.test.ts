import { describe, expect, it, vi } from "vitest";
import { createLiveStaffClient } from "@/modules/staff/live-client";
import { createMockStaffClient } from "@/modules/staff/mock-client";

describe("live staff queue client", () => {
  it("reads the role from the server snapshot with a staff bearer token", async () => {
    const snapshot = await createMockStaffClient("manager").queue();
    const send = vi
      .fn<typeof fetch>()
      .mockResolvedValue(Response.json({ data: snapshot }));
    const client = createLiveStaffClient(async () => "session-token", send);
    expect((await client.queue()).role).toBe("manager");
    const [path, options] = send.mock.calls[0];
    expect(path).toBe("/api/staff/queue");
    expect(options?.cache).toBe("no-store");
    expect(new Headers(options?.headers).get("authorization")).toBe(
      "Bearer session-token",
    );
  });

  it("retries an interrupted call with exactly the same command and idempotency key", async () => {
    const snapshot = await createMockStaffClient("staff").queue();
    const send = vi
      .fn<typeof fetch>()
      .mockRejectedValueOnce(new TypeError("connection interrupted"))
      .mockResolvedValueOnce(
        Response.json({ data: { ticket: snapshot.current, queueVersion: 43 } }),
      );
    await createLiveStaffClient(async () => "session-token", send).act({
      action: "call_next",
    });
    expect(send).toHaveBeenCalledTimes(2);
    const [first, second] = send.mock.calls;
    expect(first[0]).toBe("/api/staff/queue/actions");
    const key = (call: typeof first) =>
      new Headers(call[1]?.headers).get("idempotency-key");
    expect(key(first)).toMatch(/^[\w-]{16,128}$/);
    expect(key(second)).toBe(key(first));
    expect(first[1]?.body).toBe(JSON.stringify({ action: "call_next" }));
    expect(second[1]?.body).toBe(first[1]?.body);
  });

  it("surfaces a competing call without replaying a rejected action", async () => {
    const send = vi.fn<typeof fetch>().mockResolvedValue(
      Response.json(
        {
          error: {
            code: "CONFLICT",
            message: "Queue state changed",
            requestId: "test-request",
            details: { reason: "CALLED_TICKET_EXISTS" },
          },
        },
        { status: 409 },
      ),
    );
    await expect(
      createLiveStaffClient(async () => "session-token", send).act({
        action: "call_next",
      }),
    ).rejects.toMatchObject({
      code: "CONFLICT",
      message: expect.stringContaining("Another operator already called"),
    });
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("rejects missing sessions and preserves a server membership denial", async () => {
    const send = vi.fn<typeof fetch>();
    await expect(
      createLiveStaffClient(async () => null, send).queue(),
    ).rejects.toMatchObject({ code: "UNAUTHENTICATED" });
    expect(send).not.toHaveBeenCalled();
    send.mockResolvedValue(
      Response.json(
        {
          error: {
            code: "FORBIDDEN",
            message: "Active staff membership required",
            requestId: "test-request",
          },
        },
        { status: 403 },
      ),
    );
    await expect(
      createLiveStaffClient(async () => "session-token", send).queue(),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("accepts an authoritative closed snapshot with only expired history", async () => {
    let elapsed = 0;
    const demo = createMockStaffClient("staff", () => elapsed);
    elapsed = 164 * 60_000;
    const snapshot = await demo.queue();
    const send = vi
      .fn<typeof fetch>()
      .mockResolvedValue(Response.json({ data: snapshot }));
    await expect(
      createLiveStaffClient(async () => "session-token", send).queue(),
    ).resolves.toMatchObject({
      operatingStatus: "closed",
      current: null,
      waitingCount: 0,
      counts: { expired: 7 },
    });
  });
});
