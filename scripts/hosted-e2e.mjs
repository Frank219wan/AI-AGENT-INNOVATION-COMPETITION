// In-hours end-to-end run against the HOSTED dev Supabase project
// (parcelflow-dev) through a running ParcelFlow app. Produces evidence files.
//
// Usage (from the repo root, app already running against hosted Supabase):
//   node --env-file=.env.local scripts/hosted-e2e.mjs [base-url] [flags]
// base-url defaults to http://localhost:3000; production is
// https://parcelflow-ai.vercel.app (pass it to test the deployed site).
// Flags:
//   --preflight        read-only checks + staff sign-in only (any time of day)
//   --with-skip        also wait out the no-show timer (station setting, default 180 s) and skip a ticket
//   --no-announcement  do not publish the synthetic announcement
//   --allow-nonempty   run even if the queue already has tickets (not advised)
//   --out <dir>        evidence directory (default ./evidence)
// Env (read from .env.local or the shell; never printed or saved):
//   NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY,
//   E2E_STAFF_PASSWORD (required), E2E_MANAGER_PASSWORD (optional),
//   E2E_STAFF_EMAIL / E2E_MANAGER_EMAIL (default *.demo@example.com),
//   E2E_PROJECT_REF (default hbrlydegfhpcxgpwfmxg), FLOW_ORIGIN (optional).
// This script never reads the service-role key, creates no Auth users and
// writes only through the public HTTP API, like a student or staff member.
// Evidence never contains ticket tokens, cookies, passwords or JWTs.
import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const outIndex = args.indexOf("--out");
const outDir = outIndex >= 0 ? args[outIndex + 1] : "evidence";
const base = (
  args.find((a, i) => !a.startsWith("--") && args[i - 1] !== "--out") ??
  "http://localhost:3000"
).replace(/\/$/, "");
const preflightOnly = flag("--preflight");

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const projectRef = process.env.E2E_PROJECT_REF ?? "hbrlydegfhpcxgpwfmxg";
const staffEmail = process.env.E2E_STAFF_EMAIL ?? "staff.demo@example.com";
const managerEmail =
  process.env.E2E_MANAGER_EMAIL ?? "manager.demo@example.com";
const staffPassword = process.env.E2E_STAFF_PASSWORD;
const managerPassword = process.env.E2E_MANAGER_PASSWORD;
if (!supabaseUrl || !anonKey) {
  stop(
    "NEXT_PUBLIC_SUPABASE_URL / _ANON_KEY missing (use --env-file=.env.local)",
  );
}
if (!staffPassword) {
  stop(
    "E2E_STAFF_PASSWORD missing. Run: read -s E2E_STAFF_PASSWORD; export E2E_STAFF_PASSWORD",
  );
}
function stop(message) {
  console.error(`STOP ${message}`);
  process.exit(2);
}
const supabaseHost = new URL(supabaseUrl).hostname;
const isLocalSupabase = /^(127\.0\.0\.1|localhost)$/.test(supabaseHost);
if (!isLocalSupabase && !supabaseHost.startsWith(`${projectRef}.`)) {
  stop(`Supabase URL is not project ${projectRef}; refusing to run`);
}

const stationId = "00000000-0000-4000-8000-000000000001";
const startedAt = new Date();
const kl = (d = new Date()) =>
  d.toLocaleString("sv-SE", { timeZone: "Asia/Kuala_Lumpur" });
const steps = [];
const notes = {};
let failures = 0;

function check(name, ok, detail = {}) {
  const entry = { at: kl(), name, ok: Boolean(ok), ...detail };
  steps.push(entry);
  if (!ok) failures += 1;
  const extra = ok ? "" : ` ${JSON.stringify(detail)}`;
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${extra}`);
  return Boolean(ok);
}
const brief = (r) => ({
  status: r.status,
  code: r.json?.error?.code,
  reason: r.json?.error?.details?.reason,
  ms: r.ms,
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let origin = process.env.FLOW_ORIGIN ?? null;
async function call(
  path,
  { method = "GET", token, cookie, body, key, from } = {},
) {
  const headers = {};
  if (token) headers.authorization = `Bearer ${token}`;
  if (cookie) headers.cookie = cookie;
  if (method !== "GET") {
    headers["content-type"] = "application/json";
    headers.origin = from ?? origin;
  }
  if (key) headers["idempotency-key"] = key;
  const t0 = Date.now();
  const response = await fetch(`${base}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: "manual",
  });
  const text = await response.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = { raw: text.slice(0, 200) };
  }
  return {
    status: response.status,
    headers: response.headers,
    json,
    ms: Date.now() - t0,
  };
}

