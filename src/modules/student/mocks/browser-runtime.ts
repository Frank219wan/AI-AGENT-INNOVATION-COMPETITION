import { z } from "zod";
import { mockQueueReadApi } from "../../../lib/mocks/client";
import { loadSharedSeed } from "../adapters/shared";
import { StudentMock, scenarioSchema } from "./student-mock";
import { SyntheticAgent } from "./agent-mock";
import { DemoClock } from "../utilities/time";
import { delay } from "../utilities/async";
import { StudentSync, SyntheticRealtime } from "../services/realtime";
import type { StudentRuntime } from "../types";

export async function createBrowserDemo(): Promise<StudentRuntime> {
  if (process.env.NODE_ENV !== "development")
    throw new Error("Synthetic runtime is disabled outside development.");
  const query = new URLSearchParams(window.location.search);
  const parsed = scenarioSchema.safeParse(query.get("demo") ?? "home");
  const scenario = parsed.success ? parsed.data : "home";
  const storageKey = `parcelflow.student.synthetic.v1.${scenario}`;
  const clockKey = `${storageKey}.clock`;
  const time =
    scenario === "closed" || scenario === "expired"
      ? "17:10"
      : scenario === "late"
        ? "16:58"
        : "14:35";
  let initial = new Date(`2026-12-10T${time}:00+08:00`).getTime();
  try {
    const raw = localStorage.getItem(clockKey);
    const anchor =
      raw &&
      z
        .object({ synthetic: z.number(), real: z.number() })
        .safeParse(JSON.parse(raw));
    if (anchor && anchor.success)
      initial =
        anchor.data.synthetic + Math.max(0, Date.now() - anchor.data.real);
    else
      localStorage.setItem(
        clockKey,
        JSON.stringify({ synthetic: initial, real: Date.now() }),
      );
  } catch {
    /* The mock API reports unavailable persistence explicitly. */
  }
  const clock = new DemoClock(initial);
  const wait = (signal?: AbortSignal) => delay(280, signal);
  const api = new StudentMock({
    seed: await loadSharedSeed(mockQueueReadApi),
    clock,
    scenario,
    storageKey,
    delay: wait,
    storage: {
      getItem: (key) => localStorage.getItem(key),
      setItem: (key, value) => localStorage.setItem(key, value),
    },
  });
  const realtime = new SyntheticRealtime();
  const sync = new StudentSync(api, realtime, clock, {
    isVisible: () => document.visibilityState === "visible",
    isTicketPage: () => window.location.pathname === "/student/ticket",
    onChange: (callback) => {
      document.addEventListener("visibilitychange", callback);
      return () => document.removeEventListener("visibilitychange", callback);
    },
  });
  const agent = new SyntheticAgent(
    api,
    clock,
    scenario === "agent-unavailable",
    wait,
  );
  const start = () => {
    sync.start();
    const online = () => realtime.emit({ kind: "connection", connected: true });
    const offline = () =>
      realtime.emit({ kind: "connection", connected: false });
    const storage = (event: StorageEvent) => {
      if (event.key === storageKey) void sync.refresh();
    };
    window.addEventListener("online", online);
    window.addEventListener("offline", offline);
    window.addEventListener("storage", storage);
    if (!navigator.onLine) offline();
    const hints = setInterval(() => {
      if (sync.getSnapshot().connected)
        realtime.emit({
          kind: "hint",
          version: (sync.getSnapshot().snapshot?.queue.version ?? 0) + 1,
        });
    }, 20_000);
    return () => {
      sync.stop();
      clearInterval(hints);
      window.removeEventListener("online", online);
      window.removeEventListener("offline", offline);
      window.removeEventListener("storage", storage);
    };
  };
  return {
    api,
    agent,
    clock,
    sync,
    start,
    demo: {
      scenario,
      scenarios: scenarioSchema.options,
      setConnected: (connected) =>
        realtime.emit({ kind: "connection", connected }),
      sendHint: () =>
        realtime.emit({
          kind: "hint",
          version: (sync.getSnapshot().snapshot?.queue.version ?? 0) + 3,
        }),
      reset: () => {
        try {
          localStorage.removeItem(storageKey);
          localStorage.removeItem(clockKey);
        } finally {
          window.location.reload();
        }
      },
    },
  };
}
