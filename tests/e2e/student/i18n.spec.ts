import { test, expect, type Page, type TestInfo } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { translate } from "../../../src/modules/student/i18n/core";
import type { Locale } from "../../../src/modules/student/i18n/types";
import { httpFixture } from "./http-fixture";

test.use({
  baseURL: "http://localhost:3000",
  channel: process.platform === "win32" ? "msedge" : undefined,
  viewport: { width: 390, height: 900 },
  reducedMotion: "reduce",
});
async function language(page: Page, locale: Locale) {
  const dialog = page.locator("dialog[open]");
  const scope = (await dialog.count()) ? dialog : page.getByRole("banner");
  await scope
    .getByRole("button", {
      name: locale === "en" ? "English" : "简体中文",
      exact: true,
    })
    .click();
}
async function loaded(page: Page) {
  await expect(
    page.getByText("Demo updates connected", { exact: false }).first(),
  ).toBeVisible();
}
async function screenshot(page: Page, name: string, info: TestInfo) {
  const directory = process.env.STUDENT_SCREENSHOT_DIR;
  if (directory) fs.mkdirSync(directory, { recursive: true });
  const file = directory
    ? path.join(directory, name + ".png")
    : info.outputPath(name + ".png");
  await page.addStyleTag({ content: "nextjs-portal {display:none!important}" });
  await page.screenshot({ path: file, fullPage: true });
  await info.attach(name, { path: file, contentType: "image/png" });
}
async function usable(page: Page) {
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  // Product controls only; the framework's 32px developer toolbar is not UI.
  for (const button of await page
    .locator("header, main")
    .getByRole("button")
    .all())
    if (await button.isVisible()) {
      const box = await button.boundingBox();
      if (box) {
        expect(box.width).toBeGreaterThanOrEqual(44);
        expect(box.height).toBeGreaterThanOrEqual(44);
      }
    }
}
const routes = [
  { name: "home", url: "/student?runtime=mock" },
  { name: "ticket", url: "/student/ticket?demo=waiting" },
  { name: "assistant", url: "/student/assistant?runtime=mock" },
];
for (const width of [375, 390, 430, 768, 1440])
  for (const locale of ["en", "zh-CN"] as const)
    for (const route of routes) {
      test(`${locale} ${width}px ${route.name}: usable navigation, controls, text and layout`, async ({
        page,
      }, info) => {
        const errors: string[] = [];
        page.on("pageerror", (error) => errors.push(error.message));
        await page.setViewportSize({ width, height: 900 });
        await page.goto(route.url);
        await loaded(page);
        await language(page, locale);
        const t = (key: Parameters<typeof translate>[1]) =>
          translate(locale, key);
        expect(
          await page
            .getByRole("main")
            .evaluate((el) => el.closest("[lang]")?.getAttribute("lang")),
        ).toBe(locale);
        if (route.name === "home") {
          await expect(
            page.getByRole("heading", { name: t("home.title"), exact: true }),
          ).toBeVisible();
          await expect(
            page.getByRole("heading", { name: t("journey.title") }),
          ).toBeVisible();
          for (const key of [
            "journey.join",
            "journey.move",
            "journey.collect",
          ] as const)
            await expect(
              page.getByRole("heading", { name: t(key) }),
            ).toBeVisible();
          await expect(
            page.getByRole("link", { name: t("assistant.entry") }),
          ).toContainText(t("assistant.ball"));
          await page
            .getByRole("button", { name: t("home.issue"), exact: true })
            .click();
          await expect(
            page.getByRole("dialog", { name: t("confirm.title") }),
          ).toBeInViewport();
          await expect(
            page.getByRole("button", { name: t("confirm.yes"), exact: true }),
          ).toBeEnabled();
          await page
            .getByRole("button", { name: t("confirm.no"), exact: true })
            .click();
          await expect(page.getByRole("dialog")).not.toBeVisible();
        } else if (route.name === "ticket") {
          await expect(page.getByTestId("ticket-number")).toHaveText("A023");
          await page
            .getByRole("button", { name: t("ticket.cancel"), exact: true })
            .click();
          await page
            .getByRole("button", { name: t("cancel.keep"), exact: true })
            .click();
          await expect(page.getByTestId("ticket-number")).toHaveText("A023");
        } else {
          await page
            .getByRole("button", {
              name: t("assistant.prompt.queue"),
              exact: true,
            })
            .click();
          await expect(page.getByRole("log")).toContainText(
            locale === "en" ? "There are 5 people waiting" : "目前有 5 人排队",
          );
          await expect(
            page.getByRole("textbox", { name: t("assistant.input") }),
          ).toBeEnabled();
        }
        await usable(page);
        if (width === 390 || (width === 1440 && route.name === "home"))
          await screenshot(
            page,
            `after-${locale}-${width}-${route.name}`,
            info,
          );
        const nav = page.getByRole("navigation", {
          name: t(width < 768 ? "nav.mobile" : "nav.desktop"),
          exact: true,
        });
        await expect(nav).toBeVisible();
        await nav
          .getByRole("link", { name: t("nav.home"), exact: true })
          .click();
        await expect(
          page.getByRole("heading", { name: t("home.title"), exact: true }),
        ).toBeVisible();
        await expect(
          page.getByRole("button", {
            name: locale === "en" ? "English" : "简体中文",
            exact: true,
          }),
        ).toHaveAttribute("aria-pressed", "true");
        expect(errors).toEqual([]);
      });
    }
