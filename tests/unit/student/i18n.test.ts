import { describe, it, expect } from "vitest";
import {
  catalogs,
  createLocaleStore,
  formatDate,
  formatTime,
  LOCALE_KEY,
  translate,
} from "../../../src/modules/student/i18n/core";
import { translateFeedback } from "../../../src/modules/student/i18n/feedback";
import { loadSharedSeed } from "../../../src/modules/student/adapters/shared";
import { mockQueueReadApi } from "../../../src/lib/mocks/client";
import { StudentMock } from "../../../src/modules/student/mocks/student-mock";
import { SyntheticAgent } from "../../../src/modules/student/mocks/agent-mock";

describe("student localization", () => {
  it("has identical translation keys and interpolation parameters in both catalogs", () => {
    expect(Object.keys(catalogs.en).sort()).toEqual(
      Object.keys(catalogs["zh-CN"]).sort(),
    );
    for (const key of Object.keys(
      catalogs.en,
    ) as (keyof typeof catalogs.en)[]) {
      const variants = (message: (typeof catalogs.en)[typeof key]) =>
        typeof message === "string" ? [message] : [message.one, message.other];
      const parameters = (text: string) =>
        [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();
      for (const text of variants(catalogs["zh-CN"][key])) {
        expect(text.trim().length, key).toBeGreaterThan(0);
        expect(parameters(text), key).toEqual(
          parameters(variants(catalogs.en[key])[0]),
        );
      }
    }
  });
  it("uses correct plurals and interpolates actual numbers and ticket identifiers", () => {
    expect(translate("en", "queue.people", { count: 1 })).toBe(
      "1 person waiting",
    );
    expect(translate("en", "queue.people", { count: 0 })).toBe(
      "0 people waiting",
    );
    expect(translate("en", "queue.people", { count: 5 })).toBe(
      "5 people waiting",
    );
    expect(translate("zh-CN", "queue.people", { count: 5 })).toBe("5 人排队中");
    expect(translate("zh-CN", "write.issue", { number: "A023" })).toContain(
      "A023",
    );
    expect(() => translate("en", "write.issue")).toThrow(
      "Missing translation parameter",
    );
  });
  it("formats the station time zone and operating date without changing business values", () => {
    expect(formatTime("2026-12-10T09:00:00.000Z", "zh-CN")).toBe("17:00");
    expect(formatTime("2026-12-10T09:00:00.000Z", "en")).toMatch(/5:00\s*pm/i);
    expect(formatDate("2026-12-10", "zh-CN")).toContain("2026年12月10日");
  });
  it("defaults to English and persists only the isolated locale preference", () => {
    const values = new Map<string, string>();
    const storage = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => {
        values.set(key, value);
      },
    };
    const store = createLocaleStore(storage);
    expect(store.getSnapshot()).toBe("en");
    let events = 0;
    const stop = store.subscribe(() => events++);
    store.setLocale("zh-CN");
    store.setLocale("zh-CN");
    expect(events).toBe(1);
    expect([...values]).toEqual([[LOCALE_KEY, "zh-CN"]]);
    expect(createLocaleStore(storage).getSnapshot()).toBe("zh-CN");
    stop();
    store.setLocale("en");
    expect(events).toBe(1);
  });
  it("keeps session language switching usable when storage reads and writes throw", () => {
    const store = createLocaleStore({
      getItem() {
        throw Error("denied");
      },
      setItem() {
        throw Error("denied");
      },
    });
    store.setLocale("zh-CN");
    expect(store.getSnapshot()).toBe("zh-CN");
    store.setLocale("en");
    expect(store.getSnapshot()).toBe("en");
  });
  it.each([
    [
      "The ticket service is unavailable. No Mock fallback has been enabled.",
      "Mock 回退",
    ],
    [
      "The write outcome is unknown. Retry the original request safely; no success has been assumed.",
      "结果尚未确认",
    ],
    [
      "A cancellation still needs a verified outcome. Retry that same cancellation before any new write.",
      "取消请求",
    ],
    ["Browser request recovery storage is unavailable.", "请求恢复存储"],
    [
      "Your ticket or queue changed. Refresh and review before trying again.",
      "状态已变化",
    ],
    ["Too many requests. Retry after 12 seconds.", "12 秒"],
    ["This proposal expired while refreshing.", "已过期"],
  ])(
    "localizes safety feedback without changing its semantics: %s",
    (message, meaning) => {
      expect(translateFeedback(message, "zh-CN")).toContain(meaning);
      expect(translateFeedback(message, "en")).toBe(message);
    },
  );
});
describe("bilingual synthetic Agent", () => {
  async function fixture() {
    const seed = await loadSharedSeed(mockQueueReadApi);
    const clock = { now: () => new Date("2026-12-10T14:35:00+08:00") };
    const api = new StudentMock({ seed, clock });
    return { api, agent: new SyntheticAgent(api, clock) };
  }
  it("answers in the input language while using authoritative synthetic values", async () => {
    const { agent } = await fixture();
    expect((await agent.consult("现在要排多久？")).text).toContain(
      "目前有 5 人排队",
    );
    expect((await agent.consult("How long is the queue?")).text).toContain(
      "There are 5 people waiting",
    );
    expect((await agent.consult("我下午3:30下课。")).text).toContain(
      "15:30在营业时间内",
    );
    expect((await agent.consult("我17:30下课。")).text).toContain("关门时间");
  });
  it("a Chinese proposal has no write until confirmation and safe replay returns the same ticket", async () => {
    const { agent, api } = await fixture();
    const reply = await agent.consult("我可以现在取号吗？");
    expect(reply.text).toContain("确认前不会取号");
    expect((await api.read()).ticket).toBeNull();
    const ticket = await agent.confirm(reply.proposal!.id);
    expect(ticket.displayNumber).toBe("A024");
    expect((await agent.confirm(reply.proposal!.id)).id).toBe(ticket.id);
    expect((await api.read()).queue.waitingCount).toBe(6);
  });
  it("declining a Chinese proposal does not allocate a ticket", async () => {
    const { agent, api } = await fixture();
    const reply = await agent.consult("我要取号");
    agent.decline(reply.proposal!.id);
    await expect(agent.confirm(reply.proposal!.id)).rejects.toMatchObject({
      code: "APPROVAL_USED",
    });
    expect((await api.read()).ticket).toBeNull();
  });
});
