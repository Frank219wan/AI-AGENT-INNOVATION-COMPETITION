import { test, expect, type Page, type TestInfo } from "@playwright/test";
import path from "node:path";
import fs from "node:fs";

// Student-owned browser setup only; shared Playwright config stays untouched.
test.use({
  baseURL: "http://localhost:3000",
  channel: process.platform === "win32" ? "msedge" : undefined,
  viewport: { width: 390, height: 844 },
  reducedMotion: "reduce",
});
async function demoGoto(page: Page, route: string) {
  const url = new URL(route, "http://localhost:3000");
  url.searchParams.set("runtime", "mock");
  await page.goto(url.pathname + url.search);
}
async function confirmIssue(page: Page) {
  await page
    .getByRole("button", { name: "Confirm & Get Ticket", exact: true })
    .click();
}
async function evidence(page: Page, name: string, info: TestInfo) {
  const directory = process.env.STUDENT_SCREENSHOT_DIR;
  if (directory) fs.mkdirSync(directory, { recursive: true });
  // Omit the Next.js developer toolbar from evidence, not from product code.
  await page.addStyleTag({
    content: "nextjs-portal { display: none !important; }",
  });
  const file = directory
    ? path.join(directory, `${name}.png`)
    : info.outputPath(`${name}.png`);
  await page.evaluate(() => {
    window.scrollTo(0, 0);
    if (document.activeElement instanceof HTMLElement)
      document.activeElement.blur();
  });
  await page.screenshot({
    path: file,
    fullPage: (page.viewportSize()?.width ?? 1440) >= 768,
  });
  await info.attach(name, { path: file, contentType: "image/png" });
}
async function loaded(page: Page) {
  await expect(
    page.getByText("Demo updates connected", { exact: false }).first(),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Refresh queue" }).first(),
  ).toBeEnabled();
}
async function noOverflow(page: Page) {
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  for (const button of await page.getByRole("main").getByRole("button").all()) {
    if (await button.isVisible()) {
      const bounds = await button.boundingBox();
      if (bounds) {
        expect(bounds.width).toBeGreaterThanOrEqual(44);
        expect(bounds.height).toBeGreaterThanOrEqual(44);
      }
    }
  }
}

