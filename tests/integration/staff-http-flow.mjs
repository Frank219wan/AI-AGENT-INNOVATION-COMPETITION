// End-to-end check of staff APIs, Realtime hints and Agent-write approvals
// against a running app backed by a LOCAL `supabase start` stack.
// Usage: node tests/integration/staff-http-flow.mjs <base-url>
// Run on a freshly reset stack (`supabase db reset`): it expects an empty queue.
// Env: NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY,
//      SUPABASE_SERVICE_ROLE_KEY (local demo keys only). Station must be open.
// Creates synthetic staff users. Never point this at a shared or hosted project.
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";

const base = process.argv[2] ?? "http://127.0.0.1:3000";
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !anonKey || !serviceKey) throw new Error("Supabase env required");
if (!/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(url)) {
  throw new Error("Refusing to run against a non-local Supabase URL");
}
const origin = process.env.FLOW_ORIGIN ?? `https://${new URL(base).host}`;
const stationId = "00000000-0000-4000-8000-000000000001";
let failures = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : ` ${detail}`}`);
  if (!ok) failures += 1;
};

const admin = createClient(url, serviceKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

async function staffToken(role, member = true) {
  const email = `staff-${randomUUID()}@example.test`;
  const password = randomUUID();
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  if (error) throw error;
  if (member) {
    const insert = await admin.from("staff_members").insert({
      auth_user_id: data.user.id,
      station_id: stationId,
      role,
    });
    if (insert.error) throw insert.error;
  }
  const client = createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const signIn = await client.auth.signInWithPassword({ email, password });
  if (signIn.error) throw signIn.error;
  return signIn.data.session.access_token;
}

async function call(path, { method = "GET", token, body, key, cookie } = {}) {
  const headers = {};
  if (token) headers.authorization = `Bearer ${token}`;
  if (cookie) headers.cookie = cookie;
  if (method !== "GET") {
    headers["content-type"] = "application/json";
    headers.origin = origin;
  }
  if (key) headers["idempotency-key"] = key;
  const response = await fetch(`${base}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  return {
    status: response.status,
    headers: response.headers,
    json: text ? JSON.parse(text) : null,
  };
}

async function browser() {
  const response = await call("/api/browser-session", { method: "POST" });
  return (response.headers.get("set-cookie") ?? "").split(";", 1)[0];
}

// ---- Realtime: subscribe as an anonymous page would.
const hints = [];
const realtime = createClient(url, anonKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const subscribed = new Promise((resolve) => {
  realtime
    .channel("flow-station-version")
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "station_realtime" },
      (payload) => hints.push({ at: Date.now(), row: payload.new }),
    )
    .subscribe((status) => status === "SUBSCRIBED" && resolve());
});
await subscribed;
check("realtime subscribed with anon key", true);
// Supabase Realtime can miss changes in the first seconds after the first
// subscription on a fresh stack; pages refetch on SUBSCRIBED for this reason.
await new Promise((r) => setTimeout(r, 3000));

async function waitForHint(sinceCount, ms = 3000) {
  const start = Date.now();
  while (Date.now() - start < ms) {
    if (hints.length > sinceCount) return Date.now() - start;
    await new Promise((r) => setTimeout(r, 50));
  }
  return null;
}

// ---- Students issue tickets.
const cookies = [await browser(), await browser(), await browser()];
for (const [index, cookie] of cookies.entries()) {
  const before = hints.length;
  const issued = await call("/api/tickets", {
    method: "POST",
    cookie,
    body: { stationId },
    key: `flow-${randomUUID()}`,
  });
  check(`student ${index + 1} issue 201`, issued.status === 201, issued.status);
  const latency = await waitForHint(before);
  check(
    `realtime hint after issue ${index + 1} within 3 s`,
    latency !== null,
    "no event",
  );
  if (latency !== null) console.log(`  latency ${latency} ms`);
}
const lastHint = hints.at(-1)?.row ?? {};
check(
  "realtime payload has only station_id/version/updated_at",
  JSON.stringify(Object.keys(lastHint).sort()) ===
    JSON.stringify(["station_id", "updated_at", "version"]),
  JSON.stringify(lastHint),
);

// ---- Staff auth.
const staff = await staffToken("staff");
const outsider = await staffToken("staff", false);
check(
  "staff queue without token 401",
  (await call("/api/staff/queue")).status === 401,
);
check(
  "staff queue for non-member 403",
  (await call("/api/staff/queue", { token: outsider })).status === 403,
);
let queue = await call("/api/staff/queue", { token: staff });
check(
  "staff queue 200 with 3 waiting",
  queue.status === 200 && queue.json.data.waitingCount === 3,
  JSON.stringify(queue.json),
);
check(
  "staff projection has no token or digest",
  !/token|digest/i.test(JSON.stringify(queue.json)),
);

