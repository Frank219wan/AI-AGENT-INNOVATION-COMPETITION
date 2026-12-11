import { expect, test } from "@playwright/test";

test("staff console switches between English and Chinese and remembers it", async ({
  page,
}) => {
  await page.goto("/staff");
  await expect(
    page.getByRole("heading", { name: "Staff sign-in" }),
  ).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");

  await page.getByTestId("language-toggle").click();
  await expect(
    page.getByRole("heading", { name: "工作人员登录" }),
  ).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("lang", "zh-CN");

  await page.reload();
  await expect(
    page.getByRole("heading", { name: "工作人员登录" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "以工作人员身份继续" }).click();
  await expect(page.getByRole("heading", { name: "站点概览" })).toBeVisible();
  await page.getByRole("button", { name: "再次叫号" }).click();
  await expect(page.getByRole("status")).toHaveText(/已再次叫号 A020/);

  await page.getByTestId("language-toggle").first().click();
  await expect(
    page.getByRole("heading", { name: "Station overview" }),
  ).toBeVisible();
});
