# HTTP and Agent tool contract v0.1

This is the agreed development target, not a claim that endpoints exist. The only implemented route today is `GET /api/health`. Zod schemas and inferred types live in `src/lib/contracts`; evolve docs and code in the same PR. All timestamps are ISO 8601 UTC; `operatingDate` is a station-local `YYYY-MM-DD` value. All writes use `Content-Type: application/json`, server validation, and `Idempotency-Key` (16–128 characters). Never send a service-role key to a browser.

## HTTP conventions

Success uses `{ "data": ... }`; list responses may add `{ "meta": { "cursor": "..." } }`. Error uses `{ "error": { "code": "CONFLICT", "message": "...", "requestId": "...", "details": {} } }`. Known codes: `VALIDATION_ERROR` (400), `UNAUTHENTICATED` (401), `FORBIDDEN` (403), `NOT_FOUND` (404), `CONFLICT` (409), `RATE_LIMITED` (429), `STATION_CLOSED` (409), `ISSUANCE_PAUSED` (409), `UPSTREAM_UNAVAILABLE` (503), `INTERNAL_ERROR` (500). No stack traces or private identifiers in responses. A stale expected version is `CONFLICT`; clients refetch before retrying.

| Method and path                     | Auth                                 | Request                                      | Response `data`                    | Notes                                              |
| ----------------------------------- | ------------------------------------ | -------------------------------------------- | ---------------------------------- | -------------------------------------------------- |
| `GET /api/stations/current/queue`   | Public                               | None                                         | `QueueSummary`                     | Aggregate only, versioned, no ticket list/token    |
| `GET /api/stations/current/hours`   | Public                               | None                                         | `StationSettings` public subset    | Exclude internal staff policy                      |
| `POST /api/tickets`                 | Browser credential or approved Agent | `IssueTicketRequest`; idempotency header     | `{ ticket: TicketView, token }`    | `201` first issue, `200` replay; atomic            |
| `GET /api/tickets/me`               | Secure recovery cookie               | None                                         | `TicketView` or 404                | Same-browser active recovery                       |
| `GET /api/tickets/{token}`          | Bearer token in path                 | None                                         | `TicketView`                       | Use `Cache-Control: no-store`; avoid token logging |
| `POST /api/tickets/{token}/cancel`  | Ticket token                         | `{ expectedVersion }`                        | `TicketView`                       | Waiting only                                       |
| `GET /api/staff/queue`              | Active staff                         | None                                         | Queue list/current/completed count | Station-scoped                                     |
| `POST /api/staff/queue/actions`     | Active staff                         | `StaffAction`                                | Updated ticket + queue version     | call_next/recall/skip/complete                     |
| `POST /api/staff/issuance`          | Active staff                         | `{ paused, reason, expectedVersion }`        | Public status/version              | Pause reason required when paused                  |
| `GET /api/staff/settings`           | Manager                              | None                                         | `StationSettings`                  | Full settings                                      |
| `PATCH /api/staff/settings`         | Manager                              | validated partial settings + expectedVersion | `StationSettings`                  | Audit update                                       |
| `GET /api/staff/operations/metrics` | Active staff                         | time window                                  | aggregate metrics                  | No personal data                                   |
| `POST /api/staff/announcements`     | Active staff + consumed approval     | `{ text, approvalId, expectedVersion }`      | Announcement                       | Publish exact approved text                        |

Auth login uses Supabase Auth; app route handlers verify the session and `staff_members` role. Credential and token transport details remain B7. Ticket bearer tokens in URL may leak via referrers; frontend must set an appropriate referrer policy and avoid third-party assets on ticket pages. All route implementations must consider rate limits and `no-store` where appropriate.

## Realtime contract

Public channel emits `{ stationId, version, updatedAt }` only. Authorized personal updates may carry ticket ID/status but no token. On event, reconnect, tab visibility return, or version gap, refetch HTTP. Event receipt is a hint, not authoritative state.

## Agent runtime contract

Provider abstraction: `generate({ messages, tools, model, timeoutMs }) -> { text, toolCalls, usage, providerRequestId }`. Adapter normalizes provider-specific tool-call formats. Runtime validates each call against `src/lib/contracts/agents.ts`, caps steps/time, and routes to server services. Never execute provider text as a command or SQL.

| Tool                     | Caller     | Input                          | Output                                              | Write gate                                                 |
| ------------------------ | ---------- | ------------------------------ | --------------------------------------------------- | ---------------------------------------------------------- |
| `get_queue_status`       | Both       | `{ stationId }`                | `QueueSummary`                                      | None                                                       |
| `get_station_hours`      | Personal   | `{ stationId }`                | public hours/status                                 | None                                                       |
| `estimate_wait`          | Personal   | `{ stationId, peopleAhead }`   | `WaitEstimate` with basis/sample/caveat             | None                                                       |
| `issue_ticket`           | Personal   | `IssueTicketToolInput`         | `IssueTicketResponse`                               | Student approves exact station/action; single-use approval |
| `get_operations_metrics` | Operations | `{ stationId, windowMinutes }` | waiting, service pace, skip rate, asOf, sample size | Staff auth                                                 |
| `publish_announcement`   | Operations | `PublishAnnouncementToolInput` | announcement ID/text/time                           | Staff approves exact text; single-use approval             |

The server creates approval records from an authenticated human confirmation, hashes the canonical action payload, checks expiry/scope/actor, and consumes the record atomically with the write. The LLM may propose, but cannot create or broaden approval. If the queue changes before issuance, refetch and re-confirm when the approved action no longer matches. Operations Agent may recommend a pause, but has no pause or call tool.

## Mock contract

`src/lib/mocks/fixtures.ts` supplies synthetic `QueueSummary` and `TicketView` values. `src/lib/mocks/client.ts` implements an in-process typed read API with the same return shapes. Frontends should depend on its `QueueReadApi` interface until routes are ready. Agents may use it for deterministic scripted evaluations. Write mock behavior and network mock routes are not implemented. Mock data must never be selected in production.
