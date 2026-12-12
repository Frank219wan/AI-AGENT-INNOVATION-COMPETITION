import { expect, test } from "@playwright/test";

test("staff sign-in and console link back to the landing page", async ({
  page,
}) => {
  await page.goto("/staff");
  const home = page.getByTestId("home-link");
  await expect(home).toHaveAttribute("href", "/");
  await expect(home).toContainText("Back to home");

  await page.getByTestId("language-toggle").click();
  await expect(home).toContainText("返回首页");

  await page.getByRole("button", { name: "以工作人员身份继续" }).click();
  await expect(page.getByRole("heading", { name: "站点概览" })).toBeVisible();
  await page.getByTestId("home-link").first().click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByTestId("home-staff-link")).toBeVisible();
});

test("student space links back to the landing page", async ({ page }) => {
  await page.goto("/student?runtime=mock");
  const home = page.getByTestId("home-link").first();
  await expect(home).toHaveAttribute("href", "/");
  await home.click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByTestId("home-student-link")).toBeVisible();
});
