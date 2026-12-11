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

describe("live staff announcement client", () => {
  const stationId = "00000000-0000-4000-8000-000000000001";
  const approvalId = "00000000-0000-4000-8000-000000000021";
  const text = " Closing notice.\n  Please check your ticket. ";
  const approvalRequest = { stationId, text };
  const publishRequest = { text, approvalId, expectedVersion: 42 };
  const handle = {
    approvalId,
    action: "publish_announcement",
    text,
    expiresAt: "2026-12-11T08:56:00.000Z",
  };
  const announcement = {
    id: "00000000-0000-4000-8000-000000000022",
    text,
    status: "published",
    publishedAt: "2026-12-11T08:54:01.000Z",
  };

  it("sends the exact reviewed text to both routes with a staff bearer token", async () => {
    const send = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ data: handle }, { status: 201 }))
      .mockResolvedValueOnce(
        Response.json(
          { data: { announcement, queueVersion: 43 } },
          { status: 201 },
        ),
      );
    const client = createLiveStaffClient(async () => "session-token", send);

    expect(send).not.toHaveBeenCalled();
    const approved = await client.approve(approvalRequest);
    expect(send).toHaveBeenCalledTimes(1);
    await expect(
      client.publish({ ...publishRequest, approvalId: approved.approvalId }),
    ).resolves.toEqual(announcement);

    const [[approvalPath, approval], [publishPath, publish]] = send.mock.calls;
    expect(approvalPath).toBe("/api/staff/announcements/approval");
    expect(publishPath).toBe("/api/staff/announcements");
    expect(approval?.body).toBe(JSON.stringify(approvalRequest));
    expect(publish?.body).toBe(JSON.stringify(publishRequest));
    for (const request of [approval, publish]) {
      const headers = new Headers(request?.headers);
      expect(request?.method).toBe("POST");
      expect(request?.cache).toBe("no-store");
      expect(headers.get("authorization")).toBe("Bearer session-token");
      expect(headers.get("content-type")).toBe("application/json");
    }
  });

  it.each([
    { mismatch: "different text", data: { ...handle, text: text.trim() } },
    {
      mismatch: "a different action",
      data: { ...handle, action: "issue_ticket" },
    },
  ])("rejects an approval for $mismatch", async ({ data }) => {
    const send = vi
      .fn<typeof fetch>()
      .mockResolvedValue(Response.json({ data }));
    const client = createLiveStaffClient(async () => "session-token", send);

    await expect(client.approve(approvalRequest)).rejects.toMatchObject({
      code: "APPROVAL_REQUIRED",
      message: expect.stringContaining("Review and confirm again"),
    });
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0]).toBe("/api/staff/announcements/approval");
  });

  it("does not retry creating an approval after a disconnect", async () => {
    const send = vi
      .fn<typeof fetch>()
      .mockRejectedValue(new TypeError("disconnect"));
    const client = createLiveStaffClient(async () => "session-token", send);

    await expect(client.approve(approvalRequest)).rejects.toMatchObject({
      code: "UPSTREAM_UNAVAILABLE",
    });
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("retries an interrupted publication only with the original request", async () => {
    const send = vi
      .fn<typeof fetch>()
      .mockRejectedValueOnce(new TypeError("connection interrupted"))
      .mockResolvedValueOnce(
        Response.json({ data: { announcement, queueVersion: 43 } }),
      );
    const client = createLiveStaffClient(async () => "session-token", send);

    await expect(client.publish(publishRequest)).resolves.toEqual(announcement);
    expect(send).toHaveBeenCalledTimes(2);
    for (const [path, options] of send.mock.calls) {
      expect(path).toBe("/api/staff/announcements");
      expect(options?.body).toBe(JSON.stringify(publishRequest));
      expect(new Headers(options?.headers).has("idempotency-key")).toBe(false);
    }
  });

  it("requires an approval ID before sending any publication request", async () => {
    const send = vi.fn<typeof fetch>();
    const client = createLiveStaffClient(async () => "session-token", send);

    await expect(
      client.publish({ ...publishRequest, approvalId: "" }),
    ).rejects.toThrow();
    expect(send).not.toHaveBeenCalled();
  });

  it("surfaces an expired approval without retrying or issuing a new one", async () => {
    const send = vi.fn<typeof fetch>().mockResolvedValue(
      Response.json(
        {
          error: {
            code: "APPROVAL_EXPIRED",
            message: "Confirmation expired or already used; confirm again",
            requestId: "test-request",
          },
        },
        { status: 409 },
      ),
    );
    const client = createLiveStaffClient(async () => "session-token", send);

    await expect(client.publish(publishRequest)).rejects.toMatchObject({
      code: "APPROVAL_EXPIRED",
    });
    expect(send).toHaveBeenCalledTimes(1);
  });
});
