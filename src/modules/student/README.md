# M3 student frontend — Mock MVP

Local development demo for Issue #4. Entry points: `/student`, `/student/ticket`,
and `/student/assistant`. All product copy is English. No shared contract, global
theme, backend route, database, dependency, or CI configuration is changed.

## Baseline and boundaries

The branch remains based on `76f14f8cb2dcc79f852fec30634b355cac8775a7`.
Frank authorized v1.1 **behavior**, while forbidding integration of the pending
`e9ff93c` baseline. Those documents were inspected read-only.

- `adapters/shared.ts` consumes the existing `QueueReadApi` and shared fixtures.
- `types.ts` defines an M3-only `StudentTicket` presentation model, extending the
  shared read model with `expired` and a synthetic `version`.
- `mocks/student-mock.ts` adds local write simulation, persistence validation,
  controlled scenarios, daily numbering and closing reconciliation. It does not
  copy the pending shared contracts or implement a backend service.
- `services/realtime.ts` is a transport-independent refresh coordinator with an
  injectable API, realtime source, clock and visibility source.
- `mocks/agent-mock.ts` is deterministic conversation and proposal state, with
  explicit confirm/decline, 120-second expiry and single consumption. It is not
  M2's runtime, an Agent tool executor, or a security approval implementation.
- `types.ts` exposes the local `StudentRuntime`, `StudentApi` and
  `StudentAgentClient` ports. UI and Provider depend only on these ports.
  `services/runtime.ts` rejects production bootstrap unless a Live factory is
  supplied; it dynamically loads `mocks/browser-runtime.ts` only in development.
  Optional `runtime.demo` contains scenario controls; Live adapters need none.
- `student.module.css` contains all student colors, spacing and responsive rules.

## Synthetic behavior

The demo runs only when `NODE_ENV=development`. Production shows an unavailable
message and never instantiates the demo. No live API, Supabase Realtime, or LLM is
called. Only validated synthetic queue/ticket records and a synthetic clock anchor
are kept in browser localStorage. There are no tokens, approval handles, real
credentials or personal records. Each demo scenario has an isolated journal.
Storage denial is visible and falls back to session memory. Once a read or write
fails, this instance stops reading the journal: current memory is authoritative,
including successful issuance and cancellation. Refresh recovery is then unavailable.

The default synthetic clock starts on **2026-12-10 at 14:35 Asia/Kuala_Lumpur** and
advances with elapsed time. It survives refresh without changing the system clock.
Use `?demo=waiting`, `next`, `called`, `completed`, `skipped`, `cancelled`, `expired`,
`closed`, `paused`, `late`, `network-error`, `issue-error`, `conflict`, or `agent-unavailable` to
load a prepared snapshot. The collapsible demo controls load/reset a scenario,
disconnect/reconnect the event stream or send a version-gap hint. They are not
staff queue controls. Reset affects only that scenario's synthetic storage.

Ticket issuance is restricted to daily 14:00 inclusive–17:00 exclusive. One active
ticket is retained in a scenario's browser journal; direct double clicks and
repeated request keys do not allocate a second active ticket. Waiting is the only
cancellable status. At 17:00, waiting/called become terminal expired; terminal
history is retained. A new local operating date clears the active queue and starts
numbering at A001. A replay returns the original ticket's current historical state.
This browser-only simulation provides no cross-process transaction, abuse-control,
authorization, distributed idempotency, RLS, audit or real staff-operation guarantee.

`peopleAhead` excludes the current call. The alert appears only for waiting tickets
with 0–3 ahead; zero is next, never called. Estimates are explicitly assumed (two
minutes per waiting person, one minute of remaining current service, zero measured
samples), exclude travel and personal service time, and promise no deadline.

Realtime hints arrive every 20 seconds in the demo. All hints trigger authoritative
adapter reads, including version gaps. Reconnect and visibility return refresh
immediately. Only a visible disconnected ticket page polls every ten seconds.
An independent clock boundary timer refreshes at opening/closing. Subscriptions and
timers are cleaned up. Ordinary hints/polls share one in-flight read and at most
one pending refresh, so slow reads remain publishable. Source replacement, writes
and unmount invalidate older responses. Reads time out after 30 seconds and abort;
the Live read port **must honor AbortSignal and settle after cancellation**. A port
that ignores cancellation is surfaced as timed out without spawning overlapping
requests; retry resumes after it settles or the source is replaced.

