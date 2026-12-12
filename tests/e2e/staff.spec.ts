import { expect, test } from "@playwright/test";

test("staff demo completes, calls and pauses the FIFO queue", async ({
  page,
}) => {
  await page.goto("/staff");
  await page.getByRole("button", { name: "Continue as staff" }).click();
  await expect(
    page.getByRole("heading", { name: "Station overview" }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: /^Skip/ })).toBeDisabled();
  await page.getByRole("button", { name: "Recall" }).click();
  await expect(page.getByRole("status")).toHaveText(/A020 called again/);
  await page.getByRole("button", { name: "Complete pickup" }).click();
  await page.getByRole("button", { name: "Confirm pickup" }).click();
  await page.getByRole("button", { name: "History" }).click();
  await page.getByRole("searchbox", { name: "Find a ticket" }).fill("A020");
  await expect(page.getByRole("row", { name: /A020 Completed/ })).toBeVisible();
  await page
    .getByRole("button", { name: "Pause issuance", exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  await expect(
    dialog.getByRole("button", { name: "Pause issuance" }),
  ).toBeDisabled();
  await dialog
    .getByLabel("Reason shown to students")
    .fill("Counter restocking");
  await dialog.getByRole("button", { name: "Pause issuance" }).click();
  await expect(page.getByText("Counter restocking")).toBeVisible();
  await page.getByRole("button", { name: "Call next · A021" }).click();
  await expect(page.getByRole("region", { name: "Now serving" })).toContainText(
    "A021",
  );
  await page.getByRole("button", { name: "Resume issuance" }).click();
  await expect(page.getByText("Station open", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Station settings" }).click();
  await expect(
    page.getByText("A manager can edit the station name."),
  ).toBeVisible();
  await expect(
    page.getByRole("textbox", { name: "Station display name" }),
  ).toHaveCount(0);
});

test("manager edits the name and confirms exact announcement text", async ({
  page,
}) => {
  await page.goto("/staff?demo=manager");
  await page.getByRole("button", { name: "Station settings" }).click();
  await page
    .getByLabel("Station display name")
    .fill("West Campus Parcel Station");
  await page.getByRole("button", { name: "Save station name" }).click();
  await expect(page.getByRole("status")).toHaveText(/Station name saved/);
  await expect(page.getByText("Daily, 14:00–17:00")).toBeVisible();
  await page.getByRole("button", { name: "Overview", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "West Campus Parcel Station" }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Operations Agent", exact: true })
    .click();
  const text = "Demo notice.\nPlease have your ticket ready.";
  await page.getByLabel("Announcement text").fill(text);
  await page.getByRole("button", { name: "Review announcement" }).click();
  const dialog = page.getByRole("dialog");
  expect(await dialog.locator("blockquote").textContent()).toBe(text);
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(
    page.getByText("No demo announcements published yet."),
  ).toBeVisible();
  await page.getByRole("button", { name: "Review announcement" }).click();
  await dialog.getByRole("button", { name: "Approve and publish" }).click();
  await expect(page.getByRole("status")).toHaveText(/Announcement published/);
  expect(await page.locator(".pf-published li p").textContent()).toBe(text);
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(
    page.getByRole("heading", { name: "Staff sign-in" }),
  ).toBeVisible();
});

test("the mobile workspace has no horizontal overflow and shows the counter", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/staff?demo=manager");
  await expect(page.getByRole("region", { name: "Now serving" })).toContainText(
    "A020",
  );
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    390,
  );
});

test("staff see the live announcement, edit it through review, and withdraw it", async ({
  page,
}) => {
  await page.goto("/staff?demo=staff");
  await page
    .getByRole("button", { name: "Operations Agent", exact: true })
    .click();
  const live = page.locator(".pf-live-announcement");
  await expect(live).toContainText(
    "No announcement is live. Students see none.",
  );
  const first = "Demo notice: counter closes at 16:50 today.";
  await page.getByLabel("Announcement text").fill(first);
  await page.getByRole("button", { name: "Review announcement" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Approve and publish" }).click();
  await expect(page.getByRole("status")).toHaveText(/Announcement published/);
  await expect(live.locator("blockquote")).toHaveText(first);
  await expect(live).toContainText("Students see it today");

  // Edit only pre-fills the draft; publishing still needs the review dialog.
  await page.getByLabel("Announcement text").fill("");
  await live.getByRole("button", { name: "Edit" }).click();
  await expect(page.getByLabel("Announcement text")).toHaveValue(first);
  await expect(page.getByLabel("Announcement text")).toBeFocused();
  await expect(live.locator("blockquote")).toHaveText(first);
  const edited = "Demo notice: counter closes at 16:45 today.";
  await page.getByLabel("Announcement text").fill(edited);
  await page.getByRole("button", { name: "Review announcement" }).click();
  expect(await dialog.locator("blockquote").textContent()).toBe(edited);
  await dialog.getByRole("button", { name: "Approve and publish" }).click();
  await expect(live.locator("blockquote")).toHaveText(edited);

  // Withdraw asks first; cancelling keeps it live.
  await live.getByRole("button", { name: "Withdraw" }).click();
  await expect(dialog).toContainText("Withdraw announcement?");
  expect(await dialog.locator("blockquote").textContent()).toBe(edited);
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(live.locator("blockquote")).toHaveText(edited);
  await live.getByRole("button", { name: "Withdraw" }).click();
  await dialog.getByRole("button", { name: "Withdraw" }).click();
  await expect(page.getByRole("status")).toHaveText(/Announcement withdrawn/);
  await expect(live).toContainText(
    "No announcement is live. Students see none.",
  );
});
