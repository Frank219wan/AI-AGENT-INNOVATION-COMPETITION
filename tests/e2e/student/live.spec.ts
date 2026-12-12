import { test, expect, type Page } from "@playwright/test";
import { httpFixture, privateToken } from "./http-fixture";

test.use({
  baseURL: "http://localhost:3000",
  channel: process.platform === "win32" ? "msedge" : undefined,
  viewport: { width: 390, height: 844 },
  reducedMotion: "reduce",
});
async function openConfirmation(page: Page) {
  await page.getByRole("button", { name: "Get a Ticket", exact: true }).click();
  await expect(
    page.getByRole("dialog", { name: "Ready to join the queue?" }),
  ).toBeVisible();
}
async function confirm(page: Page) {
  await page
    .getByRole("button", { name: "Confirm & Get Ticket", exact: true })
    .click();
}

test("opening, cancelling, closing and Escape send no writes; focus returns", async ({
  page,
}) => {
  const { state } = await httpFixture(page);
  await page.goto("/student");
  for (const dismiss of ["Not Now", "Close ticket confirmation", "Escape"]) {
    await openConfirmation(page);
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("Demo Parcel Station");
    await expect(dialog).toContainText("Open for pickup");
    await expect(dialog).toContainText("5:00 PM");
    await expect(dialog).toContainText("do not carry over");
    expect(state.writes).toEqual([]);
    if (dismiss === "Escape") await page.keyboard.press("Escape");
    else await page.getByRole("button", { name: dismiss, exact: true }).click();
    await expect(dialog).not.toBeVisible();
    await expect(
      page.getByRole("button", { name: "Get a Ticket", exact: true }),
    ).toBeFocused();
  }
  expect(state.writes).toEqual([]);
  expect(state.active).toBeNull();
});

test("confirm bootstraps HttpOnly cookie once, coalesces duplicate clicks and recovers identical ticket before Cookie cancellation", async ({
  page,
}) => {
  const { state } = await httpFixture(page);
  await page.goto("/student");
  await openConfirmation(page);
  await page
    .getByRole("button", { name: "Confirm & Get Ticket" })
    .evaluate((button: HTMLButtonElement) => {
      button.click();
      button.click();
    });
  await expect(page.getByTestId("ticket-number")).toHaveText("A023");
  expect(state.writes.map((w) => w.path)).toEqual([
    "/api/browser-session",
    "/api/tickets",
  ]);
  expect(state.writes[1].body).toEqual({ stationId: state.queue.stationId });
  expect(state.writes[1].cookie).toContain("pf_browser=synthetic-browser");
  expect(await page.evaluate(() => document.cookie)).not.toContain(
    "pf_browser",
  );
  await expect(
    page.getByRole("region", { name: "Your ticket" }),
  ).toHaveAttribute("data-ticket-id", state.ticket.id);
  await page.reload();
  await expect(page.getByTestId("ticket-number")).toHaveText("A023");
  await expect(
    page.getByRole("region", { name: "Your ticket" }),
  ).toHaveAttribute("data-ticket-id", state.ticket.id);
  await page.getByRole("button", { name: "Cancel my ticket" }).click();
  await page.getByRole("button", { name: "Yes, cancel ticket" }).click();
  await expect(
    page.getByRole("heading", { name: "Plans change. That’s okay." }),
  ).toBeVisible();
  expect(state.writes.at(-1)?.path).toBe("/api/tickets/me/cancel");
  expect(state.writes.at(-1)?.body).toEqual({ expectedVersion: 7 });
  expect(state.writes.filter((w) => w.path === "/api/tickets")).toHaveLength(1);
});

for (const change of ["closed", "active"] as const) {
  test(`confirmation preflight prevents issue after ${change} change`, async ({
    page,
  }) => {
    const { state } = await httpFixture(page);
    await page.goto("/student");
    await openConfirmation(page);
    if (change === "closed") state.queue.operatingStatus = "closed";
    else state.active = state.ticket;
    await confirm(page);
    await expect(page.getByRole("dialog").getByRole("alert")).toContainText(
      change === "closed" ? "no longer open" : "already have an active ticket",
    );
    expect(state.writes).toEqual([]);
  });
}