test("ordinary issuance prevents duplicate clicks, restores on refresh, and cancels only after confirmation", async ({
  page,
}, info) => {
  await demoGoto(page, "/student");
  await loaded(page);
  await evidence(page, "01-mobile-home", info);
  await page
    .getByRole("button", { name: "Get a Ticket", exact: true })
    .evaluate((button) => {
      if (button instanceof HTMLButtonElement) {
        button.click();
        button.click();
      }
    });
  await confirmIssue(page);
  await expect(page).toHaveURL(/\/student\/ticket\?runtime=mock$/);
  await expect(page.getByTestId("ticket-number")).toHaveText("A024");
  const identity = await page
    .getByRole("region", { name: "Your ticket" })
    .getAttribute("data-ticket-id");
  expect(identity).toBeTruthy();
  await page.reload();
  await expect(page.getByTestId("ticket-number")).toHaveText("A024");
  await expect(
    page.getByRole("region", { name: "Your ticket" }),
  ).toHaveAttribute("data-ticket-id", identity!);
  await expect(
    page.getByRole("button", { name: "Cancel my ticket" }),
  ).toBeEnabled();
  await page.getByRole("button", { name: "Cancel my ticket" }).click();
  await page.getByRole("button", { name: "Keep my ticket" }).click();
  await expect(page.getByRole("dialog")).not.toBeVisible();
  await page.getByRole("button", { name: "Cancel my ticket" }).click();
  await page.getByRole("button", { name: "Yes, cancel ticket" }).click();
  await expect(
    page.getByRole("heading", { name: "Ticket cancelled" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Cancel my ticket" }),
  ).toHaveCount(0);
  await page
    .getByRole("navigation", { name: "Mobile student navigation" })
    .getByRole("link", { name: "Home", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Get a Ticket", exact: true }),
  ).toBeEnabled();
});
test("waiting approach alert uses <=3; zero remains waiting", async ({
  page,
}, info) => {
  await demoGoto(page, "/student/ticket?demo=waiting");
  await loaded(page);
  await expect(
    page.getByText("Only 3 people ahead.", { exact: false }),
  ).toBeVisible();
  await evidence(page, "02-mobile-ticket-waiting", info);
  await demoGoto(page, "/student/ticket?demo=next");
  await loaded(page);
  await expect(
    page.getByText("You’re next in line.", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("You have not been called yet.", { exact: false }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Cancel my ticket" }),
  ).toBeVisible();
});
test("called and expired snapshots expose no cancellation controls", async ({
  page,
}, info) => {
  await demoGoto(page, "/student/ticket?demo=called");
  await loaded(page);
  await expect(
    page.getByRole("heading", { name: "It’s your turn." }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Cancel my ticket" }),
  ).toHaveCount(0);
  await evidence(page, "03-mobile-ticket-called", info);
  await demoGoto(page, "/student/ticket?demo=expired");
  await loaded(page);
  await expect(
    page.getByRole("heading", { name: "Ticket expired" }),
  ).toBeVisible();
  await expect(
    page
      .getByRole("region", { name: "Your ticket" })
      .getByText("Expired", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Cancel my ticket" }),
  ).toHaveCount(0);
  await evidence(page, "04-mobile-ticket-expired", info);
});
test("closed/paused stations disable issuance and explain why", async ({
  page,
}) => {
  await demoGoto(page, "/student?demo=closed");
  await loaded(page);
  await expect(
    page.getByRole("button", { name: "Get a Ticket", exact: true }),
  ).toBeDisabled();
  await expect(
    page
      .getByRole("region", { name: "Campus Parcel Station" })
      .getByText("Closed for today", { exact: true }),
  ).toBeVisible();
  await demoGoto(page, "/student?demo=paused");
  await loaded(page);
  await expect(
    page.getByRole("button", { name: "Get a Ticket", exact: true }),
  ).toBeDisabled();
  await expect(
    page.getByText("The counter is temporarily catching up.", { exact: false }),
  ).toBeVisible();
});
test("network failure has a working retry", async ({ page }) => {
  await demoGoto(page, "/student?demo=network-error");
  await expect(page.getByRole("main").getByRole("alert")).toContainText(
    "couldn’t refresh",
  );
  await page.getByRole("button", { name: "Retry refresh" }).click();
  await loaded(page);
  await expect(page.getByRole("main").getByRole("alert")).toHaveCount(0);
});
test("failed issuance can retry without allocating a duplicate ticket", async ({
  page,
}) => {
  await demoGoto(page, "/student?demo=issue-error");
  await loaded(page);
  await page.getByRole("button", { name: "Get a Ticket", exact: true }).click();
  await confirmIssue(page);
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText(
    "No ticket was issued",
  );
  await confirmIssue(page);
  await expect(page.getByTestId("ticket-number")).toHaveText("A024");
});
test("cancellation conflict refreshes the actual version and position", async ({
  page,
}) => {
  await demoGoto(page, "/student/ticket?demo=conflict");
  await loaded(page);
  await page.getByRole("button", { name: "Cancel my ticket" }).click();
  await page.getByRole("button", { name: "Yes, cancel ticket" }).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText(
    "queue changed",
  );
  await expect(
    page.getByText("You’re next in line.", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Cancel my ticket" }).click();
  await page.getByRole("button", { name: "Yes, cancel ticket" }).click();
  await expect(
    page.getByRole("heading", { name: "Ticket cancelled" }),
  ).toBeVisible();
});
test("assistant proposes without issuing and reports the actual result only after confirmation", async ({
  page,
  context,
}, info) => {
  await demoGoto(page, "/student/assistant");
  await loaded(page);
  await evidence(page, "05-mobile-ai-assistant", info);
  await page
    .getByRole("button", { name: "Can I get a ticket now?", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Join today’s queue" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Confirm ticket" }),
  ).toBeEnabled();
  const observer = await context.newPage();
  await demoGoto(observer, "/student/ticket");
  await expect(
    observer.getByRole("heading", { name: "No active ticket" }),
  ).toBeVisible();
  await observer.close();
  await evidence(page, "06-mobile-agent-confirmation", info);
  await page.getByRole("button", { name: "Confirm ticket" }).click();
  await expect(page.getByRole("log")).toContainText(
    "Your synthetic ticket is A024 — Waiting",
  );
  await expect(
    page.getByRole("button", { name: "Confirm ticket" }),
  ).toHaveCount(0);
  await page
    .getByRole("navigation", { name: "Mobile student navigation" })
    .getByRole("link", { name: "My Ticket", exact: true })
    .click();
  await expect(page.getByTestId("ticket-number")).toHaveText("A024");
});
test("decline never issues a ticket", async ({ page }) => {
  await demoGoto(page, "/student/assistant");
  await loaded(page);
  await page
    .getByRole("button", { name: "Can I get a ticket now?", exact: true })
    .click();
  await page.getByRole("button", { name: "Decline", exact: true }).click();
  await expect(page.getByRole("log")).toContainText("Proposal declined");
  await demoGoto(page, "/student/ticket");
  await expect(
    page.getByRole("heading", { name: "No active ticket" }),
  ).toBeVisible();
});
test("a new conversation after cancellation and reload issues a fresh ticket", async ({
  page,
}) => {
  await demoGoto(page, "/student/assistant");
  await loaded(page);
  await page
    .getByRole("button", { name: "Can I get a ticket now?", exact: true })
    .click();
  await page.getByRole("button", { name: "Confirm ticket" }).click();
  await expect(page.getByRole("log")).toContainText(
    "Your synthetic ticket is A024",
  );
  await page
    .getByRole("navigation", { name: "Mobile student navigation" })
    .getByRole("link", { name: "My Ticket", exact: true })
    .click();
  await page.getByRole("button", { name: "Cancel my ticket" }).click();
  await page.getByRole("button", { name: "Yes, cancel ticket" }).click();
  await expect(
    page.getByRole("heading", { name: "Ticket cancelled" }),
  ).toBeVisible();
  await demoGoto(page, "/student/assistant");
  await loaded(page);
  await page
    .getByRole("button", { name: "Can I get a ticket now?", exact: true })
    .click();
  await page.getByRole("button", { name: "Confirm ticket" }).click();
  await expect(page.getByRole("log")).toContainText(
    "Your synthetic ticket is A025 — Waiting",
  );
});
test("expired proposals require a fresh proposal", async ({ page }) => {
  await page.clock.install();
  await demoGoto(page, "/student/assistant");
  await loaded(page);
  await page
    .getByRole("button", { name: "Can I get a ticket now?", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Confirm ticket" }),
  ).toBeEnabled();
  await page.clock.fastForward(120_001);
  await expect(
    page.getByText("Proposal expired. Ask for a new proposal to continue."),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Confirm ticket" }),
  ).toHaveCount(0);
});
test("Agent failure preserves ordinary ticketing", async ({ page }) => {
  await demoGoto(page, "/student/assistant?demo=agent-unavailable");
  await loaded(page);
  await page
    .getByRole("button", { name: "How long is the queue?", exact: true })
    .click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText(
    "demo assistant is unavailable",
  );
  await page.getByRole("link", { name: "Use ordinary ticketing" }).click();
  await page.getByRole("button", { name: "Get a Ticket", exact: true }).click();
  await confirmIssue(page);
  await expect(page.getByTestId("ticket-number")).toHaveText("A024");
});
test("closing boundary expires a visible waiting ticket", async ({ page }) => {
  await page.clock.install();
  await demoGoto(page, "/student/ticket?demo=waiting");
  await loaded(page);
  await expect(
    page.getByRole("button", { name: "Cancel my ticket" }),
  ).toBeVisible();
  const asOf = await page
    .locator("time[datetime]")
    .first()
    .getAttribute("datetime");
  expect(asOf).toBeTruthy();
  await page.clock.fastForward(
    Date.parse("2026-12-10T17:00:00+08:00") - Date.parse(asOf!) + 50,
  );
  await page.clock.runFor(350);
  await expect(
    page.getByRole("heading", { name: "Ticket expired" }),
  ).toBeVisible();
});
test("next-day reload does not restore an active old ticket and restarts at A001", async ({
  page,
}) => {
  await demoGoto(page, "/student");
  await loaded(page);
  await page.getByRole("button", { name: "Get a Ticket", exact: true }).click();
  await confirmIssue(page);
  await expect(page.getByTestId("ticket-number")).toHaveText("A024");
  await page.evaluate(() =>
    localStorage.setItem(
      "parcelflow.student.synthetic.v1.home.clock",
      JSON.stringify({
        synthetic: new Date("2026-12-11T14:00:00+08:00").getTime(),
        real: Date.now(),
      }),
    ),
  );
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Ticket expired" }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Back to the queue" }).click();
  await page.getByRole("button", { name: "Get a Ticket", exact: true }).click();
  await confirmIssue(page);
  await expect(page.getByTestId("ticket-number")).toHaveText("A001");
});
test("demo disconnect/reconnect shows freshness state and refetches", async ({
  page,
}) => {
  await demoGoto(page, "/student/ticket?demo=waiting");
  await loaded(page);
  await page.getByText("Synthetic demo controls", { exact: false }).click();
  await page.getByRole("button", { name: "Disconnect demo" }).click();
  await expect(
    page.getByText("Connection interrupted.", { exact: false }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Reconnect demo" }).click();
  await loaded(page);
  await expect(
    page.getByText("Connection interrupted.", { exact: false }),
  ).toHaveCount(0);
});

for (const width of [375, 390, 430, 768, 1440]) {
  for (const route of [
    "/student",
    "/student/ticket?demo=waiting",
    "/student/assistant",
  ]) {
    test(`responsive ${width}px ${route}`, async ({ page }, info) => {
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      await page.setViewportSize({ width, height: 900 });
      await demoGoto(page, route);
      await loaded(page);
      await noOverflow(page);
      const navigation = page.getByRole("navigation", {
        name: width < 768 ? "Mobile student navigation" : "Student navigation",
      });
      await expect(navigation).toBeVisible();
      await expect(
        navigation.getByRole("link", { name: "AI Assistant", exact: false }),
      ).toHaveCount(0);
      if (route === "/student") {
        await expect(
          page.getByRole("link", { name: "AI Pickup Assistant" }),
        ).toBeVisible();
        await expect(
          page.getByRole("button", { name: "Get a Ticket", exact: true }),
        ).toBeInViewport();
        await page
          .getByRole("button", { name: "Get a Ticket", exact: true })
          .click();
        await confirmIssue(page);
        await expect(page.getByTestId("ticket-number")).toHaveText("A024");
      } else if (route.includes("ticket")) {
        await page.getByRole("button", { name: "Cancel my ticket" }).click();
        await expect(page.getByRole("dialog")).toBeInViewport();
        await page.getByRole("button", { name: "Keep my ticket" }).click();
        await expect(page.getByRole("dialog")).toHaveCount(0);
      } else {
        await page
          .getByRole("button", { name: "How long is the queue?", exact: true })
          .click();
        await expect(page.getByRole("log")).toContainText("waiting");
      }
      await noOverflow(page);
      await navigation.getByRole("link", { name: "Home", exact: true }).click();
      await expect(page).toHaveURL(/\/student\?runtime=mock(?:&demo=[\w-]+)?$/);
      expect(errors).toEqual([]);
      if (width === 1440 && route === "/student")
        await evidence(page, "07-desktop-home", info);
    });
  }
}

test("home assistant ball drags within the viewport and still opens by click or keyboard", async ({
  page,
}) => {
  await demoGoto(page, "/student");
  await loaded(page);
  const ball = page.getByRole("link", { name: "AI Pickup Assistant" });
  const before = await ball.boundingBox();
  expect(before).not.toBeNull();
  await page.mouse.move(before!.x + 36, before!.y + 36);
  await page.mouse.down();
  await page.mouse.move(48, 260, { steps: 8 });
  await page.mouse.up();
  await expect(page).toHaveURL(/\/student\?runtime=mock$/);
  const after = await ball.boundingBox();
  expect(after).not.toBeNull();
  expect(after!.x).toBeLessThan(before!.x - 30);
  expect(after!.x).toBeGreaterThanOrEqual(0);
  expect(after!.y).toBeGreaterThanOrEqual(0);
  expect(after!.x + after!.width).toBeLessThanOrEqual(390);
  await ball.focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/student\/assistant\?runtime=mock$/);
});

test("readable storage with failed writes retains issue and cancellation in the session", async ({
  page,
}) => {
  await demoGoto(page, "/student");
  await loaded(page);
  await page.evaluate(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException("Quota exceeded", "QuotaExceededError");
    };
  });
  await page.getByRole("button", { name: "Get a Ticket", exact: true }).click();
  await confirmIssue(page);
  await expect(page.getByTestId("ticket-number")).toHaveText("A024");
  const ticket = page.getByRole("region", { name: "Your ticket" });
  const id = await ticket.getAttribute("data-ticket-id");
  expect(id).toBeTruthy();
  await expect(
    page.getByText("Browser storage is unavailable.", { exact: false }),
  ).toContainText("refresh recovery is unavailable");
  await expect(
    page.getByText(
      "Keep this page open. This ticket is stored only for this session; refresh recovery is unavailable.",
      { exact: true },
    ),
  ).toBeVisible();
  await expect(
    page.getByText("Saved in this browser", { exact: true }),
  ).toHaveCount(0);
  await page
    .getByRole("button", { name: "Refresh queue", exact: true })
    .first()
    .click();
  await expect(ticket).toHaveAttribute("data-ticket-id", id!);
  await page.getByRole("button", { name: "Cancel my ticket" }).click();
  await page.getByRole("button", { name: "Yes, cancel ticket" }).click();
  await expect(
    page.getByRole("heading", { name: "Ticket cancelled" }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Refresh queue", exact: true })
    .first()
    .click();
  await expect(
    page.getByRole("button", { name: "Cancel my ticket" }),
  ).toHaveCount(0);
  await expect(page.getByTestId("ticket-number")).toHaveText("A024");
  await expect(ticket).toHaveAttribute("data-ticket-id", id!);
});

for (const agent of [false, true]) {
  test(`${agent ? "Agent" : "ordinary"} confirmed issue survives failed follow-up read and recovers the same ticket`, async ({
    page,
  }) => {
    await demoGoto(
      page,
      `${agent ? "/student/assistant" : "/student"}?demo=issue-read-error`,
    );
    await loaded(page);
    if (agent) {
      await page
        .getByRole("button", { name: "Can I get a ticket now?", exact: true })
        .click();
      await page.getByRole("button", { name: "Confirm ticket" }).click();
      await expect(page.getByRole("log")).toContainText(
        "Your synthetic ticket is A024",
      );
    } else {
      await page
        .getByRole("button", { name: "Get a Ticket", exact: true })
        .click();
      await confirmIssue(page);
    }
    await expect(page.getByRole("main").getByRole("alert")).toContainText(
      "couldn’t refresh",
    );
    await expect(
      page.getByText("Ticket A024 is confirmed.", { exact: false }),
    ).toBeVisible();
    if (agent)
      await page
        .getByRole("navigation", { name: "Mobile student navigation" })
        .getByRole("link", { name: "My Ticket", exact: true })
        .click();
    await expect(page.getByTestId("ticket-number")).toHaveText("A024");
    const id = await page
      .getByRole("region", { name: "Your ticket" })
      .getAttribute("data-ticket-id");
    expect(id).toBeTruthy();
    await page
      .getByRole("button", { name: "Retry refresh", exact: true })
      .click();
    await expect(page.getByRole("main").getByRole("alert")).toHaveCount(0);
    await expect(
      page.getByRole("region", { name: "Your ticket" }),
    ).toHaveAttribute("data-ticket-id", id!);
    await expect(
      page.getByText("Ticket A024 is confirmed.", { exact: false }),
    ).toHaveCount(0);
  });
}

test("confirmed cancellation survives failed follow-up read", async ({
  page,
}) => {
  await demoGoto(page, "/student/ticket?demo=cancel-read-error");
  await loaded(page);
  const id = await page
    .getByRole("region", { name: "Your ticket" })
    .getAttribute("data-ticket-id");
  expect(id).toBeTruthy();
  await page.getByRole("button", { name: "Cancel my ticket" }).click();
  await page.getByRole("button", { name: "Yes, cancel ticket" }).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText(
    "couldn’t refresh",
  );
  await expect(
    page.getByText("Cancellation confirmed for", { exact: false }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Ticket cancelled" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Cancel my ticket" }),
  ).toHaveCount(0);
  await page
    .getByRole("button", { name: "Retry refresh", exact: true })
    .click();
  await expect(page.getByRole("main").getByRole("alert")).toHaveCount(0);
  await expect(
    page.getByRole("heading", { name: "Ticket cancelled" }),
  ).toBeVisible();
});

test("unknown write without recovered evidence never claims success or permits another issue", async ({
  page,
}) => {
  await demoGoto(page, "/student?demo=issue-unknown-empty");
  await loaded(page);
  await page.getByRole("button", { name: "Get a Ticket", exact: true }).click();
  await confirmIssue(page);
  await page.getByRole("button", { name: "Close ticket confirmation" }).click();
  await expect(
    page.getByText("No success has been assumed.", { exact: false }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Get a Ticket", exact: true }),
  ).toBeDisabled();
  await page
    .getByRole("button", { name: "Retry recovery", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Retry recovery", exact: true }),
  ).toBeEnabled();
  await expect(
    page.getByRole("button", { name: "Get a Ticket", exact: true }),
  ).toBeDisabled();
  await expect(page.getByTestId("ticket-number")).toHaveCount(0);
});

test("unknown committed write is reported only after authoritative recovery", async ({
  page,
}) => {
  await page.clock.install();
  await demoGoto(page, "/student?demo=issue-unknown");
  await loaded(page);
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000));
  await page.getByRole("button", { name: "Get a Ticket", exact: true }).click();
  await confirmIssue(page);
  // Preflight + issue each take 280ms; stop before the recovery read resolves.
  await page.clock.runFor(600);
  await page.getByRole("button", { name: "Close ticket confirmation" }).click();
  await expect(
    page.getByText("No success has been assumed.", { exact: false }),
  ).toBeVisible();
  await page.clock.runFor(300);
  await page
    .getByRole("link", { name: "View my ticket · A024", exact: true })
    .click();
  await expect(page.getByTestId("ticket-number")).toHaveText("A024");
  const id = await page
    .getByRole("region", { name: "Your ticket" })
    .getAttribute("data-ticket-id");
  expect(id).toBeTruthy();
  await page.reload();
  await page.clock.runFor(600);
  await expect(
    page.getByRole("region", { name: "Your ticket" }),
  ).toHaveAttribute("data-ticket-id", id!);
  await expect(
    page.getByText("No success has been assumed.", { exact: false }),
  ).toHaveCount(0);
});
