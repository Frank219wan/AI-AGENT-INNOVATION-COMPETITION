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
    page.getByRole("dialog", { name: "Join the queue?" }),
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
    page.getByRole("heading", { name: "Ticket cancelled" }),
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
    page.getByRole("heading", { name: "Ticket cancelled" }),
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
    page.getByRole("heading", { name: "Ticket cancelled" }),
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

test("Live Agent consultation uses the cookie-bound endpoint in both languages without issuing", async ({
  page,
}, info) => {
  const { state } = await httpFixture(page);
  const consults: { body: Record<string, unknown>; cookie?: string }[] = [];
  await page.route("**/api/agent/consult", async (route) => {
    const body = route.request().postDataJSON() as Record<string, unknown>;
    consults.push({ body, cookie: route.request().headers().cookie });
    const wantsTicket = /ticket|取号/i.test(String(body.message));
    const now = new Date().toISOString();
    await route.fulfill({
      json: {
        data: {
          reply: wantsTicket
            ? "A ticket can be requested now after you review and explicitly confirm the exact action. This does not reserve a pickup time."
            : "No ticket request is prepared. Check the warnings and refresh the queue or choose another valid operating day.",
          warnings: [
            "Wait uses an assumed service duration, so timing is uncertain.",
          ],
          estimatedCallAt: null,
          estimate: {
            minutes: 11,
            basis: "fallback",
            sampleSize: 0,
            remainingCalledMinutes: 1,
            dataProvenance: "synthetic test response",
            uncertainty: "Assumed duration",
            caveat: "Not a promise",
            asOf: now,
          },
          suggestedWindow: null,
          proposal: wantsTicket
            ? {
                action: "issue_ticket",
                stationId: state.queue.stationId,
                stationName: state.queue.stationName,
                queueVersion: state.queue.version,
                operatingDate: state.queue.operatingDate,
                createdAt: now,
                expiresAt: new Date(Date.now() + 120_000).toISOString(),
                requiresHumanConfirmation: true,
              }
            : null,
          hasActiveTicket: false,
          aiStatus: "not_configured",
          queueAsOf: now,
        },
      },
    });
  });
  await page.goto("/student/assistant");
  await expect(page.getByRole("log")).toContainText("Hi! Ask about");
  await page
    .getByRole("button", { name: "How long is the queue?", exact: true })
    .click();
  await expect(page.getByRole("log")).toContainText(
    "No ticket request is prepared",
  );
  await expect(page.getByRole("log")).toContainText(
    "AI model is not configured",
  );
  await page.screenshot({
    path: info.outputPath("live-agent-en-controlled.png"),
  });
  await page.getByRole("button", { name: "简体中文" }).click();
  await expect(
    page.getByRole("button", { name: "我可以现在取号吗？", exact: true }),
  ).toBeEnabled();
  await page
    .getByRole("button", { name: "我可以现在取号吗？", exact: true })
    .click();
  await expect(page.getByRole("log")).toContainText("你核对并明确确认");
  await expect(page.getByRole("log")).toContainText("大模型");
  await page.screenshot({
    path: info.outputPath("live-agent-zh-controlled.png"),
  });
  await expect(
    page.getByRole("button", { name: "确认取号提案", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "English" }).click();
  await expect(
    page.getByRole("button", { name: "Confirm ticket", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "简体中文" }).click();
  await expect(
    page.getByRole("button", { name: "确认取号提案", exact: true }),
  ).toBeVisible();
  expect(state.writes.map((request) => request.path)).toEqual([
    "/api/browser-session",
  ]);
  await page.getByRole("button", { name: "拒绝", exact: true }).click();
  await expect(page.getByRole("log")).toContainText("已拒绝提案");
  expect(consults).toHaveLength(2);
  expect(consults.map((request) => request.body.locale)).toEqual(["en", "zh"]);
  expect(consults.map((request) => request.body.stationId)).toEqual([
    state.queue.stationId,
    state.queue.stationId,
  ]);
  expect(
    consults.every((request) => request.cookie?.includes("pf_browser=")),
  ).toBe(true);
  expect(state.writes.map((request) => request.path)).toEqual([
    "/api/browser-session",
  ]);
});

test("Live Agent renders model Markdown as safe React elements", async ({
  page,
}) => {
  const { state } = await httpFixture(page);
  await page.route("**/api/agent/consult", async (route) => {
    const now = new Date().toISOString();
    await route.fulfill({
      json: {
        data: {
          reply:
            "# Pickup plan\n**Queue** is moving.\n- Keep your ticket\n- Wait for the call\nNext line\nSecond line\n<script>alert(1)</script>",
          warnings: [],
          estimatedCallAt: null,
          estimate: {
            minutes: null,
            basis: "fallback",
            sampleSize: 0,
            remainingCalledMinutes: 0,
            dataProvenance: "synthetic",
            uncertainty: "estimate",
            caveat: "Not a promise",
            asOf: now,
          },
          suggestedWindow: null,
          proposal: null,
          hasActiveTicket: false,
          aiStatus: "completed",
          queueAsOf: now,
        },
      },
    });
  });
  await page.goto("/student/assistant");
  await page
    .getByRole("button", { name: "How long is the queue?", exact: true })
    .click();
  const log = page.getByRole("log");
  await expect(log.getByRole("heading", { name: "Pickup plan" })).toBeVisible();
  await expect(log.locator("strong")).toContainText("Queue");
  await expect(log.locator("li")).toHaveText([
    "Keep your ticket",
    "Wait for the call",
  ]);
  await expect(
    log.locator("p").filter({ hasText: "Next line" }).locator("br"),
  ).toHaveCount(2);
  await expect(log).toContainText("Second line");
  await expect(log).toContainText("<script>alert(1)</script>");
  await expect(log.locator("script")).toHaveCount(0);
  expect(state.writes.map((request) => request.path)).toEqual([
    "/api/browser-session",
  ]);
});

test("Live Agent tolerates queue-version drift, then approves, issues once and recovers My Ticket", async ({
  page,
}) => {
  await page.clock.install({ time: new Date("2026-12-09T06:10:00.000Z") });
  const { state } = await httpFixture(page);
  const requests: { path: string; body: unknown; key?: string }[] = [];
  await page.route("**/api/agent/*", async (route) => {
    const path = new URL(route.request().url()).pathname;
    requests.push({
      path,
      body: route.request().postDataJSON(),
      key: route.request().headers()["idempotency-key"],
    });
    if (path === "/api/agent/consult") {
      const now = new Date("2026-12-09T06:10:00.000Z").toISOString();
      return route.fulfill({
        json: {
          data: {
            reply: "Review this action before joining the queue.",
            warnings: [],
            estimatedCallAt: null,
            estimate: {
              minutes: 10,
              basis: "fallback",
              sampleSize: 0,
              remainingCalledMinutes: 0,
              dataProvenance: "synthetic",
              uncertainty: "estimate",
              caveat: "Not a promise",
              asOf: now,
            },
            suggestedWindow: null,
            hasActiveTicket: false,
            aiStatus: "not_configured",
            queueAsOf: now,
            proposal: {
              action: "issue_ticket",
              stationId: state.queue.stationId,
              stationName: state.queue.stationName,
              queueVersion: state.queue.version,
              operatingDate: state.queue.operatingDate,
              createdAt: now,
              expiresAt: "2026-12-09T06:12:00.000Z",
              requiresHumanConfirmation: true,
            },
          },
        },
      });
    }
    if (path === "/api/agent/issue-approval")
      return route.fulfill({
        status: 201,
        json: {
          data: {
            approvalId: "11111111-1111-4111-8111-111111111111",
            action: "issue_ticket",
            expiresAt: "2026-12-09T06:12:00.000Z",
          },
        },
      });
    if (path === "/api/agent/issue-ticket") {
      state.active = state.ticket;
      state.historical = state.ticket;
      return route.fulfill({
        status: 201,
        json: { data: { ticket: state.ticket, token: privateToken } },
      });
    }
    throw new Error(`Unexpected Agent route: ${path}`);
  });
  await page.goto("/student/assistant");
  await page
    .getByRole("button", { name: "Can I get a ticket now?", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Confirm ticket", exact: true }),
  ).toBeVisible();
  expect(requests.map((r) => r.path)).toEqual(["/api/agent/consult"]);
  await expect(page.getByRole("log")).not.toContainText("Queue version");
  // A different student may join the queue after this proposal. The server
  // decides if the approved write is still valid; version drift alone is safe.
  state.queue.version += 1;
  await page
    .getByRole("button", { name: "Confirm ticket", exact: true })
    .evaluate((button: HTMLButtonElement) => {
      button.click();
      button.click();
    });
  await expect(page.getByRole("log")).toContainText("Ticket A023 is confirmed");
  expect(requests.map((r) => r.path)).toEqual([
    "/api/agent/consult",
    "/api/agent/issue-approval",
    "/api/agent/issue-ticket",
  ]);
  expect(requests[1].body).toEqual({ stationId: state.queue.stationId });
  expect(requests[2].body).toEqual({
    stationId: state.queue.stationId,
    approvalId: "11111111-1111-4111-8111-111111111111",
  });
  expect(requests[2].key).toMatch(/^student-agent-.{36}$/);
  expect(state.writes.filter((r) => r.path === "/api/tickets")).toHaveLength(0);
  await page.goto("/student/ticket");
  await expect(page.getByTestId("ticket-number")).toHaveText("A023");
  await page.reload();
  await expect(
    page.getByRole("region", { name: "Your ticket" }),
  ).toHaveAttribute("data-ticket-id", state.ticket.id);
});

test("Live Agent approval expiring during the response cannot issue a ticket", async ({
  page,
}) => {
  await page.clock.install({ time: new Date("2026-12-09T06:10:00.000Z") });
  const { state } = await httpFixture(page);
  let releaseApproval!: () => void;
  const approvalGate = new Promise<void>((resolve) => {
    releaseApproval = resolve;
  });
  let approvalRequested!: () => void;
  const approvalSeen = new Promise<void>((resolve) => {
    approvalRequested = resolve;
  });
  const writes: string[] = [];
  await page.route("**/api/agent/*", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/agent/consult")
      return route.fulfill({
        json: {
          data: {
            reply: "Please review the proposal.",
            warnings: [],
            estimatedCallAt: null,
            estimate: {
              minutes: 10,
              basis: "fallback",
              sampleSize: 0,
              remainingCalledMinutes: 0,
              dataProvenance: "synthetic",
              uncertainty: "estimate",
              caveat: "Not a promise",
              asOf: "2026-12-09T06:10:00.000Z",
            },
            suggestedWindow: null,
            hasActiveTicket: false,
            aiStatus: "not_configured",
            queueAsOf: "2026-12-09T06:10:00.000Z",
            proposal: {
              action: "issue_ticket",
              stationId: state.queue.stationId,
              stationName: state.queue.stationName,
              queueVersion: state.queue.version,
              operatingDate: state.queue.operatingDate,
              createdAt: "2026-12-09T06:10:00.000Z",
              expiresAt: "2026-12-09T06:14:00.000Z",
              requiresHumanConfirmation: true,
            },
          },
        },
      });
    if (path === "/api/agent/issue-approval") {
      writes.push(path);
      approvalRequested();
      await approvalGate;
      return route.fulfill({
        status: 201,
        json: {
          data: {
            approvalId: "11111111-1111-4111-8111-111111111111",
            action: "issue_ticket",
            expiresAt: "2026-12-09T06:12:00.000Z",
          },
        },
      });
    }
    writes.push(path);
    throw new Error("Expired approval reached Agent issuance");
  });
  await page.goto("/student/assistant");
  await page
    .getByRole("button", { name: "Can I get a ticket now?", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Confirm ticket", exact: true })
    .click();
  await approvalSeen;
  await page.clock.setFixedTime(new Date("2026-12-09T06:12:01.000Z"));
  releaseApproval();
  await expect(page.getByRole("main").getByRole("alert")).toContainText(
    "approval expired",
  );
  expect(writes).toEqual(["/api/agent/issue-approval"]);
  expect(state.active).toBeNull();
});

test("Live Agent rate limit blocks immediate replay and keeps ordinary ticketing available", async ({
  page,
}) => {
  const { state } = await httpFixture(page);
  let consultCount = 0;
  await page.route("**/api/agent/consult", async (route) => {
    consultCount++;
    await route.fulfill({
      status: 429,
      headers: { "Retry-After": "12" },
      json: {
        error: {
          code: "RATE_LIMITED",
          message: "Too many Agent requests",
          requestId: "synthetic-consult-limit",
        },
      },
    });
  });
  await page.goto("/student/assistant");
  await page
    .getByRole("button", { name: "How long is the queue?", exact: true })
    .click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText(
    "Retry after 12 seconds",
  );
  await page.getByRole("button", { name: "Retry message" }).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText(
    "Too many Agent requests",
  );
  expect(consultCount).toBe(1);
  expect(state.writes.map((request) => request.path)).toEqual([
    "/api/browser-session",
  ]);
  await page.getByRole("link", { name: "Use ordinary ticketing" }).click();
  await expect(
    page.getByRole("button", { name: "Get a Ticket", exact: true }),
  ).toBeEnabled();
});

test("Live Agent service failure never substitutes a synthetic conversation", async ({
  page,
}) => {
  const { state } = await httpFixture(page);
  await page.route("**/api/agent/consult", async (route) => {
    await route.fulfill({
      status: 503,
      json: {
        error: {
          code: "UPSTREAM_UNAVAILABLE",
          message: "Agent is unavailable; ordinary ticketing still works",
          requestId: "synthetic-consult-failure",
        },
      },
    });
  });
  await page.goto("/student/assistant");
  await page
    .getByRole("button", { name: "How long is the queue?", exact: true })
    .click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText(
    "Ordinary ticketing still works",
  );
  await expect(page.getByRole("log")).not.toContainText(
    "There are 5 people waiting",
  );
  await expect(
    page.getByText("Synthetic demo controls", { exact: false }),
  ).toHaveCount(0);
  expect(state.writes.map((request) => request.path)).toEqual([
    "/api/browser-session",
  ]);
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