test("unknown issue survives reload and replays the original key without claiming a second success", async ({
  page,
}) => {
  const f = await httpFixture(page);
  const issue = f.handlers.issue;
  f.handlers.issue = async (route) => {
    // Simulate an uncertain committed write. Cookie reads alone cannot settle its journal.
    f.state.active = f.state.ticket;
    f.state.historical = f.state.ticket;
    await f.fail(route, "UPSTREAM_UNAVAILABLE", 503);
  };
  await page.goto("/student");
  await openConfirmation(page);
  await confirm(page);
  await expect(page.getByRole("dialog")).toContainText(
    "previous request needs recovery",
  );
  await page.getByRole("button", { name: "Close ticket confirmation" }).click();
  await expect(
    page.getByText("No success has been assumed.", { exact: false }),
  ).toBeVisible();
  const original = f.state.writes.find((w) => w.path === "/api/tickets")!.key;
  await page.reload();
  await expect(
    page.getByRole("button", { name: "Retry same request" }),
  ).toBeEnabled();
  expect(f.state.writes.filter((w) => w.path === "/api/tickets")).toHaveLength(
    1,
  );
  f.handlers.issue = issue;
  await page.getByRole("button", { name: "Retry same request" }).click();
  await expect(
    page.getByText("No success has been assumed.", { exact: false }),
  ).toHaveCount(0);
  expect(
    f.state.writes.filter((w) => w.path === "/api/tickets").map((w) => w.key),
  ).toEqual([original, original]);
  expect(f.state.issueKeys.size).toBe(1);
  await page.getByRole("link", { name: "View my ticket · A023" }).click();
  await expect(
    page.getByRole("region", { name: "Your ticket" }),
  ).toHaveAttribute("data-ticket-id", f.state.ticket.id);
});

test("confirmed write remains visible after follow-up read failure and later refresh reconciles", async ({
  page,
}) => {
  const f = await httpFixture(page);
  const issue = f.handlers.issue;
  f.handlers.issue = async (route) => {
    await issue(route);
    f.state.readsFail = true;
  };
  await page.goto("/student");
  await openConfirmation(page);
  await confirm(page);
  await expect(page.getByTestId("ticket-number")).toHaveText("A023");
  await expect(
    page.getByText("Ticket A023 is confirmed.", { exact: false }),
  ).toBeVisible();
  await expect(
    page.getByRole("region", { name: "Your ticket" }),
  ).toHaveAttribute("data-ticket-id", f.state.ticket.id);
  expect(f.state.writes.filter((w) => w.path === "/api/tickets")).toHaveLength(
    1,
  );
  f.state.readsFail = false;
  await page.getByRole("button", { name: "Retry refresh" }).click();
  await expect(
    page.getByText("Ticket A023 is confirmed.", { exact: false }),
  ).toHaveCount(0);
  await expect(page.getByTestId("ticket-number")).toHaveText("A023");
});