Confirmed write responses are retained independently of follow-up reads. A failed
read cannot erase an issued ticket or restore a cancelled one; the UI explains that
queue information remains unverified. `OUTCOME_UNKNOWN` never implies success and
blocks new writes until authoritative recovery finds the active ticket. A negative
read alone cannot resolve an unknown request. Real idempotency recovery, including
unknown cancellation outcomes, needs M1's adapter and is not implemented here.

Synthetic approval validates expiry, canonical action, operating day/status, queue
version and active-ticket conflicts at the synchronous allocation boundary, after
all simulated waits. Consumption and allocation share that boundary. Concurrent
confirmation joins one operation; exact safe replays return the same ticket's
current state. This is a single-instance Mock guarantee, not server authorization
or a cross-tab transaction. Test-only read/write fault scenarios exercise these
boundaries without changing shared fixtures or contracts.

## Live integration checklist (reference only; not implemented)

| Target                             | Future mapping and dependency                                                                                                                                                       |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/stations/current/queue`  | Shared `QueueSummary`, public aggregate version; no ticket/token list.                                                                                                              |
| `GET /api/stations/current/hours`  | Name, timezone, fixed daily 14:00–17:00 hours and operating status.                                                                                                                 |
| `POST /api/tickets`                | JSON `{ stationId }`, `Idempotency-Key` header. Browser credential comes from the server's recovery cookie, never JSON. Return actual `{ ticket, token }` privately to the browser. |
| `GET /api/tickets/me`              | Cookie-backed active recovery; 404 means no active ticket. Preserve terminal history separately from active recovery.                                                               |
| `GET /api/tickets/{token}`         | Private historical read, including expired. No-store/no-referrer and safe handling remain M1 responsibilities. No live token handling is implemented here.                          |
| `POST /api/tickets/{token}/cancel` | `{ expectedVersion }`; a 409 refetches current state and requires the user to review again.                                                                                         |
| `POST /api/agent/issue-approval`   | M1/M2 server-created, actor/action-bound, expiring single-use approval after explicit human confirmation. Never deliver a private token, cookie or approval context to the LLM.     |
| Realtime                           | Replace `SyntheticRealtime` with the authorized version-hint transport; reuse HTTP refetch behavior.                                                                                |

Current v0.1 issuance/Agent schemas place credentials, idempotency and approval in
fields that differ from target v1.1. This module deliberately never uses those
write schemas. **The read `TicketView` in the inspected v1.1 target still lacks a
version even though cancellation requires `expectedVersion`.** M1 must confirm
which authoritative projection supplies it; the demo's ticket version is not a
claim about the wire contract, and must not be replaced with a guessed queue version.
M1 must also confirm recovery/bootstrap, CSRF, token delivery and error semantics.
M2 must provide the approved conversational proposal/result interface and the real
confirmation integration. No alternative HTTP endpoint has been invented.

After reviewed contracts reach main and Frank authorizes synchronization, retain
the UI and tests, adjust `types.ts` / `adapters/shared.ts`, replace the mock imports
in `services/runtime.ts` with approved adapters, and confirm the version/approval
mapping. Do not merge a pending branch to make the UI compile.

## Verification

Using the existing portable development terminal:

```text
pnpm test:unit
pnpm exec playwright test tests/e2e/student --workers=1
pnpm exec next typegen
pnpm check
pnpm format:check
git diff --check
```

`next typegen` refreshes ignored route types when an old production `.next/types`
cache still contains only `/` while the development cache includes the new student
layout. This resolves the local generated-type conflict without changing shared
TypeScript or Next.js configuration.

Student browser tests use existing Microsoft Edge on Windows and the default
Playwright Chromium on other platforms. They use localhost to satisfy the Next.js
development origin policy. No shared Playwright config or browser dependency is
changed. Set `STUDENT_SCREENSHOT_DIR` to a local output directory for the seven
named screenshots; otherwise evidence stays in ignored Playwright test outputs.
Browser evidence hides only the framework developer toolbar. The product demo
label stays visible. Browser tests cover 375/390/430/768/1440px and real controls;
unit tests additionally cover request races, cleanup and disconnected polling.

No live backend, real identity/token recovery, staff actions, paid AI, production
deployment, background push or real campus queue has been verified by these tests.