async function browser() {
  const r = await call("/api/browser-session", { method: "POST" });
  const cookie = (r.headers.get("set-cookie") ?? "").split(";", 1)[0];
  if (r.status !== 200 || !cookie)
    throw new Error(`browser-session ${r.status}`);
  return cookie;
}

// Production builds compare Origin with https://<host>; `next dev` with the
// request protocol. Probe which one the server accepts (no write happens:
// without a cookie the route answers 401 after the origin check).
async function detectOrigin() {
  if (origin) return origin;
  const host = new URL(base).host;
  for (const candidate of [
    new URL(base).origin,
    `https://${host}`,
    `http://${host}`,
  ]) {
    origin = candidate;
    const r = await call("/api/agent/issue-approval", {
      method: "POST",
      body: { stationId },
    });
    if (r.status === 401) return candidate;
  }
  throw new Error("No Origin accepted by the app; set FLOW_ORIGIN");
}

function anon() {
  return createClient(supabaseUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
async function signIn(email, password) {
  const { data, error } = await anon().auth.signInWithPassword({
    email,
    password,
  });
  if (error) return { error: error.message };
  return { token: data.session.access_token };
}

function gitCommit() {
  try {
    return execFileSync("git", ["rev-parse", "--short", "HEAD"])
      .toString()
      .trim();
  } catch {
    return "unknown";
  }
}

// ---------------- Realtime listener ----------------
const hints = [];
let realtimeClient = null;
async function startRealtime() {
  realtimeClient = anon();
  const status = await new Promise((resolve) => {
    const timer = setTimeout(() => resolve("TIMEOUT"), 10000);
    realtimeClient
      .channel("e2e-station-version")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "station_realtime" },
        (payload) => hints.push({ at: Date.now(), row: payload.new }),
      )
      .subscribe((s) => {
        if (s === "SUBSCRIBED" || s === "CHANNEL_ERROR" || s === "TIMED_OUT") {
          clearTimeout(timer);
          resolve(s);
        }
      });
  });
  return status;
}
async function waitForHint(sinceCount, ms = 5000) {
  const start = Date.now();
  while (Date.now() - start < ms) {
    if (hints.length > sinceCount) return Date.now() - start;
    await sleep(50);
  }
  return null;
}
const latencies = [];
async function expectHint(label, before) {
  if (!realtimeClient) return;
  const latency = await waitForHint(before);
  if (latency !== null) latencies.push(latency);
  check(`realtime hint after ${label} (<5 s)`, latency !== null, {
    latencyMs: latency,
  });
}

// ---------------- Cleanup bookkeeping ----------------
const ours = []; // { label, cookie, ticketId }
let pausedByUs = false;
let staffToken = null;

async function cleanup() {
  const report = [];
  try {
    if (pausedByUs && staffToken) {
      const r = await call("/api/staff/issuance", {
        method: "POST",
        token: staffToken,
        body: { paused: false },
      });
      report.push(`resume ${r.status}`);
    }
    if (!staffToken) return report;
    const q = await call("/api/staff/queue", { token: staffToken });
    const snapshot = q.json?.data;
    if (!snapshot) return report;
    const ids = new Set(ours.map((t) => t.ticketId));
    if (snapshot.current && ids.has(snapshot.current.id)) {
      const r = await call("/api/staff/queue/actions", {
        method: "POST",
        token: staffToken,
        body: {
          action: "complete",
          ticketId: snapshot.current.id,
          expectedVersion: snapshot.current.version,
        },
        key: `e2e-cleanup-${randomUUID()}`,
      });
      report.push(`complete ${snapshot.current.displayNumber} ${r.status}`);
    }
    for (const waiting of snapshot.waiting.filter((t) => ids.has(t.id))) {
      const owner = ours.find((t) => t.ticketId === waiting.id);
      const r = await call("/api/tickets/me/cancel", {
        method: "POST",
        cookie: owner.cookie,
        body: { expectedVersion: waiting.version },
        key: `e2e-cleanup-${randomUUID()}`,
      });
      report.push(`cancel ${waiting.displayNumber} ${r.status}`);
    }
  } catch (error) {
    report.push(`cleanup error ${error.message}`);
  }
  return report;
}

