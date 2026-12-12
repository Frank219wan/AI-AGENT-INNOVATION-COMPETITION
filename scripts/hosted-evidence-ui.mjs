// UI evidence run against the HOSTED app (synthetic demo station only).
// Captures: (a) staff announcement with the human approval dialog,
// (b) end-of-day auto-expiry with manager-configured hours, then restores
// hours to 14:00-17:00.
//
// Usage (repo root; passwords already exported with `read -s`):
//   node --env-file=.env.local scripts/hosted-evidence-ui.mjs [base-url]
// Needs: E2E_STAFF_PASSWORD, E2E_MANAGER_PASSWORD. Never printed or saved.
import { chromium } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const base = (
  process.argv.slice(2).find((a) => !a.startsWith("--")) ??
  "https://ai-agent-innovation-competition.vercel.app"
).replace(/\/$/, "");
const staffEmail = process.env.E2E_STAFF_EMAIL ?? "staff.demo@example.com";
const managerEmail =
  process.env.E2E_MANAGER_EMAIL ?? "manager.demo@example.com";
const staffPassword = process.env.E2E_STAFF_PASSWORD;
const managerPassword = process.env.E2E_MANAGER_PASSWORD;
if (!staffPassword || !managerPassword) {
  console.error("E2E_STAFF_PASSWORD / E2E_MANAGER_PASSWORD missing");
  process.exit(2);
}
const RESTORE = { open: "14:00", close: "17:00" };
const LEAD_MINUTES = Number(process.env.CLOSE_IN_MINUTES ?? 4);

const klParts = (d = new Date()) =>
  Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Kuala_Lumpur",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(d)
      .map((p) => [p.type, p.value]),
  );