test("cancel version conflict preserves authority and never claims cancellation", async ({
  page,
}) => {
  const f = await httpFixture(page);
  f.state.active = f.state.ticket;
  f.handlers.cancel = async (route) => {
    f.state.active = {
      ...f.state.ticket,
      version: 8,
      status: "called",
      calledAt: "2026-12-09T07:10:00.000Z",
      peopleAhead: 0,
    };
    await f.fail(route, "CONFLICT", 409);
  };
  await page.goto("/student/ticket");
  await page.getByRole("button", { name: "Cancel my ticket" }).click();
  await page.getByRole("button", { name: "Yes, cancel ticket" }).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText(
    "changed",
  );
  await expect(
    page.getByRole("heading", { name: "It’s your turn." }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Plans change. That’s okay." }),
  ).toHaveCount(0);
  expect(f.state.writes.at(-1)?.body).toEqual({ expectedVersion: 7 });
});

test("private fragment reads historical ticket, removes credential from URL and storage, and uses token cancellation", async ({
  page,
}) => {
  const f = await httpFixture(page);
  f.state.historical = f.state.ticket;
  await page.goto(`/student/ticket#ticket=${privateToken}`);
  await expect(page.getByTestId("ticket-number")).toHaveText("A023");
  await expect(page).toHaveURL("http://localhost:3000/student/ticket");
  expect(
    await page.evaluate(() =>
      JSON.stringify({ ...localStorage, ...sessionStorage }),
    ),
  ).not.toContain(privateToken);
  await page.getByRole("button", { name: "Cancel my ticket" }).click();
  await page.getByRole("button", { name: "Yes, cancel ticket" }).click();
  await expect(
    page.getByRole("heading", { name: "Plans change. That’s okay." }),
  ).toBeVisible();
  expect(f.state.writes.at(-1)?.path).toBe(
    `/api/tickets/${privateToken}/cancel`,
  );
});

test("Live failure shows unavailable with no synthetic state, controls, bootstrap or fallback", async ({
  page,
}) => {
  const { state } = await httpFixture(page);
  state.readsFail = true;
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/student");
  await expect(page.getByRole("main").getByRole("alert")).toContainText(
    "No Mock fallback",
  );
  await expect(
    page.getByText("Synthetic demo controls", { exact: false }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Get a Ticket", exact: true }),
  ).toHaveCount(0);
  expect(
    await page.evaluate(() =>
      Object.keys(localStorage).filter((k) => k.includes("synthetic")),
    ),
  ).toEqual([]);
  expect(state.writes).toEqual([]);
  expect(errors).toEqual([]);
});

test("Live Personal Agent stays unavailable without a synthetic conversation or approval write", async ({
  page,
}) => {
  const { state } = await httpFixture(page);
  await page.goto("/student/assistant");
  await expect(page.getByRole("log")).toContainText("not connected");
  await expect(
    page.getByRole("button", { name: "Can I get a ticket now?", exact: true }),
  ).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "Confirm ticket", exact: true }),
  ).toHaveCount(0);
  expect(state.writes).toEqual([]);
});

for (const width of [375, 390, 430, 768, 1440]) {
  test(`confirmation layout and keyboard containment at ${width}px`, async ({
    page,
  }, info) => {
    await httpFixture(page);
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/student");
    await openConfirmation(page);
    const dialog = page.getByRole("dialog");
    const box = await dialog.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(width);
    if (width < 768) expect(box!.y + box!.height).toBeCloseTo(900, 0);
    else expect(box!.y + box!.height / 2).toBeCloseTo(450, 0);
    await expect(
      page.getByRole("button", { name: "Confirm & Get Ticket" }),
    ).toBeInViewport();
    await page.getByRole("button", { name: "Confirm & Get Ticket" }).focus();
    await page.keyboard.press("Tab");
    expect(
      await dialog.evaluate((el) => el.contains(document.activeElement)),
    ).toBe(true);
    await page.keyboard.press("Shift+Tab");
    await expect(
      page.getByRole("button", { name: "Confirm & Get Ticket" }),
    ).toBeFocused();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    if (width === 390 || width === 1440) {
      await page.addStyleTag({
        content: "nextjs-portal { display: none !important; }",
      });
      await page.screenshot({
        path: info.outputPath(`issue-confirm-${width}.png`),
        fullPage: false,
      });
    }
    await page.keyboard.press("Escape");
    await expect(dialog).not.toBeVisible();
  });
}

test("staff-approved station announcement is shown verbatim on home and ticket pages", async ({
  page,
}) => {
  const { state } = await httpFixture(page);
  const text =
    "Synthetic notice: counter closes 10 minutes early today. Please come before 4:50 PM.";
  state.queue.announcement = text;
  await page.goto("/student");
  const note = page.getByRole("note", { name: "Station announcement" });
  await expect(note).toContainText(text);
  await openConfirmation(page);
  await confirm(page);
  await expect(page.getByTestId("ticket-number")).toHaveText("A023");
  await expect(
    page.getByRole("note", { name: "Station announcement" }),
  ).toContainText(text);
  expect(state.writes.some((w) => w.path.includes("announcement"))).toBe(false);
});

test("no announcement block when the station has none", async ({ page }) => {
  const { state } = await httpFixture(page);
  state.queue.announcement = null;
  await page.goto("/student");
  await expect(page.getByRole("heading", { level: 2 }).first()).toBeVisible();
  await expect(
    page.getByRole("note", { name: "Station announcement" }),
  ).toHaveCount(0);
});
