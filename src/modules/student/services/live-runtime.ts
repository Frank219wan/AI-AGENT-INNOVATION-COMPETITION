import { LiveStudentApi } from "./live-api";
import { StudentSync, type StudentRealtime } from "./realtime";
import { StudentError, type StudentRuntime } from "../types";

export function createLiveRuntime(): StudentRuntime {
  // Fragment credentials never reach the page request/referrer. Remove before
  // fetching, retaining only in the HTTP adapter's private memory.
  const fragment = new URLSearchParams(window.location.hash.slice(1));
  const privateToken = fragment.has("ticket")
    ? fragment.get("ticket")!
    : undefined;
  if (fragment.has("ticket"))
    window.history.replaceState(
      null,
      "",
      window.location.pathname + window.location.search,
    );
  let journal: Storage | null = null;
  try {
    journal = window.sessionStorage;
  } catch {
    /* Writes fail closed; public reads remain usable. */
  }
  const api = new LiveStudentApi({
    fetch: window.fetch.bind(window),
    journal,
    origin: window.location.origin,
    privateToken,
  });
  const clock = { now: () => new Date() };
  const events: StudentRealtime = {
    subscribe(listener) {
      listener({ kind: "connection", connected: false });
      const online = () => listener({ kind: "hint", version: 0 });
      window.addEventListener("online", online);
      return () => window.removeEventListener("online", online);
    },
  };
  const sync = new StudentSync(api, events, clock, {
    isVisible: () => document.visibilityState === "visible",
    isTicketPage: () => window.location.pathname === "/student/ticket",
    onChange(callback) {
      document.addEventListener("visibilitychange", callback);
      return () => document.removeEventListener("visibilitychange", callback);
    },
  });
  return {
    api,
    clock,
    sync,
    agentAvailable: false,
    agent: {
      async consult() {
        throw new StudentError(
          "AGENT_UNAVAILABLE",
          "Personal Agent live integration is not available. Use ordinary ticketing.",
        );
      },
      async confirm() {
        throw new StudentError(
          "APPROVAL_REQUIRED",
          "Live Agent issuance is not enabled. No ticket request was sent.",
        );
      },
      decline() {},
    },
    start() {
      sync.start();
      return () => sync.stop();
    },
  };
}
