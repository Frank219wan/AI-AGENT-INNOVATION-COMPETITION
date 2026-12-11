import { expect, test } from "@playwright/test";

test("landing page links to both apps and switches language", async ({
  page,
}) => {
  await page.goto("/");
  await expect(
    page.getByRole("heading", {
      name: "Pick up parcels without standing in line.",
    }),
  ).toBeVisible();
  await expect(page.getByTestId("home-student-link")).toHaveAttribute(
    "href",
    "/student",
  );
  await expect(page.getByTestId("home-staff-link")).toHaveAttribute(
    "href",
    "/staff",
  );
  await expect(page.getByTestId("home-status")).toBeVisible();

  await page.getByTestId("language-toggle").click();
  await expect(
    page.getByRole("heading", { name: "取包裹，不用再排长队。" }),
  ).toBeVisible();
  await expect(page.getByTestId("home-staff-link")).toContainText(
    "进入工作人员控制台",
  );
});
