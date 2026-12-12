import type { Page, Route } from "@playwright/test";
import { DEFAULT_STATION_SETTINGS } from "../../../src/lib/business-rules";
import { mockQueueSummary, mockTicket } from "../../../src/lib/mocks/fixtures";
import type { TicketView } from "../../../src/lib/contracts/queue";

export const privateToken = `pt1.v1.${"A".repeat(43)}`; // Synthetic, never a real credential.
export async function httpFixture(page: Page) {
  const state = {
    queue: structuredClone(mockQueueSummary),
    ticket: { ...structuredClone(mockTicket), version: 7 },
    active: null as TicketView | null,
    historical: null as TicketView | null,
    readsFail: false,
    operatingHours: structuredClone(DEFAULT_STATION_SETTINGS.operatingHours),
    writes: [] as {
      path: string;
      body: unknown;
      key?: string;
      cookie?: string;
    }[],
    issueKeys: new Map<string, TicketView>(),
  };
  const ok = (route: Route, data: unknown, headers?: Record<string, string>) =>
    route.fulfill({ json: { data }, headers });
  const fail = (
    route: Route,
    code: string,
    status: number,
    headers?: Record<string, string>,
  ) =>
    route.fulfill({
      status,
      json: {
        error: {
          code,
          message: "Synthetic rejection",
          requestId: "http-fixture",
        },
      },
      headers,
    });
  const handlers = {
    async issue(route: Route) {
      const key = route.request().headers()["idempotency-key"];
      if (!state.issueKeys.has(key)) state.issueKeys.set(key, state.ticket);
      const ticket = state.issueKeys.get(key)!;
      state.active = ticket;
      state.historical = ticket;
      await ok(route, { ticket, token: privateToken });
    },
    async cancel(route: Route) {
      const cancelled: TicketView = {
        ...state.ticket,
        status: "cancelled",
        peopleAhead: null,
        version: state.ticket.version + 1,
      };
      state.active = null;
      state.historical = cancelled;
      await ok(route, cancelled);
    },
  };
  // Catch every API call. No test request may escape to a real hosted database.
  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (request.method() === "POST") {
      state.writes.push({
        path,
        body: request.postData() ? request.postDataJSON() : null,
        key: request.headers()["idempotency-key"],
        cookie: request.headers().cookie,
      });
      if (path === "/api/browser-session")
        return ok(
          route,
          { ready: true },
          {
            "Set-Cookie":
              "pf_browser=synthetic-browser; HttpOnly; SameSite=Strict; Path=/",
          },
        );
      if (path === "/api/tickets") return handlers.issue(route);
      if (path.endsWith("/cancel")) return handlers.cancel(route);
    } else {
      if (state.readsFail) return fail(route, "UPSTREAM_UNAVAILABLE", 503);
      if (path === "/api/stations/current/queue") return ok(route, state.queue);
      if (path === "/api/stations/current/hours")
        return ok(route, {
          ...DEFAULT_STATION_SETTINGS,
          ...state.queue,
          name: state.queue.stationName,
          timezone: "Asia/Kuala_Lumpur",
          operatingHours: state.operatingHours,
        });
      if (path === "/api/tickets/me")
        return state.active
          ? ok(route, state.active)
          : fail(route, "NOT_FOUND", 404);
      if (path === `/api/tickets/${privateToken}`)
        return state.historical
          ? ok(route, state.historical)
          : fail(route, "NOT_FOUND", 404);
    }
    throw new Error(
      `Unexpected student HTTP request: ${request.method()} ${path}`,
    );
  });
  return { state, handlers, ok, fail };
}
