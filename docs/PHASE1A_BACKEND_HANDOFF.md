# Phase 1A backend implementation handoff

**Branch:** `feature/m2-queue-api` (historical name; owned by M1). **Issue:** #3. This branch includes PR #8 and #9 contents; PR #10 was merged into the #9 branch. PR #8 and #9 are not on `main`, so `main` is not yet the contract baseline. Business Rules v1.1 supersedes the previous cross-day queue-draining design. M1/M2 review of [ticket-token security](TICKET_TOKEN_SECURITY.md) remains a hard gate for wiring live issuance.

## Implemented versus available

| Endpoint or component                                             | Status                                                          | Notes                                                                                                                                                   |
| ----------------------------------------------------------------- | --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /api/browser-session`                                       | Implemented and locally HTTP-tested                             | Same-origin `Origin` required; creates/preserves 30-day HttpOnly, SameSite=Strict cookie; Secure in production. New contract addition for M1/M2 review. |
| `GET /api/stations/current/queue`                                 | Implemented adapter and PostgreSQL projection                   | Database-backed HTTP success not tested against Supabase/PostgREST. Aggregate only.                                                                     |
| `GET /api/stations/current/hours`                                 | Implemented adapter and PostgreSQL projection                   | Same integration limitation.                                                                                                                            |
| `GET /api/tickets/me`                                             | Implemented adapter and PostgreSQL projection                   | Cookie digest binds active-ticket recovery; same integration limitation.                                                                                |
| `GET /api/tickets/{token}`                                        | Implemented adapter and PostgreSQL projection                   | Digest lookup and HMAC verification; same integration limitation. Hosting access-log redaction still requires verification.                             |
| `POST /api/tickets`                                               | Implemented after M1 security review (2026-12-10)               | Same-origin, cookie-bound, idempotent; wired to `issue_ticket_atomic_hex`. HTTP flow tested against a local Supabase stack (PostgREST, Postgres 17).    |
| `charge_agent_request`                                            | Implemented PostgreSQL function; wired to M2 consultation route | Charged once per bound-browser consultation before reads or provider work; M1 review of the HTTP boundary remains required.                             |
| `POST /api/tickets/{token}/cancel`, `POST /api/tickets/me/cancel` | Implemented; SQL locally tested                                 | Token-based and cookie-bound cancellation of a waiting ticket; exact-key replay.                                                                        |
| Staff, announcement and approval HTTP routes                      | Not implemented in Phase 1A                                     | Follow-on M1 work.                                                                                                                                      |

The SQL migrations create the schema, indexes, partial uniqueness guards, default-deny RLS, read projections, fixed-minute distributed rate counters, transition trigger and an isolated atomic issuance function. Corrective migration `202612090003_operating_hours_expiration.sql` fixes daily hours at 14:00–17:00, adds terminal `expired`, and makes read/issue boundaries expire due tickets with one audit event each. These migrations have been applied **only** to disposable local PostgreSQL 16 containers. No external Supabase database or production environment was touched. Staff action HTTP routes and their full transaction integration remain outstanding.

## Request and response examples

Examples use synthetic IDs. Private tokens must never enter logs, analytics or LLM transcripts.

```http
POST /api/browser-session HTTP/1.1
Origin: https://example.test

HTTP/1.1 200 OK
Set-Cookie: __Host-pf_browser=<redacted>; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=2592000
{"data":{"ready":true}}
```

Local development uses the unprefixed `pf_browser` cookie without `Secure`; the `__Host-` form is production only.

```http
GET /api/stations/current/queue HTTP/1.1

HTTP/1.1 200 OK
{"data":{"stationId":"00000000-0000-4000-8000-000000000001","stationName":"Synthetic Parcel Station","operatingDate":"2026-12-09","operatingStatus":"open","pauseReason":null,"currentlyCalled":null,"waitingCount":1,"announcement":null,"updatedAt":"2026-12-09T07:00:00Z","version":1}}
```

```http
GET /api/tickets/me HTTP/1.1
Cookie: pf_browser=<redacted>