const klStamp = (d) => {
  const p = klParts(d);
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}:${p.second}`;
};
const day = klParts();
const outDir = join(
  "evidence",
  `hosted-${day.year}-${day.month}-${day.day}`,
);
mkdirSync(outDir, { recursive: true });

const log = [];
let shotNo = process.argv.includes("--expired-shot") ? 12 : process.argv.includes("--finish") ? 8 : 0;
function note(text) {
  const line = `${klStamp()} ${text}`;
  log.push(line);
  console.log(line);
}
async function shot(page, name) {
  shotNo += 1;
  const file = `${String(shotNo).padStart(2, "0")}-${name}.png`;
  await page.screenshot({ path: join(outDir, file), fullPage: true });
  note(`screenshot ${file}`);
  return file;
}

// ---- API helpers (bearer only in memory) ----
const supabase = () =>
  createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
async function token(email, password) {
  const { data, error } = await supabase().auth.signInWithPassword({
    email,
    password,
  });
  if (error) throw new Error(`sign-in failed for ${email}: ${error.message}`);
  return data.session.access_token;
}
async function staffQueue(bearer) {
  const res = await fetch(`${base}/api/staff/queue`, {
    headers: { authorization: `Bearer ${bearer}` },
  });
  const json = await res.json();
  if (!res.ok) throw new Error(`staff queue ${res.status}`);
  const d = json.data;
  return {
    operatingStatus: d.operatingStatus,
    operatingDate: d.operatingDate,
    waitingCount: d.waitingCount,
    current: d.current ? d.current.displayNumber : null,
    counts: d.counts,
    hours: d.hours ?? null,
    version: d.version,
  };
}
async function putHours(bearer, open, close) {
  const res = await fetch(`${base}/api/staff/settings/hours`, {
    method: "PUT",
    headers: {
      authorization: `Bearer ${bearer}`,
      "content-type": "application/json",
      origin: new URL(base).origin,
    },
    body: JSON.stringify({ open, close }),
  });
  return res.status;
}

async function signInUi(page, email, password) {
  await page.goto(`${base}/staff`);
  await page.getByLabel("Staff email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page
    .getByRole("button", { name: "Sign out" })
    .first()
    .waitFor({ timeout: 20000 });
}
async function openView(page, label) {
  await page
    .getByRole("navigation", { name: "Staff navigation" })
    .getByRole("button", { name: label })
    .click();
}
async function setHoursUi(page, open, close, tag) {
  await openView(page, "Station settings");
  const form = page.getByRole("form", { name: "Operating hours" });
  await form.waitFor();
  await form.getByLabel("Opens at").fill(open);
  await form.getByLabel("Closes at").fill(close);
  await shot(page, `${tag}-hours-form`);
  await form.getByRole("button", { name: "Save operating hours" }).click();
  await page
    .getByText(`Operating hours saved: ${open}–${close} daily.`)
    .waitFor({ timeout: 15000 });
  await shot(page, `${tag}-hours-saved`);
}

const summary = {};
const browser = await chromium
  .launch({ channel: "chrome" })
  .catch(() => chromium.launch());
const ctx = () =>
  browser.newContext({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 2,
    locale: "en-GB",
  });
const managerToken = await token(managerEmail, managerPassword);
const staffToken = await token(staffEmail, staffPassword);
let hoursChanged = false;
let failed = null;

const finishOnly = process.argv.includes("--finish") || process.argv.includes("--expired-shot");
try {
  note(`app ${base}`);
  if (process.argv.includes("--expired-shot")) {
    // Read-only: capture the loaded staff overview with today's expired count.
    const after = await staffQueue(staffToken);
    summary.afterClose = after;
    note(`staff queue now: ${JSON.stringify(after)}`);
    const staff = await (await ctx()).newPage();
    await signInUi(staff, staffEmail, staffPassword);
    await staff.getByText("Expired today").waitFor({ timeout: 30000 });
    await staff.waitForTimeout(1500);
    await shot(staff, "staff-overview-expired-today");
    await openView(staff, "Operations Agent");
    await staff.getByText("Expired this shift").waitFor({ timeout: 30000 });
    await staff.waitForTimeout(1500);
    await shot(staff, "staff-operations-expired-this-shift");
    summary.expiredOk = after.counts?.expired >= 1 && after.waitingCount === 0;
    note(`expired>=1 and waiting=0: ${summary.expiredOk}`);
    throw "done";
  }
  if (finishOnly) {
    // A synthetic ticket is already waiting under demo hours: wait for the
    // close, capture the expiry, then restore normal hours.
    hoursChanged = true;
    const h = await fetch(`${base}/api/stations/current/hours`).then((r) =>
      r.json(),
    );
    const close = h.data.operatingHours.monday[0].close;
    summary.demoHours = h.data.operatingHours.monday[0];
    const mid = await staffQueue(staffToken);
    summary.afterIssue = mid;
    note(`before close (${close} KL): ${JSON.stringify(mid)}`);
    const staff = await (await ctx()).newPage();
    await signInUi(staff, staffEmail, staffPassword);
    await shot(staff, "staff-overview-ticket-waiting");
    const [hh, mm] = close.split(":").map(Number);
    const p = klParts();
    const nowMin = Number(p.hour) * 60 + Number(p.minute) + Number(p.second) / 60;
    const waitMs = (hh * 60 + mm - nowMin) * 60000 + 30000;
    note(`waiting ${Math.round(waitMs / 1000)} s for close at ${close} KL`);
    if (waitMs > 0) await new Promise((r) => setTimeout(r, waitMs));
    const after = await staffQueue(staffToken);
    summary.afterClose = after;
    note(`after close: ${JSON.stringify(after)}`);
    await staff.reload();
    await staff.getByRole("button", { name: "Sign out" }).first().waitFor();
    await shot(staff, "staff-overview-expired");
    summary.expiredOk = after.counts?.expired >= 1 && after.waitingCount === 0;
    note(`expired>=1 and waiting=0: ${summary.expiredOk}`);
    const manager = await (await ctx()).newPage();
    await signInUi(manager, managerEmail, managerPassword);
    await setHoursUi(manager, RESTORE.open, RESTORE.close, "manager-restore");
    hoursChanged = false;
    throw "done";
  }
  const before = await staffQueue(staffToken);
  summary.before = before;
  note(`before: ${JSON.stringify(before)}`);
  if (before.waitingCount > 0 || before.current) {
    throw new Error("queue has unfinished tickets; refusing to change hours");
  }

  // ---- 1. Manager opens the station until a close time a few minutes ahead
  const now = new Date();
  const closeDate = new Date(
    Math.ceil((now.getTime() + LEAD_MINUTES * 60000) / 60000) * 60000,
  );
  const cp = klParts(closeDate);
  if (cp.day !== day.day) throw new Error("close would cross midnight KL");
  const close = `${cp.hour}:${cp.minute}`;
  const open = "00:00";
  summary.demoHours = { open, close };
  const manager = await (await ctx()).newPage();
  await signInUi(manager, managerEmail, managerPassword);
  note(`manager.demo signed in; setting demo hours ${open}-${close}`);
  hoursChanged = true;
  await setHoursUi(manager, open, close, "manager-demo");

  // ---- 2. Staff publishes an announcement after explicit human approval
  const staff = await (await ctx()).newPage();
  await signInUi(staff, staffEmail, staffPassword);
  note("staff.demo signed in");
  await shot(staff, "staff-overview-open");
  await openView(staff, "Operations Agent");
  const text = `Synthetic demo notice: pickup desk open until ${close} tonight for an end-of-day test. Unfinished tickets expire at closing.`;
  await staff.getByLabel("Announcement text").fill(text);
  await shot(staff, "staff-announcement-draft");
  await staff.getByRole("button", { name: "Review announcement" }).click();
  const dialog = staff.getByRole("dialog");
  await dialog.getByRole("button", { name: "Approve and publish" }).waitFor();
  await shot(staff, "staff-announcement-approval-dialog");
  note("human approval dialog shown; approving the exact text");
  await dialog.getByRole("button", { name: "Approve and publish" }).click();
  await staff
    .getByText("Announcement published to the station.", { exact: true })
    .waitFor({ timeout: 15000 });
  await shot(staff, "staff-announcement-published");
  summary.announcement = text;
  const pub = await fetch(`${base}/api/stations/current/queue`).then((r) =>
    r.json(),
  );
  summary.publicAnnouncement = pub?.data?.announcement ?? null;
  note(
    `public summary announcement matches: ${summary.publicAnnouncement === text}`,
  );

  // ---- 3. A student takes a ticket
  const student = await (await ctx()).newPage();
  await student.goto(`${base}/student`);
  await student.getByRole("button", { name: "Get a Ticket" }).click();
  await student
    .getByRole("button", { name: "Confirm & Get Ticket" })
    .waitFor();
  await shot(student, "student-issue-confirmation");
  await student.getByRole("button", { name: "Confirm & Get Ticket" }).click();
  // Wait for the issue request to finish before leaving the page.
  const issued = student
    .getByText("YOUR TICKET NUMBER")
    .or(student.getByRole("link", { name: /View my ticket/ }))
    .or(student.locator("main [role=alert]"));
  await issued.first().waitFor({ timeout: 45000 });
  if (await student.locator("main [role=alert]").count()) {
    await shot(student, "student-issue-error");
    throw new Error(
      `ticket issue failed: ${await student.locator("main [role=alert]").first().innerText()}`,
    );
  }
  if (!(await student.getByText("YOUR TICKET NUMBER").count())) {
    await student.goto(`${base}/student/ticket`);
  }
  await student.getByText("YOUR TICKET NUMBER").waitFor({ timeout: 20000 });
  await shot(student, "student-ticket-waiting");
  const mid = await staffQueue(staffToken);
  summary.afterIssue = mid;
  note(`after issue: ${JSON.stringify(mid)}`);
  await staff.reload();
  await staff.getByRole("button", { name: "Sign out" }).first().waitFor();
  await shot(staff, "staff-overview-ticket-waiting");

  // ---- 4. Wait past closing time, then let the server expire the ticket
  const waitMs = closeDate.getTime() + 30000 - Date.now();
  note(`waiting ${Math.round(waitMs / 1000)} s for close at ${close} KL`);
  if (waitMs > 0) await new Promise((r) => setTimeout(r, waitMs));
  const after = await staffQueue(staffToken);
  summary.afterClose = after;
  note(`after close: ${JSON.stringify(after)}`);
  await staff.reload();
  await staff.getByRole("button", { name: "Sign out" }).first().waitFor();
  await shot(staff, "staff-overview-expired");
  await student.reload();
  await student.waitForTimeout(3000);
  await shot(student, "student-ticket-expired");
  summary.expiredOk = after.counts?.expired >= 1 && after.waitingCount === 0;
  note(`expired>=1 and waiting=0: ${summary.expiredOk}`);

  // ---- 5. Restore normal hours through the manager UI
  await manager.reload();
  await manager.getByRole("button", { name: "Sign out" }).first().waitFor();
  await setHoursUi(manager, RESTORE.open, RESTORE.close, "manager-restore");
  hoursChanged = false;
} catch (e) {
  if (e === "done") failed = null;
  else {
  failed = e.message;
  note(`FAILED: ${e.message}`);
  }
} finally {
  if (hoursChanged) {
    const status = await putHours(managerToken, RESTORE.open, RESTORE.close);
    note(`restore hours via API -> HTTP ${status}`);
  }
  const hours = await fetch(`${base}/api/stations/current/hours`).then((r) =>
    r.json(),
  );
  summary.finalHours = hours?.data?.operatingHours?.monday ?? null;
  note(`final hours: ${JSON.stringify(summary.finalHours)}`);
  await browser.close();
  summary.result = failed ? `FAILED: ${failed}` : "PASSED";
  writeFileSync(
    join(outDir, process.argv.includes("--expired-shot") ? "ui-evidence-expired.json" : finishOnly ? "ui-evidence-finish.json" : "ui-evidence.json"),
    JSON.stringify(summary, null, 2),
  );
  writeFileSync(
    join(outDir, process.argv.includes("--expired-shot") ? "ui-evidence-expired.md" : finishOnly ? "ui-evidence-finish.md" : "ui-evidence.md"),
    `# Hosted UI evidence (${summary.result})\n\nApp: ${base}\n\n` +
      "Synthetic demo station only. No passwords, tokens or cookies recorded.\n\n" +
      "```\n" +
      log.join("\n") +
      "\n```\n",
  );
  console.log(`\nEvidence: ${outDir}  Result: ${summary.result}`);
  process.exit(failed ? 1 : 0);
}