test("language changes preserve an open issue, exact Cookie ticket recovery and reviewed cancellation", async ({
  page,
}, info) => {
  const { state } = await httpFixture(page);
  await page.goto("/student");
  await page.getByRole("button", { name: "Get a Ticket", exact: true }).click();
  await screenshot(page, "after-en-390-confirmation", info);
  await language(page, "zh-CN");
  await expect(
    page.getByRole("dialog", { name: "确认加入排队？" }),
  ).toBeVisible();
  await expect(page.getByRole("dialog")).toContainText("Demo Parcel Station");
  await screenshot(page, "after-zh-CN-390-confirmation", info);
  expect(state.writes).toEqual([]);
  expect(state.active).toBeNull();
  await page.getByRole("button", { name: "确认取号", exact: true }).click();
  await expect(page.getByTestId("ticket-number")).toHaveText("A023");
  const id = state.ticket.id;
  await expect(page.getByRole("region", { name: "我的票据" })).toHaveAttribute(
    "data-ticket-id",
    id,
  );
  await page.reload();
  await expect(page.getByRole("region", { name: "我的票据" })).toHaveAttribute(
    "data-ticket-id",
    id,
  );
  await expect(page.getByTestId("ticket-number")).toHaveText("A023");
  await expect(
    page
      .getByRole("region", { name: "我的票据" })
      .getByText("排队中", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "取消取号", exact: true }).click();
  await language(page, "en");
  await expect(
    page.getByRole("dialog", { name: "Leave the queue?" }),
  ).toContainText("A023");
  expect(state.writes.filter((w) => w.path.endsWith("/cancel"))).toHaveLength(
    0,
  );
  await page
    .getByRole("button", { name: "Keep my ticket", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Cancel my ticket", exact: true })
    .click();
  await language(page, "zh-CN");
  await page.getByRole("button", { name: "确认取消取号", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "取号已取消", exact: true }),
  ).toBeVisible();
  expect(state.writes.filter((w) => w.path === "/api/tickets")).toHaveLength(1);
  expect(state.writes.at(-1)?.path).toBe("/api/tickets/me/cancel");
  expect(state.writes.at(-1)?.body).toEqual({ expectedVersion: 7 });
});
test("language changes preserve input and historical messages; an Agent proposal executes only once", async ({
  page,
}) => {
  await page.goto("/student/assistant?runtime=mock");
  await loaded(page);
  await page.getByRole("textbox").fill("How long is the queue?");
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(page.getByRole("log")).toContainText(
    "There are 5 people waiting",
  );
  const history = await page
    .getByRole("log")
    .locator("div[lang]")
    .allTextContents();
  await page.getByRole("textbox").fill("My unsent message");
  await language(page, "zh-CN");
  await expect(page.getByRole("textbox")).toHaveValue("My unsent message");
  expect(
    await page.getByRole("log").locator("div[lang]").allTextContents(),
  ).toEqual(history);
  await page
    .getByRole("button", { name: "我可以现在取号吗？", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "加入今天的队列" }),
  ).toBeVisible();
  await expect(page.getByRole("log")).toContainText("确认前不会取号");
  await language(page, "en");
  await expect(
    page.getByRole("heading", { name: "Join today’s queue" }),
  ).toHaveCount(1);
  await page
    .getByRole("button", { name: "Confirm ticket", exact: true })
    .evaluate((button: HTMLButtonElement) => {
      button.click();
      button.click();
    });
  await expect(page.getByRole("log")).toContainText(
    "Your synthetic ticket is A024 — Waiting",
  );
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const nav = page.getByRole("navigation", {
    name: "Mobile student navigation",
  });
  await nav.getByRole("link", { name: "My Ticket", exact: true }).click();
  await expect(page.getByTestId("ticket-number")).toHaveText("A024");
  await nav.getByRole("link", { name: "Home", exact: true }).click();
  await expect(
    page
      .getByRole("region", { name: "People waiting" })
      .getByText("People waiting", { exact: true })
      .locator("..")
      .locator("dd"),
  ).toHaveText("6");
});
test("storage denial keeps current-session language switching and navigation usable", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript(() => {
    Storage.prototype.getItem = () => {
      throw new DOMException("Denied", "SecurityError");
    };
    Storage.prototype.setItem = () => {
      throw new DOMException("Denied", "SecurityError");
    };
  });
  await page.goto("/student?runtime=mock");
  await loaded(page);
  await language(page, "zh-CN");
  await expect(
    page.getByRole("heading", { name: "快递取件", exact: true }),
  ).toBeVisible();
  await page.getByRole("link", { name: "AI 取件助手", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "智能助手", exact: true }),
  ).toBeVisible();
  await language(page, "en");
  await expect(
    page.getByRole("textbox", { name: "Message your assistant" }),
  ).toBeEnabled();
  expect(errors).toEqual([]);
});
for (const status of [
  "waiting",
  "called",
  "completed",
  "skipped",
  "cancelled",
  "expired",
] as const) {
  test(`Chinese ${status} preserves the same ticket and legal cancellation controls`, async ({
    page,
  }) => {
    await page.goto(`/student/ticket?demo=${status}`);
    await loaded(page);
    const number = await page.getByTestId("ticket-number").textContent();
    const id = await page
      .getByRole("region", { name: "Your ticket" })
      .getAttribute("data-ticket-id");
    await language(page, "zh-CN");
    await expect(page.getByTestId("ticket-number")).toHaveText(number!);
    await expect(
      page.getByRole("region", { name: "我的票据" }),
    ).toHaveAttribute("data-ticket-id", id!);
    await expect(
      page
        .getByRole("region", { name: "我的票据" })
        .getByText(translate("zh-CN", `ticket.${status}`), { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "取消取号", exact: true }),
    ).toHaveCount(status === "waiting" ? 1 : 0);
  });
}
test("Chinese zero people ahead remains waiting and never becomes Called", async ({
  page,
}) => {
  await page.goto("/student/ticket?demo=next");
  await loaded(page);
  await language(page, "zh-CN");
  await expect(page.getByText("下一位就是你", { exact: true })).toBeVisible();
  await expect(
    page.getByText("请等待叫号，目前尚未轮到你。", { exact: true }),
  ).toBeVisible();
  await expect(
    page
      .getByRole("region", { name: "我的票据" })
      .getByText("排队中", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "取消取号", exact: true }),
  ).toBeEnabled();
});
test("Chinese Live read failure is honest and can retry without a Mock fallback", async ({
  page,
}) => {
  const f = await httpFixture(page);
  f.state.readsFail = true;
  await page.goto("/student");
  await expect(page.getByRole("main").getByRole("alert")).toBeVisible();
  await language(page, "zh-CN");
  await expect(page.getByRole("main").getByRole("alert")).toContainText(
    "票据服务暂不可用",
  );
  await expect(page.getByText("合成演示控制", { exact: false })).toHaveCount(0);
  expect(f.state.writes).toEqual([]);
  f.state.readsFail = false;
  await page.getByRole("button", { name: "重新刷新", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Demo Parcel Station" }),
  ).toBeVisible();
  f.handlers.issue = async (route) => f.fail(route, "STATION_CLOSED", 409);
  await page.getByRole("button", { name: "立即取号", exact: true }).click();
  await page.getByRole("button", { name: "确认取号", exact: true }).click();
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText(
    "停止取号",
  );
  expect(f.state.active).toBeNull();
});
test("Chinese rate-limit recovery respects Retry-After and keeps the original request key", async ({
  page,
}) => {
  await page.clock.install();
  const f = await httpFixture(page);
  const issue = f.handlers.issue;
  f.handlers.issue = async (route) =>
    f.fail(route, "RATE_LIMITED", 429, { "Retry-After": "12" });
  await page.goto("/student");
  await language(page, "zh-CN");
  await page.getByRole("button", { name: "立即取号", exact: true }).click();
  await page.getByRole("button", { name: "确认取号", exact: true }).click();
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText(
    "12 秒",
  );
  await page.getByRole("button", { name: "关闭取号确认" }).click();
  const key = f.state.writes.find((w) => w.path === "/api/tickets")!.key;
  await page.getByRole("button", { name: "重试原请求", exact: true }).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText(
    "稍后重试",
  );
  expect(f.state.writes.filter((w) => w.path === "/api/tickets")).toHaveLength(
    1,
  );
  await page.clock.fastForward(12_001);
  f.handlers.issue = issue;
  await page.getByRole("button", { name: "重试原请求", exact: true }).click();
  await expect(
    page.getByRole("link", { name: "查看我的票据 · A023", exact: true }),
  ).toBeVisible();
  expect(
    f.state.writes.filter((w) => w.path === "/api/tickets").map((w) => w.key),
  ).toEqual([key, key]);
});
test("mobile composer remains operable in a reduced visual viewport", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 600 });
  await page.goto("/student/assistant?runtime=mock");
  await loaded(page);
  await language(page, "zh-CN");
  await page.getByRole("textbox").fill("我15:30下课。");
  await expect(page.getByRole("button", { name: "发送消息" })).toBeInViewport();
  await page.getByRole("button", { name: "发送消息" }).click();
  await expect(page.getByRole("log")).toContainText("15:30在营业时间内");
  await usable(page);
});