function writeEvidence(extra = {}) {
  mkdirSync(outDir, { recursive: true });
  const stamp = kl(startedAt).replace(/[: ]/g, "").replace(/-/g, "");
  const mode = preflightOnly ? "preflight" : "full";
  const file = join(outDir, `hosted-e2e-${mode}-${stamp}.json`);
  const passed = steps.filter((s) => s.ok).length;
  const result = {
    run: {
      mode,
      startedAtKL: kl(startedAt),
      finishedAtKL: kl(),
      appBase: base,
      supabaseProject: isLocalSupabase ? "local" : projectRef,
      gitCommit: gitCommit(),
      flags: args.filter((a) => a.startsWith("--")),
    },
    summary: { passed, failed: failures, total: steps.length },
    realtimeLatencyMs: latencies,
    notes,
    steps,
    ...extra,
  };
  writeFileSync(file, `${JSON.stringify(result, null, 2)}\n`);
  const md = [
    `# ParcelFlow hosted E2E (${mode}) ${result.summary.failed ? "FAILED" : "PASSED"}`,
    "",
    `- Time (Asia/Kuala_Lumpur): ${result.run.startedAtKL} to ${result.run.finishedAtKL}`,
    `- App: ${base}; Supabase: ${result.run.supabaseProject}; commit ${result.run.gitCommit}`,
    `- Checks: ${passed}/${steps.length} passed`,
    latencies.length
      ? `- Realtime hint latency: min ${Math.min(...latencies)} ms, max ${Math.max(...latencies)} ms (n=${latencies.length})`
      : "- Realtime: no latency samples",
    "",
    "| Time | Result | Check | HTTP | Detail |",
    "| --- | --- | --- | --- | --- |",
    ...steps.map(
      (s) =>
        `| ${s.at.slice(11)} | ${s.ok ? "PASS" : "FAIL"} | ${s.name} | ${s.status ?? ""} | ${[s.code, s.reason, s.ms !== undefined ? `${s.ms} ms` : "", s.latencyMs != null ? `${s.latencyMs} ms` : "", s.info ?? ""].filter(Boolean).join(" ")} |`,
    ),
    "",
    extra.cleanup?.length ? `Cleanup: ${extra.cleanup.join(", ")}` : "",
  ].join("\n");
  writeFileSync(file.replace(/\.json$/, ".md"), `${md}\n`);
  console.log(`\nEvidence: ${file} (+ .md)`);
}