// ---- Staff actions.
const callKey = `flow-call-${randomUUID()}`;
let before = hints.length;
const called = await call("/api/staff/queue/actions", {
  method: "POST",
  token: staff,
  body: { action: "call_next" },
  key: callKey,
});
check(
  "call_next calls A001",
  called.status === 200 && called.json.data.ticket.displayNumber === "A001",
  JSON.stringify(called.json),
);
check("realtime hint after call", (await waitForHint(before)) !== null);
const replay = await call("/api/staff/queue/actions", {
  method: "POST",
  token: staff,
  body: { action: "call_next" },
  key: callKey,
});
check(
  "same-key call_next replays",
  replay.status === 200 &&
    replay.json.data.ticket.id === called.json.data.ticket.id,
);
const second = await call("/api/staff/queue/actions", {
  method: "POST",
  token: staff,
  body: { action: "call_next" },
  key: `flow-call-${randomUUID()}`,
});
check(
  "second call_next 409 CALLED_TICKET_EXISTS",
  second.status === 409 &&
    second.json.error.details?.reason === "CALLED_TICKET_EXISTS",
);
const ticket = called.json.data.ticket;
const recalled = await call("/api/staff/queue/actions", {
  method: "POST",
  token: staff,
  body: {
    action: "recall",
    ticketId: ticket.id,
    expectedVersion: ticket.version,
  },
  key: `flow-recall-${randomUUID()}`,
});
check(
  "recall keeps calledAt",
  recalled.status === 200 &&
    recalled.json.data.ticket.calledAt === ticket.calledAt,
);
const early = await call("/api/staff/queue/actions", {
  method: "POST",
  token: staff,
  body: {
    action: "skip",
    ticketId: ticket.id,
    expectedVersion: recalled.json.data.ticket.version,
  },
  key: `flow-skip-${randomUUID()}`,
});
check(
  "skip before 180 s is 409 NO_SHOW_TIMER",
  early.status === 409 && early.json.error.details?.reason === "NO_SHOW_TIMER",
);
const stale = await call("/api/staff/queue/actions", {
  method: "POST",
  token: staff,
  body: { action: "complete", ticketId: ticket.id, expectedVersion: 0 },
  key: `flow-done-${randomUUID()}`,
});
check(
  "stale complete is 409 STALE_VERSION",
  stale.status === 409 && stale.json.error.details?.reason === "STALE_VERSION",
);
const done = await call("/api/staff/queue/actions", {
  method: "POST",
  token: staff,
  body: {
    action: "complete",
    ticketId: ticket.id,
    expectedVersion: recalled.json.data.ticket.version,
  },
  key: `flow-done-${randomUUID()}`,
});
check(
  "complete 200",
  done.status === 200 && done.json.data.ticket.status === "completed",
);

// ---- Pause / resume.
const paused = await call("/api/staff/issuance", {
  method: "POST",
  token: staff,
  body: { paused: true, reason: "Synthetic break" },
});
check(
  "pause 200",
  paused.status === 200 && paused.json.data.operatingStatus === "paused",
);
const blocked = await call("/api/tickets", {
  method: "POST",
  cookie: await browser(),
  body: { stationId },
  key: `flow-${randomUUID()}`,
});
check(
  "issue while paused 409 ISSUANCE_PAUSED",
  blocked.status === 409 && blocked.json.error.code === "ISSUANCE_PAUSED",
);
const resumed = await call("/api/staff/issuance", {
  method: "POST",
  token: staff,
  body: { paused: false },
});
check(
  "resume 200",
  resumed.status === 200 && resumed.json.data.operatingStatus === "open",
);

// ---- Personal Agent approval: route + RPC (the executor calls this RPC).
const agentCookie = await browser();
const approval = await call("/api/agent/issue-approval", {
  method: "POST",
  cookie: agentCookie,
  body: { stationId },
});
check(
  "issue approval 201",
  approval.status === 201 && approval.json.data.action === "issue_ticket",
  JSON.stringify(approval.json),
);
const crossSite = await fetch(`${base}/api/agent/issue-approval`, {
  method: "POST",
  headers: {
    "content-type": "application/json",
    origin: "https://evil.example",
    cookie: agentCookie,
  },
  body: JSON.stringify({ stationId }),
});
check("cross-site issue approval 403", crossSite.status === 403);
const missing = await admin.rpc("issue_ticket_with_approval_hex", {
  p_station_id: stationId,
  p_browser_digest_hex: "ab".repeat(32),
  p_approval_id: randomUUID(),
  p_idempotency_key: `flow-${randomUUID()}`,
  p_fingerprint_hex: "ab".repeat(32),
  p_ticket_id: randomUUID(),
  p_token_digest_hex: "cd".repeat(32),
  p_key_version: "v1",
});
check(
  "approval RPC resolves by name; unknown approval refused",
  !missing.error && missing.data?.code === "APPROVAL_REQUIRED",
  JSON.stringify(missing),
);

// ---- Announcement approval + publish.
const text = "Synthetic notice: the counter closes at 17:00.";
const annApproval = await call("/api/staff/announcements/approval", {
  method: "POST",
  token: staff,
  body: { stationId, text },
});
check("announcement approval 201", annApproval.status === 201);
const changed = await call("/api/staff/announcements", {
  method: "POST",
  token: staff,
  body: { text: `${text}!`, approvalId: annApproval.json.data.approvalId },
});
check(
  "changed text 403 APPROVAL_REQUIRED",
  changed.status === 403 && changed.json.error.code === "APPROVAL_REQUIRED",
);
before = hints.length;
const published = await call("/api/staff/announcements", {
  method: "POST",
  token: staff,
  body: { text, approvalId: annApproval.json.data.approvalId },
});
check("publish 201", published.status === 201, JSON.stringify(published.json));
check("realtime hint after publish", (await waitForHint(before)) !== null);
const summary = await call("/api/stations/current/queue");
check(
  "public summary shows the announcement",
  summary.json.data.announcement === text,
);

await realtime.removeAllChannels();
if (failures > 0) {
  console.error(`${failures} check(s) failed`);
  process.exit(1);
}
console.log("All staff/realtime/approval HTTP checks passed");
