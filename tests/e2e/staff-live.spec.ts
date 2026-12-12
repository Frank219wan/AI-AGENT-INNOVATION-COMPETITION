import { expect, test, type Page } from "@playwright/test";

// Matches the reserved origin in the dedicated Playwright configuration.
const supabaseOrigin = "https://supabase-e2e.invalid";
const stationId = "00000000-0000-4000-8000-000000000001";
const staffId = "00000000-0000-4000-8000-000000000010";
const approvalId = "00000000-0000-4000-8000-000000000020";
const announcementId = "00000000-0000-4000-8000-000000000021";
const stationName = "Synthetic live queue station";
const operatingDate = "2026-12-11";
const asOf = `${operatingDate}T08:55:00.000Z`;
const exactText = " Closing notice.\n  Please check your ticket. ";

function tokenPart(value: object) {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

function ticket(number: number, status: "waiting" | "called" | "completed") {
  return {
    id: `00000000-0000-4000-8000-${String(number).padStart(12, "0")}`,
    displayNumber: `A${String(number).padStart(3, "0")}`,
    status,
    version: 1,
    createdAt: `${operatingDate}T08:20:00.000Z`,
    calledAt: null,
    skipEligibleAt: null,
    completedAt: null,
    updatedAt: asOf,
    operatingDate,
  };
}

function snapshot(version: number, waitingCount: number) {
  return {
    stationId,
    stationName,
    role: "staff",
    operatingDate,
    operatingStatus: "open",
    asOf,
    updatedAt: asOf,
    pauseReason: null,
    version,
    current: {
      ...ticket(16, "called"),
      calledAt: `${operatingDate}T08:54:00.000Z`,
      skipEligibleAt: `${operatingDate}T08:57:00.000Z`,
    },
    waitingCount,
    waiting: Array.from({ length: waitingCount }, (_, index) =>
      ticket(17 + index, "waiting"),
    ),
    recent: [50, 45, 40, 35, 30].map((minute, index) => ({
      ...ticket(15 - index, "completed"),
      calledAt: `${operatingDate}T08:${minute - 2}:00.000Z`,
      completedAt: `${operatingDate}T08:${minute}:00.000Z`,
      updatedAt: `${operatingDate}T08:${minute}:00.000Z`,
    })),
    counts: { completed: 5, cancelled: 0, skipped: 0, expired: 0 },
  };
}

async function openLiveOperations(
  page: Page,
  { mismatchedApproval = false } = {},
) {
  let version = 42;
  let waitingCount = 18;
  const expiresAt = Math.floor(Date.now() / 1000) + 3600;
  const accessToken = [
    tokenPart({ alg: "HS256", typ: "JWT" }),
    tokenPart({ sub: staffId, role: "authenticated", exp: expiresAt }),
    "synthetic-test-signature",
  ].join(".");
  const writes: {
    path: string;
    body: unknown;
    authorization: string | undefined;
  }[] = [];
  const reads: (string | undefined)[] = [];
  const corsHeaders = {
    "access-control-allow-origin": "*",
    "access-control-allow-headers": "*",
    "access-control-allow-methods": "GET, POST, OPTIONS",
  };

  await page.route(`${supabaseOrigin}/**`, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() === "OPTIONS")
      return route.fulfill({ status: 204, headers: corsHeaders });
    if (
      request.method() !== "POST" ||
      url.pathname !== "/auth/v1/token" ||
      url.searchParams.get("grant_type") !== "password"
    )
      return route.abort();

    return route.fulfill({
      headers: corsHeaders,
      json: {
        access_token: accessToken,
        refresh_token: "synthetic-staff-refresh-token",
        expires_in: 3600,
        expires_at: expiresAt,
        token_type: "bearer",
        user: {
          id: staffId,
          aud: "authenticated",
          role: "authenticated",
          email: "staff@example.invalid",
          app_metadata: { provider: "email" },
          user_metadata: {},
          created_at: asOf,
        },
      },
    });
  });
  await page.routeWebSocket(
    "wss://supabase-e2e.invalid/realtime/v1/websocket**",
    (socket) => socket.close(),
  );

  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const authorization = request.headers().authorization;
    if (request.method() === "GET" && path === "/api/staff/queue") {
      reads.push(authorization);
      return route.fulfill({ json: { data: snapshot(version, waitingCount) } });
    }
    if (request.method() === "GET" && path === "/api/staff/announcements") {
      reads.push(authorization);
      return route.fulfill({
        json: { data: { announcement: null, queueVersion: version } },
      });
    }
    if (request.method() !== "POST") return route.abort();
    const body = request.postDataJSON() as Record<string, unknown>;
    writes.push({ path, body, authorization });
    if (path === "/api/staff/announcements/approval") {
      return route.fulfill({
        status: 201,
        json: {
          data: {
            approvalId,
            action: "publish_announcement",
            text: mismatchedApproval ? exactText.trim() : body.text,
            expiresAt: `${operatingDate}T08:57:00.000Z`,
          },
        },
      });
    }
    if (path === "/api/staff/announcements") {
      return route.fulfill({
        status: 201,
        json: {
          data: {
            announcement: {
              id: announcementId,
              text: body.text,
              status: "published",
              publishedAt: asOf,
            },
            queueVersion: version + 1,
          },
        },
      });
    }
    return route.abort();
  });

  await page.goto("/staff");
  await page.getByLabel("Staff email").fill("staff@example.invalid");
  await page.getByLabel("Password", { exact: true }).fill("synthetic-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: stationName })).toBeVisible();
  await page
    .getByRole("button", { name: "Operations Agent", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Shift analysis" }),
  ).toBeVisible();

  return {
    writes,
    reads,
    authorization: `Bearer ${accessToken}`,
    async advanceQueue() {
      version += 1;
      waitingCount -= 1;
      await page.evaluate(() => {
        document.dispatchEvent(new Event("visibilitychange"));
      });
    },
  };
}

function estimatedTimeToCall(page: Page) {
  return page
    .getByText("Estimated time to call", { exact: true })
    .locator("..")
    .locator("dd");
}

function announcementRequests(authorization: string, expectedVersion: number) {
  return [
    {
      path: "/api/staff/announcements/approval",
      body: { text: exactText, stationId },
      authorization,
    },
    {
      path: "/api/staff/announcements",
      body: { text: exactText, approvalId, expectedVersion },
      authorization,
    },
  ];
}

test("live Operations analyzes the staff queue and sends announcements only after explicit approval", async ({
  page,
}) => {
  const { writes, reads, authorization } = await openLiveOperations(page);
  expect(reads).toContain(authorization);
  await expect(estimatedTimeToCall(page)).toHaveText("37 min");
  await expect(
    page.getByText(
      "Median service pace is 2 min per pickup from 5 valid completions.",
    ),
  ).toBeVisible();

  const draft = page.getByLabel("Announcement text");
  await expect(draft).toHaveValue(/Some customers in the current queue/);
  await draft.fill(exactText);
  expect(writes).toEqual([]);

  const review = page.getByRole("button", { name: "Review announcement" });
  const dialog = page.getByRole("dialog");
  await review.click();
  await expect(
    dialog.getByText(
      `Confirm this exact text for publication to ${stationName}.`,
      { exact: true },
    ),
  ).toBeVisible();
  expect(await dialog.locator("blockquote").textContent()).toBe(exactText);
  expect(writes).toEqual([]);
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect(writes).toEqual([]);

  await review.click();
  await dialog.getByRole("button", { name: "Approve and publish" }).click();
  await expect(
    page.getByText("Announcement published to the station.", { exact: true }),
  ).toBeVisible();
  expect(await page.locator(".pf-published li p").textContent()).toBe(
    exactText,
  );
  expect(writes).toEqual(announcementRequests(authorization, 42));
});

test("live Operations does not publish if the approval echoes different text", async ({
  page,
}) => {
  const { writes, authorization } = await openLiveOperations(page, {
    mismatchedApproval: true,
  });
  await page.getByLabel("Announcement text").fill(exactText);
  await page.getByRole("button", { name: "Review announcement" }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Approve and publish" })
    .click();
  await expect(
    page.getByRole("alert").filter({
      hasText: "The approval did not match the reviewed text",
    }),
  ).toBeVisible();
  await expect(page.locator(".pf-published li")).toHaveCount(0);
  expect(writes).toEqual([
    {
      path: "/api/staff/announcements/approval",
      body: { text: exactText, stationId },
      authorization,
    },
  ]);
});

test("an advanced queue version requires another review before any write", async ({
  page,
}) => {
  const { writes, authorization, advanceQueue } =
    await openLiveOperations(page);
  const draft = page.getByLabel("Announcement text");
  const review = page.getByRole("button", { name: "Review announcement" });
  const dialog = page.getByRole("dialog");
  const confirm = dialog.getByRole("button", { name: "Approve and publish" });

  await expect(estimatedTimeToCall(page)).toHaveText("37 min");
  await draft.fill(exactText);
  await review.click();
  expect(await dialog.locator("blockquote").textContent()).toBe(exactText);

  await advanceQueue();
  // Wait for the real workspace to render the newly fetched snapshot while the
  // dialog holds the older version.
  await expect(estimatedTimeToCall(page)).toHaveText("35 min");
  await expect(dialog).toBeVisible();
  await confirm.click();

  await expect(dialog).toHaveCount(0);
  await expect(
    page.getByRole("alert").filter({
      hasText: "The queue changed since you reviewed",
    }),
  ).toBeVisible();
  await expect(page.locator(".pf-published li")).toHaveCount(0);
  expect(writes).toEqual([]);

  await expect(draft).toHaveValue(exactText);
  await review.click();
  expect(await dialog.locator("blockquote").textContent()).toBe(exactText);
  await confirm.click();
  await expect(
    page.getByText("Announcement published to the station.", { exact: true }),
  ).toBeVisible();
  expect(writes).toEqual(announcementRequests(authorization, 43));
});
