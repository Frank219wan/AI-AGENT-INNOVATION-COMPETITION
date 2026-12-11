import { describe, expect, it } from "vitest";
import type { StaffAction, StaffTicketView } from "@/lib/contracts/queue";
import { createMockStaffClient } from "@/modules/staff/mock-client";

function actionFor(
  action: "recall" | "skip" | "complete",
  ticket: StaffTicketView,
): StaffAction {
  return { action, ticketId: ticket.id, expectedVersion: ticket.version };
}

describe("staff demo adapter", () => {
  it("calls the FIFO head only when the counter is free and preserves the skip window after recall", async () => {
    let elapsed = 0;
    const client = createMockStaffClient("staff", () => elapsed);
    const first = (await client.queue()).current!;
    await expect(client.act({ action: "call_next" })).rejects.toMatchObject({
      code: "CONFLICT",
    });
    await expect(client.act(actionFor("skip", first))).rejects.toMatchObject({
      code: "CONFLICT",
    });
    elapsed = 147_000;
    await client.act(actionFor("recall", first));
    const recalled = (await client.queue()).current!;
    expect(recalled.calledAt).toBe(first.calledAt);
    expect(recalled.skipEligibleAt).toBe(first.skipEligibleAt);
    elapsed = 148_000;
    await expect(client.act(actionFor("skip", first))).rejects.toMatchObject({
      code: "CONFLICT",
    });
    await client.act(actionFor("skip", recalled));
    await client.act({ action: "call_next" });
    expect((await client.queue()).current?.displayNumber).toBe("A021");
    expect((await client.queue()).counts.skipped).toBe(1);
  });

  it("expires waiting and called tickets at 17:00 without rolling over", async () => {
    let elapsed = 0;
    const client = createMockStaffClient("staff", () => elapsed);
    const current = (await client.queue()).current!;
    elapsed = (2 * 60 + 44) * 60_000 - 1;
    expect((await client.queue()).operatingStatus).toBe("open");
    elapsed++;
    const closed = await client.queue();
    expect(closed).toMatchObject({
      operatingStatus: "closed",
      current: null,
      waitingCount: 0,
      counts: { expired: 7 },
    });
    for (const action of ["recall", "skip", "complete"] as const) {
      await expect(
        client.act(actionFor(action, current)),
      ).rejects.toMatchObject({ code: "STATION_CLOSED" });
    }
    expect((await client.queue()).version).toBe(closed.version);
    elapsed += 21 * 60 * 60_000;
    expect(await client.queue()).toMatchObject({
      operatingStatus: "open",
      current: null,
      waitingCount: 0,
      counts: { expired: 0 },
    });
  });

  it("requires a manager to update the station name and rejects a stale version", async () => {
    const staff = createMockStaffClient("staff");
    const manager = createMockStaffClient("manager");
    const { version } = await manager.queue();
    await expect(
      staff.saveSettings({ name: "West Campus", expectedVersion: version }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await manager.setIssuance({
      paused: true,
      reason: "Counter restocking",
      expectedVersion: version,
    });
    await expect(
      manager.saveSettings({ name: "West Campus", expectedVersion: version }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    const paused = await manager.queue();
    expect(paused).toMatchObject({
      operatingStatus: "paused",
      pauseReason: "Counter restocking",
    });
    await manager.saveSettings({
      name: "West Campus",
      expectedVersion: paused.version,
    });
    expect((await manager.queue()).stationName).toBe("West Campus");
  });

  it("binds approval to exact untrimmed text and rejects expiry and reuse", async () => {
    let elapsed = 0;
    const client = createMockStaffClient("staff", () => elapsed);
    const { stationId } = await client.queue();
    const text = "Please stay nearby.\n Bring your ticket.";
    const { approvalId } = await client.approve({ stationId, text });
    await expect(
      client.publish({ text: text.replace("\n ", " "), approvalId }),
    ).rejects.toMatchObject({ code: "APPROVAL_REQUIRED" });
    expect((await client.publish({ text, approvalId })).text).toBe(text);
    await expect(client.publish({ text, approvalId })).rejects.toMatchObject({
      code: "APPROVAL_REQUIRED",
    });
    const expired = await client.approve({ stationId, text });
    elapsed += 120_000;
    await expect(
      client.publish({ text, approvalId: expired.approvalId }),
    ).rejects.toMatchObject({ code: "APPROVAL_EXPIRED" });
  });
});
