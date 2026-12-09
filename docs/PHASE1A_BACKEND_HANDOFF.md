# Phase 1A backend implementation handoff

**Branch:** `feature/m2-queue-api` (historical name; owned by M1). **Issue:** #3. This branch includes PR #8 and #9 contents; PR #10 was merged into the #9 branch. PR #8 and #9 are not on `main`, so `main` is not yet the contract baseline. Business Rules v1.1 supersedes the previous cross-day queue-draining design. M1/M2 review of [ticket-token security](TICKET_TOKEN_SECURITY.md) remains a hard gate for wiring live issuance.

## Implemented versus available

| Endpoint or component                                      | Status                                                   | Notes                                                                                                                                                                                                                                  |
| ---------------------------------------------------------- | -------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /api/browser-session`                                | Implemented and locally HTTP-tested                      | Same-origin `Origin` required; creates/preserves 30-day HttpOnly, SameSite=Strict cookie; Secure in production. New contract addition for M1/M2 review.                                                                                |
| `GET /api/stations/current/queue`                          | Implemented adapter and PostgreSQL projection            | Database-backed HTTP success not tested against Supabase/PostgREST. Aggregate only.                                                                                                                                                    |
| `GET /api/stations/current/hours`                          | Implemented adapter and PostgreSQL projection            | Same integration limitation.                                                                                                                                                                                                           |
| `GET /api/tickets/me`                                      | Implemented adapter and PostgreSQL projection            | Cookie digest binds active-ticket recovery; same integration limitation.                                                                                                                                                               |
| `GET /api/tickets/{token}`                                 | Implemented adapter and PostgreSQL projection            | Digest lookup and HMAC verification; same integration limitation. Hosting access-log redaction still requires verification.                                                                                                            |
| `POST /api/tickets`                                        | **Blocked: returns 503, no write**                       | Local PostgreSQL `issue_ticket_atomic`, token primitives and isolated same-origin/cookie/header/body request validation exist, but M1/M2 review and live service integration are outstanding. The validator is not wired to the route. |
| `charge_agent_request`                                     | Implemented PostgreSQL function; not wired to Agent HTTP | M2 integrates via M1's approved server boundary.                                                                                                                                                                                       |
| Staff, cancellation, announcement and approval HTTP routes | Not implemented in Phase 1A                              | Follow-on M1 work.                                                                                                                                                                                                                     |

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

`GET /api/tickets/{token}` returns the same `TicketView` on a valid private link, or a generic `NOT_FOUND` envelope. `GET /api/stations/current/hours` returns station name, timezone, weekly hours and current status. Current `POST /api/tickets` always returns:

```json
{
  "error": {
    "code": "UPSTREAM_UNAVAILABLE",
    "message": "Ticket issuance is awaiting security review",
    "requestId": "<generated-uuid>"
  }
}
```

The intended post-review issue request remains `{ "stationId": "<uuid>" }` plus a 16–128 character `Idempotency-Key` header and the pre-established cookie. On successful integration it must return 201 for a new ticket, 200 for an authorized exact replay, and `{ "data": { "ticket": TicketView, "token": "<private-token>" } }`. The endpoint does **not** do so yet.

## Errors and verification

Current read adapters use `NOT_FOUND` (404), `UNAUTHENTICATED` (401) for missing recovery cookie, or `UPSTREAM_UNAVAILABLE` (503) when the server database is unavailable. Bootstrap uses `FORBIDDEN` (403) for a missing/mismatched Origin. Private responses are `no-store` and `no-referrer`. No raw token or cookie is logged by application code. Next.js development request logging is configured to omit `/api/tickets/*` paths and was checked with a synthetic marker; hosting access logs remain unverified.

Run `pnpm check`, `pnpm format:check`, and `pnpm test:integration:db` (local Docker required). The database script creates a disposable container with no published port; it tests 20 and 50 independent simultaneous issues, 20 same-key concurrent retries, 13:59:59/14:00:00/16:59:59/17:00:00 issuance boundaries, due-ticket expiration, repeated expiration, completed-ticket preservation, expired-ticket transition rejection, historical read and replay, next-day A001, queue summary and recovery, RLS/RPC permissions, rollback consistency, 5/120/10 limits, real HMAC token/digest lookup and interrupted-response token rederivation. A local row-lock race confirms that a completion attempted after closing fails and expiration produces one event. Synthetic clock inputs are available only in owner-only database test helpers; public RPCs use database time. Live Supabase/PostgREST, full staff-action transactions, Realtime publication and production HTTP integration have **not** been verified.

## Member dependencies

- **M2 Personal Agent:** use read-only mocks now; review token/replay design with M1. Read authoritative 14:00–17:00 hours, compare estimated time-to-call against remaining time, warn when service before close is unlikely, and never promise a future reservation. Live issue tool waits for approval enforcement, a wired issuance endpoint and server-side Agent rate charging. Never pass the private token to the model.
- **M3 Student UI:** call `POST /api/browser-session` using same-origin fetch before issue; use typed mocks for the blocked issue endpoint. Display fixed hours and expired historical state; an expired ticket is not active recovery. Queue/status/recovery adapters exist but need Supabase integration verification.
- **M4 Staff UI:** no staff Auth/actions API yet; continue fixture-backed work. Show closing expiration separately from skip/cancel. Queue public projection can inform display but does not authorize staff operations.
- **M5 Operations Agent:** coordinate runtime with M2; calculate remaining operating time/capacity and potential unserved count, distinguish expiry in metrics, recommend pause when appropriate, and draft closing announcements for staff approval. Do not autonomously expire, pause or change hours. `charge_agent_request` exists in SQL only. Metrics and announcement services are pending M1.
- **M6 QA/DevOps:** rerun the disposable PostgreSQL suite and add real HTTP/PostgREST, cookie, authorization, staff-action concurrency, Realtime and Agent-facing expiry tests once an approved development environment exists. Keep evidence labelled local SQL versus live integration.