test("a saved Chinese preference hydrates without warnings and leaves Live in Live mode", async ({
  page,
}) => {
  const f = await httpFixture(page);
  const warnings: string[] = [];
  page.on("console", (entry) => {
    if (/hydration|did not match|server rendered/i.test(entry.text()))
      warnings.push(entry.text());
  });
  await page.addInitScript(() =>
    localStorage.setItem("parcelflow.student.locale.v1", "zh-CN"),
  );
  await page.goto("/student");
  await expect(
    page.getByRole("heading", { name: "快递取件", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Demo Parcel Station", exact: true }),
  ).toBeVisible();
  expect(f.state.writes).toEqual([]);
  expect(warnings).toEqual([]);
  await expect(page.getByText("合成演示控制", { exact: false })).toHaveCount(0);
});
test("Chinese expiry and proposal clocks survive a language switch", async ({
  page,
}) => {
  await page.clock.install();
  await page.goto("/student/assistant?runtime=mock");
  await loaded(page);
  await page
    .getByRole("button", { name: "Can I get a ticket now?", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Confirm ticket", exact: true }),
  ).toBeEnabled();
  await language(page, "zh-CN");
  await page.clock.fastForward(120_001);
  await expect(
    page.getByText("提案已过期，请重新获取提案。", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "确认取号提案", exact: true }),
  ).toHaveCount(0);
  await page.goto("/student/ticket?demo=waiting");
  await expect(
    page.getByRole("button", { name: "取消取号", exact: true }),
  ).toBeVisible();
  const id = await page
    .getByRole("region", { name: "我的票据" })
    .getAttribute("data-ticket-id");
  const asOf = await page
    .locator("time[datetime]")
    .first()
    .getAttribute("datetime");
  await page.clock.fastForward(
    Date.parse("2026-12-10T17:00:00+08:00") - Date.parse(asOf!) + 50,
  );
  await page.clock.runFor(350);
  await expect(
    page.getByRole("heading", { name: "票据已失效", exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("region", { name: "我的票据" })).toHaveAttribute(
    "data-ticket-id",
    id!,
  );
  await expect(
    page.getByRole("button", { name: "取消取号", exact: true }),
  ).toHaveCount(0);
});
test("rendered primary and active navigation text meet normal-text contrast", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/student?runtime=mock");
  await loaded(page);
  const colors = await page
    .getByRole("button", { name: "Get a Ticket", exact: true })
    .evaluate((el) => {
      const s = getComputedStyle(el);
      return [s.color, s.backgroundColor];
    });
  const navColors = await page
    .getByRole("navigation", { name: "Student navigation", exact: true })
    .getByRole("link", { name: "Home", exact: true })
    .evaluate((el) => {
      const s = getComputedStyle(el);
      return [s.color, s.backgroundColor];
    });
  const luminance = (color: string) => {
    const c = color
      .match(/\d+/g)!
      .slice(0, 3)
      .map((v) => Number(v) / 255)
      .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  };
  for (const [foreground, background] of [colors, navColors]) {
    const a = luminance(foreground),
      b = luminance(background);
    expect(
      (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05),
    ).toBeGreaterThanOrEqual(4.5);
  }
});

test("team language cookie wins over legacy student storage across student/staff navigation", async ({
  page,
}) => {
  const { state } = await httpFixture(page);
  await page
    .context()
    .addCookies([
      { name: "pf_locale", value: "zh", url: "http://localhost:3000" },
    ]);
  await page.addInitScript(() =>
    localStorage.setItem("parcelflow.student.locale.v1", "en"),
  );
  await page.goto("/student");
  await expect(
    page.getByRole("heading", { name: "快递取件", exact: true }),
  ).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("lang", "zh-CN");
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "快递取件", exact: true }),
  ).toBeVisible();
  await page.goto("/staff");
  await expect(
    page.getByRole("heading", { name: "工作人员登录" }),
  ).toBeVisible();
  await page.goto("/student");
  await language(page, "en");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Parcel pickup", exact: true }),
  ).toBeVisible();
  expect(state.writes).toEqual([]);
});
test("configured hours are localized and a changed window requires a fresh confirmation", async ({
  page,
}) => {
  const { state } = await httpFixture(page);
  for (const day of Object.values(state.operatingHours)) {
    day[0].open = "09:30";
    day[0].close = "18:15";
  }
  await page.goto("/student");
  await expect(
    page.getByRole("heading", { name: "Parcel pickup", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("region", { name: "Demo Parcel Station" }),
  ).toContainText(/9:30.*6:15/);
  await page.getByRole("button", { name: "Get a Ticket", exact: true }).click();
  await expect(page.getByRole("dialog")).toContainText(/6:15/);
  await language(page, "zh-CN");
  await expect(page.getByRole("dialog")).toContainText("18:15");
  for (const day of Object.values(state.operatingHours)) day[0].close = "19:00";
  await page.getByRole("button", { name: "确认取号", exact: true }).click();
  await expect(page.getByRole("dialog").getByRole("alert")).toBeVisible();
  expect(state.writes).toEqual([]);
  await page.getByRole("button", { name: "暂不取号", exact: true }).click();
  await page.getByRole("button", { name: "刷新队列", exact: true }).click();
  await page.getByRole("button", { name: "立即取号", exact: true }).click();
  await expect(page.getByRole("dialog")).toContainText("19:00");
});