HTTP/1.1 200 OK
{"data":{"id":"00000000-0000-4000-8000-000000000002","displayNumber":"A001","status":"waiting","peopleAhead":0,"calledAt":null,"updatedAt":"2026-12-09T07:00:00Z","operatingDate":"2026-12-09"}}
```

`GET /api/tickets/{token}` returns the same `TicketView` on a valid private link, or a generic `NOT_FOUND` envelope. `GET /api/stations/current/hours` returns station name, timezone, weekly hours and current status. `POST /api/tickets` takes `{ "stationId": "<uuid>" }`, a 16–128 character visible-ASCII `Idempotency-Key` header and the cookie from `POST /api/browser-session`. It returns 201 for a new ticket, 200 for an authorized exact replay, and `{ "data": { "ticket": TicketView, "token": "<private-token>" } }`. On 503 the client retries with the same key; a committed ticket is replayed, never duplicated. After recovery via `GET /api/tickets/me`, cancel with `POST /api/tickets/me/cancel` and `{ "expectedVersion": n }`.

## Errors and verification

Current read adapters use `NOT_FOUND` (404), `UNAUTHENTICATED` (401) for missing recovery cookie, or `UPSTREAM_UNAVAILABLE` (503) when the server database is unavailable. Bootstrap uses `FORBIDDEN` (403) for a missing/mismatched Origin. Private responses are `no-store` and `no-referrer`. No raw token or cookie is logged by application code. Next.js development request logging is configured to omit `/api/tickets/*` paths and was checked with a synthetic marker; hosting access logs remain unverified.

Run `pnpm check`, `pnpm format:check`, and `pnpm test:integration:db` (local Docker required). The database script creates a disposable container with no published port; it tests 20 and 50 independent simultaneous issues, 20 same-key concurrent retries, 13:59:59/14:00:00/16:59:59/17:00:00 issuance boundaries, due-ticket expiration, repeated expiration, completed-ticket preservation, expired-ticket transition rejection, historical read and replay, next-day A001, queue summary and recovery, RLS/RPC permissions, rollback consistency, 5/120/10 limits, real HMAC token/digest lookup and interrupted-response token rederivation. A local row-lock race confirms that a completion attempted after closing fails and expiration produces one event. Synthetic clock inputs are available only in owner-only database test helpers; public RPCs use database time. Live Supabase/PostgREST, full staff-action transactions, Realtime publication and production HTTP integration have **not** been verified.

## Member dependencies

- **M2 Personal Agent:** the live consultation route reads Manager-configured daily hours and the authoritative queue, charges the per-browser Agent request bucket first, and offers deterministic planning when the provider is unavailable. It compares estimated time-to-call against remaining time, warns when service before close is unlikely, and never promises a future reservation. Confirmed issuance uses the separately approved Agent write path; never pass the private token to the model. M3 still needs to connect the structured consultation API to the student UI.
- **M3 Student UI:** call `POST /api/browser-session` using same-origin fetch before issue; `POST /api/tickets` is live on this branch (show an explicit confirm step first); use `POST /api/tickets/me/cancel` after cookie recovery. Display fixed hours and expired historical state; an expired ticket is not active recovery. Queue/status/recovery adapters exist but need Supabase integration verification.
- **M4 Staff UI:** no staff Auth/actions API yet; continue fixture-backed work. Show closing expiration separately from skip/cancel. Queue public projection can inform display but does not authorize staff operations.
- **M5 Operations Agent:** coordinate runtime with M2; calculate remaining operating time/capacity and potential unserved count, distinguish expiry in metrics, recommend pause when appropriate, and draft closing announcements for staff approval. Do not autonomously expire, pause or change hours. The Personal Agent consultation route charges `charge_agent_request`; M5's own model-analysis request path needs separate rate enforcement when implemented.
- **M6 QA/DevOps:** rerun the disposable PostgreSQL suite and add real HTTP/PostgREST, cookie, authorization, staff-action concurrency, Realtime and Agent-facing expiry tests once an approved development environment exists. Keep evidence labelled local SQL versus live integration.

## Local Supabase HTTP flow (2026-12-10)

`pnpm test:http <base-url>` runs the student flow over real HTTP: browser session, cross-origin rejection, issue (201), exact replay (200, same token), same key from another browser, one-active-ticket conflict, private-link read, tampered token, cookie recovery, queue privacy, stale-version and successful cookie cancel, cancel replay, token cancel and reissue. Add `--expect-closed` outside 14:00–17:00 to check `STATION_CLOSED`.

Verified on 10 Dec against `supabase start` (local stack, migrations 001–005 applied cleanly to Supabase Postgres 17) with `next build && next start` (production mode, `__Host-` cookie): all checks passed, the sixth issue attempt in a minute returned 429 with `Retry-After`, and the app log contained no token or cookie. Running the flow in the evening needed a **local-only** clock shift: `private.lock_station_clock` and the `enforce_ticket_update` trigger were redefined in the disposable database to subtract a fixed offset. Never apply that to a shared or hosted project. This run found and fixed a missing `p_station_id` argument in the issue RPC call, now covered by `tests/unit/student-service.test.ts`.

Not yet verified: a hosted Supabase project and Vercel access-log redaction.

Verified on 10 Dec against a fresh local `supabase start` stack (migrations 001–008 on Supabase Postgres 17, same local-only clock shift) with `next start`: `pnpm test:http:staff` signs in synthetic staff users through Supabase Auth and passes all checks for staff auth (401/403), call/recall/complete, no-show timer, stale version, pause/resume, issue/announcement approvals, and Realtime hints (anon subscription to `station_realtime`, 51–503 ms after each write, payload limited to station id/version/time). On a fresh stack Realtime can miss changes in the first seconds after the first subscription; pages refetch on `SUBSCRIBED`, so no state is lost.
