// End-to-end HTTP check of the student ticket flow against a running app.
// Usage: node tests/integration/http-flow.mjs <base-url> [--expect-closed]
// The app must use a disposable/local Supabase project. Synthetic data only.
import { randomUUID } from "node:crypto";

const base = process.argv[2] ?? "http://127.0.0.1:3000";
const expectClosed = process.argv.includes("--expect-closed");
const host = new URL(base).host;
// Production builds compare Origin against https://<Host>.
const origin = process.env.FLOW_ORIGIN ?? `https://${host}`;
const stationId = "00000000-0000-4000-8000-000000000001";
let failures = 0;

function check(name, ok, detail = "") {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : ` ${detail}`}`);
  if (!ok) failures += 1;
}

async function call(path, { method = "GET", cookie, body, key, from } = {}) {
  const headers = {};
  if (cookie) headers.cookie = cookie;
  if (method !== "GET") {
    headers.origin = from ?? origin;
    headers["content-type"] = "application/json";
  }
  if (key) headers["idempotency-key"] = key;
  const response = await fetch(`${base}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: "manual",
  });
  const text = await response.text();
  return {
    status: response.status,
    headers: response.headers,
    json: text ? JSON.parse(text) : null,
  };
}

async function browserSession() {
  const response = await call("/api/browser-session", { method: "POST" });
  const setCookie = response.headers.get("set-cookie") ?? "";
  check("browser session 200", response.status === 200, response.status);
  check(
    "cookie is HttpOnly + SameSite=Strict",
    /HttpOnly/i.test(setCookie) && /SameSite=Strict/i.test(setCookie),
  );
  return setCookie.split(";", 1)[0];
}

const cookieA = await browserSession();
const cookieB = await browserSession();

if (expectClosed) {
  const closed = await call("/api/tickets", {
    method: "POST",
    cookie: cookieA,
    body: { stationId },
    key: `flow-${randomUUID()}`,
  });
  check(
    "issue outside 14:00-17:00 is 409 STATION_CLOSED",
    closed.status === 409 && closed.json?.error?.code === "STATION_CLOSED",
    JSON.stringify(closed.json),
  );
  process.exit(failures ? 1 : 0);
}

const csrf = await call("/api/tickets", {
  method: "POST",
  cookie: cookieA,
  body: { stationId },
  key: `flow-${randomUUID()}`,
  from: "https://attacker.example",
});
check("cross-origin issue 403", csrf.status === 403, csrf.status);

const issueKey = `flow-${randomUUID()}`;
const issued = await call("/api/tickets", {
  method: "POST",
  cookie: cookieA,
  body: { stationId },
  key: issueKey,
});
check("issue 201", issued.status === 201, JSON.stringify(issued.json));
check(
  "issue response is no-store",
  issued.headers.get("cache-control") === "no-store",
);
const { ticket, token } = issued.json?.data ?? {};
check("ticket waiting", ticket?.status === "waiting", JSON.stringify(ticket));

const replay = await call("/api/tickets", {
  method: "POST",
  cookie: cookieA,
  body: { stationId },
  key: issueKey,
});
check(
  "exact replay 200 with same token",
  replay.status === 200 &&
    replay.json?.data?.token === token &&
    replay.json?.data?.ticket?.id === ticket?.id,
  JSON.stringify(replay.json),
);

const stolen = await call("/api/tickets", {
  method: "POST",
  cookie: cookieB,
  body: { stationId },
  key: issueKey,
});
check(
  "another browser with the same key gets its own ticket, not the token",
  stolen.status === 201 &&
    stolen.json?.data?.token !== token &&
    stolen.json?.data?.ticket?.id !== ticket?.id,
  JSON.stringify(stolen.json),
);

const second = await call("/api/tickets", {
  method: "POST",
  cookie: cookieA,
  body: { stationId },
  key: `flow-${randomUUID()}`,
});
check(
  "second active ticket 409 ACTIVE_TICKET",
  second.status === 409 &&
    second.json?.error?.details?.reason === "ACTIVE_TICKET",
  JSON.stringify(second.json),
);

const byToken = await call(`/api/tickets/${token}`);
check(
  "private link read",
  byToken.status === 200 && byToken.json?.data?.id === ticket?.id,
  byToken.status,
);
const tampered = await call(`/api/tickets/${token.slice(0, -2)}AA`);
check("tampered token 404", tampered.status === 404, tampered.status);

const recovered = await call("/api/tickets/me", { cookie: cookieA });
check(
  "cookie recovery",
  recovered.status === 200 && recovered.json?.data?.id === ticket?.id,
  recovered.status,
);

const queue = await call("/api/stations/current/queue");
check(
  "queue summary has no private identifiers",
  queue.status === 200 &&
    !JSON.stringify(queue.json).includes(ticket?.id) &&
    !JSON.stringify(queue.json).includes(token),
);

const wrongVersion = await call("/api/tickets/me/cancel", {
  method: "POST",
  cookie: cookieA,
  body: { expectedVersion: 99 },
  key: `flow-${randomUUID()}`,
});
check(
  "cookie cancel stale version 409",
  wrongVersion.status === 409 &&
    wrongVersion.json?.error?.details?.reason === "STALE_VERSION",
  JSON.stringify(wrongVersion.json),
);

const cancelKey = `flow-${randomUUID()}`;
const cancelled = await call("/api/tickets/me/cancel", {
  method: "POST",
  cookie: cookieA,
  body: { expectedVersion: recovered.json?.data?.version },
  key: cancelKey,
});
check(
  "cookie cancel 200",
  cancelled.status === 200 && cancelled.json?.data?.status === "cancelled",
  JSON.stringify(cancelled.json),
);
const cancelReplay = await call("/api/tickets/me/cancel", {
  method: "POST",
  cookie: cookieA,
  body: { expectedVersion: recovered.json?.data?.version },
  key: cancelKey,
});
check(
  "cookie cancel replay 200",
  cancelReplay.status === 200 && cancelReplay.json?.data?.id === ticket?.id,
  JSON.stringify(cancelReplay.json),
);
const afterCancel = await call("/api/tickets/me", { cookie: cookieA });
check("no active ticket after cancel", afterCancel.status === 404);

// Browser B cancels by private token instead.
const tokenB = stolen.json?.data?.token;
const cancelB = await call(`/api/tickets/${tokenB}/cancel`, {
  method: "POST",
  body: { expectedVersion: stolen.json?.data?.ticket?.version },
  key: `flow-${randomUUID()}`,
});
check(
  "token cancel 200",
  cancelB.status === 200 && cancelB.json?.data?.status === "cancelled",
  JSON.stringify(cancelB.json),
);

const reissue = await call("/api/tickets", {
  method: "POST",
  cookie: cookieA,
  body: { stationId },
  key: `flow-${randomUUID()}`,
});
check("new ticket after cancel 201", reissue.status === 201, reissue.status);

console.log(
  failures ? `${failures} check(s) failed` : "All HTTP flow checks passed",
);
process.exit(failures ? 1 : 0);