// =============================================================
async function preflight() {
  console.log(`== Preflight ${kl()} KL, app ${base}`);
  const health = await call("/api/health");
  check("app health 200", health.status === 200, brief(health));
  const hours = await call("/api/stations/current/hours");
  check("station hours 200", hours.status === 200, brief(hours));
  const summary = await call("/api/stations/current/queue");
  check(
    "public queue summary 200 (hosted DB reachable)",
    summary.status === 200,
    brief(summary),
  );
  notes.publicSummaryAtStart = summary.json?.data ?? null;

  await detectOrigin();
  check("same-origin write accepted", true, { info: `Origin ${origin}` });

  const noToken = await call("/api/staff/queue");
  check(
    "staff queue without token 401",
    noToken.status === 401,
    brief(noToken),
  );
  const staff = await signIn(staffEmail, staffPassword);
  check("staff.demo sign-in (Supabase Auth)", !!staff.token, {
    info: staff.error,
  });
  staffToken = staff.token ?? null;
  if (staffToken) {
    const q = await call("/api/staff/queue", { token: staffToken });
    check(
      "staff queue 200 role=staff (migration 006 + staff_members)",
      q.status === 200 && q.json?.data?.role === "staff",
      { ...brief(q), info: q.json?.data?.role },
    );
    check(
      "staff projection has no token/digest",
      !/token|digest/i.test(JSON.stringify(q.json ?? {})),
    );
    notes.staffQueueAtStart = q.json?.data
      ? {
          operatingDate: q.json.data.operatingDate,
          operatingStatus: q.json.data.operatingStatus,
          current: q.json.data.current?.displayNumber ?? null,
          waitingCount: q.json.data.waitingCount,
          counts: q.json.data.counts,
        }
      : null;
  }
  if (managerPassword) {
    const manager = await signIn(managerEmail, managerPassword);
    check("manager.demo sign-in", !!manager.token, { info: manager.error });
    if (manager.token) {
      const q = await call("/api/staff/queue", { token: manager.token });
      check(
        "staff queue 200 role=manager",
        q.status === 200 && q.json?.data?.role === "manager",
        { ...brief(q), info: q.json?.data?.role },
      );
    }
  } else {
    console.log("INFO E2E_MANAGER_PASSWORD not set; manager check skipped");
  }

  const { data: rt, error: rtError } = await anon()
    .from("station_realtime")
    .select("*");
  check(
    "anon can read station_realtime (migration 007), only 3 columns",
    !rtError &&
      rt?.length === 1 &&
      JSON.stringify(Object.keys(rt[0]).sort()) ===
        JSON.stringify(["station_id", "updated_at", "version"]),
    {
      info:
        rtError?.message ?? JSON.stringify(rt?.[0] ? Object.keys(rt[0]) : rt),
    },
  );
  const rtStatus = await startRealtime();
  check(
    "Realtime channel subscribed with anon key",
    rtStatus === "SUBSCRIBED",
    { info: rtStatus },
  );
  if (rtStatus !== "SUBSCRIBED") realtimeClient = null;
  // Realtime can miss changes in the first seconds after subscribing; the
  // pages refetch on SUBSCRIBED for this reason. Warm up before measuring.
  else if (!preflightOnly) await sleep(3000);

  const operatingStatus = summary.json?.data?.operatingStatus;
  console.log(
    `INFO operatingStatus=${operatingStatus}, waiting=${summary.json?.data?.waitingCount}, called=${summary.json?.data?.currentlyCalled}`,
  );
  if (operatingStatus === "closed") {
    // Outside hours: confirm issuance refuses (B1); no ticket is written.
    const cookie = await browser();
    const closed = await call("/api/tickets", {
      method: "POST",
      cookie,
      body: { stationId },
      key: `e2e-${randomUUID()}`,
    });
    check(
      "outside hours: POST /api/tickets 409 STATION_CLOSED",
      closed.status === 409 && closed.json?.error?.code === "STATION_CLOSED",
      brief(closed),
    );
  }
  return { operatingStatus, staffSnapshot: notes.staffQueueAtStart };
}

async function fullRun(pre) {
  console.log(`\n== Full run ${kl()} KL`);
  if (pre.operatingStatus !== "open") {
    check("station open for full run", false, {
      info: `operatingStatus=${pre.operatingStatus}`,
    });
    return;
  }
  if (!staffToken) return;
  const busy =
    pre.staffSnapshot &&
    (pre.staffSnapshot.current || pre.staffSnapshot.waitingCount > 0);
  if (busy && !flag("--allow-nonempty")) {
    check("queue empty before full run", false, {
      info: JSON.stringify(pre.staffSnapshot),
    });
    console.log(
      "Queue is not empty. Clear it in the staff view first, or pass --allow-nonempty.",
    );
    return;
  }
  const staffPost = (path, body, key) =>
    call(path, { method: "POST", token: staffToken, body, key });
  const ticketGet = (token) => call(`/api/tickets/${token}`);

  // ---- 1. Student A: direct "Get a ticket" (no extra confirm by design).
  const cookieA = await browser();
  const csrf = await call("/api/tickets", {
    method: "POST",
    cookie: cookieA,
    body: { stationId },
    key: `e2e-${randomUUID()}`,
    from: "https://attacker.example",
  });
  check("A: cross-site issue 403", csrf.status === 403, brief(csrf));
  const keyA = `e2e-${randomUUID()}`;
  let before = hints.length;
  const issuedA = await call("/api/tickets", {
    method: "POST",
    cookie: cookieA,
    body: { stationId },
    key: keyA,
  });
  const ticketA = issuedA.json?.data?.ticket;
  const tokenA = issuedA.json?.data?.token;
  check(
    "A: POST /api/tickets 201 waiting",
    issuedA.status === 201 && ticketA?.status === "waiting",
    { ...brief(issuedA), info: ticketA?.displayNumber },
  );
  if (!ticketA) return;
  ours.push({ label: "A", cookie: cookieA, ticketId: ticketA.id });
  check(
    "A: response no-store",
    issuedA.headers.get("cache-control") === "no-store",
    { info: issuedA.headers.get("cache-control") },
  );
  await expectHint("issue A", before);
  const replayA = await call("/api/tickets", {
    method: "POST",
    cookie: cookieA,
    body: { stationId },
    key: keyA,
  });
  check(
    "A: same-key replay 200 same ticket",
    replayA.status === 200 && replayA.json?.data?.ticket?.id === ticketA.id,
    brief(replayA),
  );
  const dupA = await call("/api/tickets", {
    method: "POST",
    cookie: cookieA,
    body: { stationId },
    key: `e2e-${randomUUID()}`,
  });
  check(
    "A: second ticket 409 ACTIVE_TICKET",
    dupA.status === 409 &&
      dupA.json?.error?.details?.reason === "ACTIVE_TICKET",
    brief(dupA),
  );
  const meA = await call("/api/tickets/me", { cookie: cookieA });
  check(
    "A: GET /api/tickets/me recovers ticket",
    meA.status === 200 && meA.json?.data?.id === ticketA.id,
    brief(meA),
  );
  const linkA = await ticketGet(tokenA);
  check(
    "A: private link 200",
    linkA.status === 200 && linkA.json?.data?.id === ticketA.id,
    brief(linkA),
  );

  // ---- 2. Student B: Personal Agent issuance after human confirmation.
  const cookieB = await browser();
  const noApproval = await call("/api/agent/issue-ticket", {
    method: "POST",
    cookie: cookieB,
    body: { stationId, approvalId: randomUUID() },
    key: `e2e-${randomUUID()}`,
  });
  check(
    "B: Agent issue without real approval 403 APPROVAL_REQUIRED",
    noApproval.status === 403 &&
      noApproval.json?.error?.code === "APPROVAL_REQUIRED",
    brief(noApproval),
  );
  const approvalB = await call("/api/agent/issue-approval", {
    method: "POST",
    cookie: cookieB,
    body: { stationId },
  });
  const approvalId = approvalB.json?.data?.approvalId;
  check(
    "B: student confirm -> issue-approval 201",
    approvalB.status === 201 && !!approvalId,
    { ...brief(approvalB), info: approvalB.json?.data?.expiresAt },
  );
  const otherBrowser = await call("/api/agent/issue-ticket", {
    method: "POST",
    cookie: cookieA,
    body: { stationId, approvalId },
    key: `e2e-${randomUUID()}`,
  });
  check(
    "B: approval not usable by another browser (403)",
    otherBrowser.status === 403,
    brief(otherBrowser),
  );
  const keyB = `e2e-${randomUUID()}`;
  before = hints.length;
  const issuedB = await call("/api/agent/issue-ticket", {
    method: "POST",
    cookie: cookieB,
    body: { stationId, approvalId },
    key: keyB,
  });
  const ticketB = issuedB.json?.data?.ticket;
  const tokenB = issuedB.json?.data?.token;
  check(
    "B: Agent issue-ticket 201 waiting",
    issuedB.status === 201 && ticketB?.status === "waiting" && !!tokenB,
    { ...brief(issuedB), info: ticketB?.displayNumber },
  );
  if (ticketB) ours.push({ label: "B", cookie: cookieB, ticketId: ticketB.id });
  await expectHint("Agent issue B", before);
  check("B: peopleAhead = 1", ticketB?.peopleAhead === 1, {
    info: String(ticketB?.peopleAhead),
  });
  const replayB = await call("/api/agent/issue-ticket", {
    method: "POST",
    cookie: cookieB,
    body: { stationId, approvalId },
    key: keyB,
  });
  check(
    "B: same-key retry 200 same token",
    replayB.status === 200 && replayB.json?.data?.token === tokenB,
    brief(replayB),
  );
  const reuseB = await call("/api/agent/issue-ticket", {
    method: "POST",
    cookie: cookieB,
    body: { stationId, approvalId },
    key: `e2e-${randomUUID()}`,
  });
  check(
    "B: reused approval 409 APPROVAL_USED",
    reuseB.status === 409 &&
      reuseB.json?.error?.details?.reason === "APPROVAL_USED",
    brief(reuseB),
  );
  if (tokenB) {
    const linkB = await ticketGet(tokenB);
    check("B: private link 200", linkB.status === 200, brief(linkB));
  }

  // ---- 3. Student C: issue then cancel (cookie cancel).
  const cookieC = await browser();
  const issuedC = await call("/api/tickets", {
    method: "POST",
    cookie: cookieC,
    body: { stationId },
    key: `e2e-${randomUUID()}`,
  });
  const ticketC = issuedC.json?.data?.ticket;
  check("C: POST /api/tickets 201", issuedC.status === 201, {
    ...brief(issuedC),
    info: ticketC?.displayNumber,
  });
  if (ticketC) {
    ours.push({ label: "C", cookie: cookieC, ticketId: ticketC.id });
    before = hints.length;
    const cancelC = await call("/api/tickets/me/cancel", {
      method: "POST",
      cookie: cookieC,
      body: { expectedVersion: ticketC.version },
      key: `e2e-${randomUUID()}`,
    });
    check(
      "C: cancel 200 cancelled",
      cancelC.status === 200 && cancelC.json?.data?.status === "cancelled",
      brief(cancelC),
    );
    await expectHint("cancel C", before);
  }

  // ---- 4. Staff: queue view, call A, recall, guards, complete.
  let q = await call("/api/staff/queue", { token: staffToken });
  // Manager-configurable since Business Rules v1.3 (default 180 s).
  const noShowSeconds = q.json?.data?.noShowTimeoutSeconds ?? 180;
  const waitingIds = q.json?.data?.waiting?.map((t) => t.id) ?? [];
  check(
    "staff: FIFO waiting = [A, B]",
    JSON.stringify(waitingIds.slice(0, 2)) ===
      JSON.stringify([ticketA.id, ticketB?.id]) &&
      q.json?.data?.waitingCount === (busy ? q.json.data.waitingCount : 2),
    { ...brief(q), info: `waitingCount=${q.json?.data?.waitingCount}` },
  );
  const callKey = `e2e-call-${randomUUID()}`;
  before = hints.length;
  const called = await staffPost(
    "/api/staff/queue/actions",
    { action: "call_next" },
    callKey,
  );
  const calledA = called.json?.data?.ticket;
  check(
    "staff: call_next calls A",
    called.status === 200 &&
      calledA?.id === ticketA.id &&
      calledA?.status === "called",
    { ...brief(called), info: calledA?.displayNumber },
  );
  await expectHint("call A", before);
  const callReplay = await staffPost(
    "/api/staff/queue/actions",
    { action: "call_next" },
    callKey,
  );
  check(
    "staff: same-key call_next replays",
    callReplay.status === 200 &&
      callReplay.json?.data?.ticket?.id === calledA?.id,
    brief(callReplay),
  );
  const second = await staffPost(
    "/api/staff/queue/actions",
    { action: "call_next" },
    `e2e-call-${randomUUID()}`,
  );
  check(
    "staff: second call_next 409 CALLED_TICKET_EXISTS",
    second.status === 409 &&
      second.json?.error?.details?.reason === "CALLED_TICKET_EXISTS",
    brief(second),
  );
  const seenA = await ticketGet(tokenA);
  check(
    "A: student page shows called",
    seenA.json?.data?.status === "called",
    brief(seenA),
  );
  if (!calledA) return;
  const recalled = await staffPost(
    "/api/staff/queue/actions",
    {
      action: "recall",
      ticketId: calledA.id,
      expectedVersion: calledA.version,
    },
    `e2e-recall-${randomUUID()}`,
  );
  check(
    "staff: recall keeps calledAt",
    recalled.status === 200 &&
      recalled.json?.data?.ticket?.calledAt === calledA.calledAt,
    brief(recalled),
  );
  const versionA = recalled.json?.data?.ticket?.version ?? calledA.version;
  const early = await staffPost(
    "/api/staff/queue/actions",
    { action: "skip", ticketId: calledA.id, expectedVersion: versionA },
    `e2e-skip-${randomUUID()}`,
  );
  check(
    `staff: skip before ${noShowSeconds} s 409 NO_SHOW_TIMER`,
    early.status === 409 &&
      early.json?.error?.details?.reason === "NO_SHOW_TIMER",
    brief(early),
  );
  const stale = await staffPost(
    "/api/staff/queue/actions",
    { action: "complete", ticketId: calledA.id, expectedVersion: 0 },
    `e2e-done-${randomUUID()}`,
  );
  check(
    "staff: stale complete 409 STALE_VERSION",
    stale.status === 409 &&
      stale.json?.error?.details?.reason === "STALE_VERSION",
    brief(stale),
  );
  before = hints.length;
  const doneA = await staffPost(
    "/api/staff/queue/actions",
    { action: "complete", ticketId: calledA.id, expectedVersion: versionA },
    `e2e-done-${randomUUID()}`,
  );
  check(
    "staff: complete A 200",
    doneA.status === 200 && doneA.json?.data?.ticket?.status === "completed",
    brief(doneA),
  );
  await expectHint("complete A", before);
  const finalA = await ticketGet(tokenA);
  check(
    "A: student page shows completed",
    finalA.json?.data?.status === "completed",
    brief(finalA),
  );

  // ---- 5. Staff: call the Agent-issued ticket B, then skip (optional) or complete.
  if (ticketB) {
    const calledLocalAt = Date.now();
    const calledBres = await staffPost(
      "/api/staff/queue/actions",
      { action: "call_next" },
      `e2e-call-${randomUUID()}`,
    );
    const calledB = calledBres.json?.data?.ticket;
    check(
      "staff: call_next calls Agent ticket B",
      calledBres.status === 200 && calledB?.id === ticketB.id,
      { ...brief(calledBres), info: calledB?.displayNumber },
    );
    const seenB = await ticketGet(tokenB);
    check(
      "B: student page shows called",
      seenB.json?.data?.status === "called",
      brief(seenB),
    );
    if (calledB && flag("--with-skip")) {
      // Measure the timer on the server's own clock (skipEligibleAt - calledAt)
      // so a skewed laptop clock cannot shorten or stretch the wait.
      const timerMs =
        Date.parse(calledB.skipEligibleAt) - Date.parse(calledB.calledAt);
      check(
        `B5: no-show timer is ${noShowSeconds} s`,
        timerMs === noShowSeconds * 1000,
        {
          info: `${timerMs} ms`,
        },
      );
      const waitMs = Math.max(0, calledLocalAt + timerMs - Date.now()) + 3000;
      console.log(
        `INFO waiting ${Math.round(waitMs / 1000)} s for the no-show timer (B5)`,
      );
      await sleep(waitMs);
      const skipped = await staffPost(
        "/api/staff/queue/actions",
        {
          action: "skip",
          ticketId: calledB.id,
          expectedVersion: calledB.version,
        },
        `e2e-skip-${randomUUID()}`,
      );
      check(
        `staff: skip B after ${noShowSeconds} s 200`,
        skipped.status === 200 &&
          skipped.json?.data?.ticket?.status === "skipped",
        brief(skipped),
      );
      const finalB = await ticketGet(tokenB);
      check(
        "B: student page shows skipped",
        finalB.json?.data?.status === "skipped",
        brief(finalB),
      );
    } else if (calledB) {
      const doneB = await staffPost(
        "/api/staff/queue/actions",
        {
          action: "complete",
          ticketId: calledB.id,
          expectedVersion: calledB.version,
        },
        `e2e-done-${randomUUID()}`,
      );
      check(
        "staff: complete B 200",
        doneB.status === 200 &&
          doneB.json?.data?.ticket?.status === "completed",
        brief(doneB),
      );
      const finalB = await ticketGet(tokenB);
      check(
        "B: student page shows completed",
        finalB.json?.data?.status === "completed",
        brief(finalB),
      );
    }
  }

  // ---- 6. Pause / resume issuance.
  const paused = await staffPost("/api/staff/issuance", {
    paused: true,
    reason: "E2E synthetic break",
  });
  pausedByUs = paused.status === 200;
  check(
    "staff: pause issuance 200",
    paused.status === 200 && paused.json?.data?.operatingStatus === "paused",
    brief(paused),
  );
  const cookieD = await browser();
  const blocked = await call("/api/tickets", {
    method: "POST",
    cookie: cookieD,
    body: { stationId },
    key: `e2e-${randomUUID()}`,
  });
  check(
    "D: issue while paused 409 ISSUANCE_PAUSED",
    blocked.status === 409 && blocked.json?.error?.code === "ISSUANCE_PAUSED",
    brief(blocked),
  );
  const resumed = await staffPost("/api/staff/issuance", { paused: false });
  if (resumed.status === 200) pausedByUs = false;
  check(
    "staff: resume issuance 200 open",
    resumed.status === 200 && resumed.json?.data?.operatingStatus === "open",
    brief(resumed),
  );

  // ---- 7. Announcement with human approval.
  if (!flag("--no-announcement")) {
    const text = `E2E test notice ${kl().slice(11, 16)}: synthetic message, please ignore.`;
    const ap = await staffPost("/api/staff/announcements/approval", {
      stationId,
      text,
    });
    check("staff: announcement approval 201", ap.status === 201, brief(ap));
    const changed = await staffPost("/api/staff/announcements", {
      text: `${text}!`,
      approvalId: ap.json?.data?.approvalId,
    });
    check(
      "staff: edited text after approval 403 APPROVAL_REQUIRED",
      changed.status === 403 &&
        changed.json?.error?.code === "APPROVAL_REQUIRED",
      brief(changed),
    );
    before = hints.length;
    const pub = await staffPost("/api/staff/announcements", {
      text,
      approvalId: ap.json?.data?.approvalId,
    });
    check("staff: publish announcement 201", pub.status === 201, brief(pub));
    await expectHint("announcement", before);
    const summary = await call("/api/stations/current/queue");
    check(
      "public summary shows announcement",
      summary.json?.data?.announcement === text,
      brief(summary),
    );
  }

  // ---- 8. Final state.
  q = await call("/api/staff/queue", { token: staffToken });
  const snap = q.json?.data;
  notes.staffQueueAtEnd = snap
    ? {
        current: snap.current?.displayNumber ?? null,
        waitingCount: snap.waitingCount,
        counts: snap.counts,
      }
    : null;
  check(
    "final: no called ticket of ours",
    !snap?.current || !ours.some((t) => t.ticketId === snap.current.id),
    brief(q),
  );
}

let fatal = null;
let cleanupReport = [];
try {
  const pre = await preflight();
  if (!preflightOnly) await fullRun(pre);
} catch (error) {
  fatal = error.message;
  check("run aborted", false, { info: error.message });
} finally {
  if (!preflightOnly) cleanupReport = await cleanup();
  if (cleanupReport.length) console.log(`Cleanup: ${cleanupReport.join(", ")}`);
  if (realtimeClient) await realtimeClient.removeAllChannels();
  writeEvidence({ cleanup: cleanupReport, fatal });
}
console.log(failures ? `${failures} check(s) failed` : "All checks passed");
process.exit(failures ? 1 : 0);
