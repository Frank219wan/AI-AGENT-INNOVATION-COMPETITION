# Competition MVP business rules v1.3

This document is the authoritative **development policy** for the ParcelFlow AI competition prototype. The team leader approved B1–B10 on 9 December 2026 and revised operating hours and end-of-day handling to v1.1 on the same date. v1.2 (11 December 2026, approved by the team leader) makes the daily operating window Manager-configurable; the default stays 14:00–17:00. v1.3 (12 December 2026, requested by the team leader) makes the no-show wait before a skip Manager-configurable from 60 to 600 seconds; the default stays 180 seconds. It does not represent permission from a real parcel station to operate these rules. Code and other docs must follow this policy; changes require an explicit policy review in a PR. `src/lib/business-rules.ts` holds the shared typed constants and demonstration defaults.

## B1 Remote issuance

Remote ticket issuance is allowed. No GPS, phone number, student ID, or mandatory student login is used. A browser credential may hold at most one active `waiting` or `called` ticket. Closed or paused stations reject new issuance. Retried requests are idempotent.

## B2 Operating day, numbering, and FIFO

One station and one service counter share one FIFO queue. The station timezone is `Asia/Kuala_Lumpur`; the operating date rolls over at local midnight, while database timestamps use UTC. Operating hours are **one daily window, opening time inclusive to closing time exclusive, identical on all seven days**. The default is 14:00–17:00. A Manager may change the window (`HH:MM`, opening before closing, both within one local day) through `PUT /api/staff/settings/hours`; the change is refused with `409 CONFLICT` reason `ACTIVE_TICKETS` while any `waiting` or `called` ticket exists, so an issued ticket's closing time never moves. Each change bumps the station version and records a `set_hours` audit event. Remote issuance is allowed only during the window. At the closing time, unfinished `waiting` and `called` tickets expire. There is no overnight queue or cross-day carryover. Previous-day tickets never block valid new-day issuance. At most one ticket may be `called` for the station across all operating dates.

Numbers start at `A001` each operating date. The numeric portion uses at least three digits and grows beyond 999 without wrapping. Historical tickets remain stored. `daily_counters` and ticket insert must be atomic; uniqueness is enforced by the database. Current-day ordering never uses a client-calculated maximum.

## B3 Ticket lifecycle

| From      | Action    | To          | Rule                                                                     |
| --------- | --------- | ----------- | ------------------------------------------------------------------------ |
| `waiting` | call next | `called`    | Authorized staff; earliest active waiting ticket; no other called ticket |
| `waiting` | cancel    | `cancelled` | Ticket holder; before call                                               |
| `called`  | recall    | `called`    | Authorized staff; retains initial `called_at` and the no-show timer      |
| `called`  | complete  | `completed` | Authorized staff; normal parcel verification completed                   |
| `called`  | skip      | `skipped`   | Authorized staff; at least the no-show wait (default 180 s) since call   |
| `waiting` | expire    | `expired`   | Deterministic backend at local closing time; audited                     |
| `called`  | expire    | `expired`   | Deterministic backend at local closing time; audited                     |

The no-show wait is a station setting, a whole number of seconds from 60 to 600 (default 180). A Manager changes it through `PUT /api/staff/settings/no-show-timeout`; the same value is a no-op, and a change is refused with `409 CONFLICT` reason `SERVING_TICKET` while a ticket is `called`, so the timer of the ticket at the counter never moves. The new value applies from the next call. Each change bumps the station version and records a `set_no_show_timeout` audit event. Staff skip is still manual; there is no automatic skip.

No other transition is allowed. `completed`, `cancelled`, and `skipped` tickets never expire. An `expired` ticket cannot be recalled, called, completed, cancelled, or restored; its browser credential may obtain a new ticket during the next operating period. Expiration is idempotent, server-enforced at read and mutation boundaries even if scheduled cleanup has not run, and writes one audit event per ticket. A customer already being served at closing is included in expiration; any exception requires a separate policy decision. No automatic skip, called-ticket cancellation, terminal-state restoration, or second call while another ticket is called. A skipped or expired customer obtains a new ticket through normal issuance.

## B4 Verification and privacy

Staff manually verify the parcel before marking completion. The system does not collect names, phone numbers, student IDs, tracking numbers, or real personal schedules. Competition data is synthetic. A queue ticket does not prove parcel readiness.

## B5 Paper tickets

Paper tickets are not synchronized. Staff can help a customer use the normal digital issuance flow from an isolated browser session. Staff assistance does not bypass one-active-ticket, rate, or idempotency rules.

## B6 Capacity and rate limits

Required test: 20 simultaneous issues with independent browser credentials; extended test: 50. Synthetic planning volume is 500 tickets/day and peak waiting count 100. Server-side distributed rate limits are 5 issuance requests/minute/browser, 120/minute/station, and 10 Agent requests/minute/browser. Process-local counters are insufficient. Legitimate recovery and idempotent replay cannot create another ticket; rate enforcement must not corrupt replay semantics. Atomicity and uniqueness remain database guarantees.

## B7 Anonymous identity and recovery

The server generates high-entropy browser credentials and private ticket tokens. Browser credential cookies are `HttpOnly`, `SameSite`, and `Secure` in production, with a 30-day TTL. Store only credential and token digests, never plaintext. Do not rotate a browser credential while it has an active ticket. The same browser can recover an active ticket, but recovery never returns an expired ticket as active. A private token link can still read the historical expired result after cookie loss; losing both credentials means no automatic recovery. Authorized idempotent replay returns the original ticket's current state, including `expired`, without issuing a new one. Browser identity cannot prevent all multi-device abuse.

Before implementing live issue/replay, M1 and M2 must review a server-side design that returns a usable access token for an idempotent replay while retaining digest-only storage. HMAC derivation from a random ticket ID is one candidate, not an approved implementation. Protect state-changing cookie requests against CSRF; use `no-store`, `no-referrer`, and safe logging for private ticket flows. The browser does not supply its credential in request JSON. The server delivers any private ticket token to the authorized browser outside the LLM transcript; the model sees only the actual non-secret ticket state.

## B8 Position, alerts, and realtime

`peopleAhead` counts only earlier active `waiting` tickets; the currently called ticket is excluded. After effective closing expiration, the public summary has no waiting/called tickets. Expiration events update the station version. An in-page approach alert appears when `peopleAhead <= 3`. Zero means next in queue, not already called. Realtime events are hints that trigger authoritative HTTP refetch. The staging update-latency target is 3 seconds. While disconnected, the visible ticket page polls every 10 seconds. Reliable background push is outside MVP.

## B9 Roles and human approval

Roles are anonymous Student, authenticated Staff, and Manager. Staff and Manager perform normal queue operations; only Manager changes the station display name, the daily operating window (B2), the no-show wait (B3) and staff access. Active authorized Staff or Manager may approve public announcements. Personal Agent reads/plans autonomously but issues only after explicit user confirmation. Operations Agent reads metrics, detects congestion, and drafts recommendations; publication requires explicit staff approval. AI cannot directly call, skip, complete, reorder, pause, or resume tickets.

An approval lasts at most 120 seconds. The server creates it for the authenticated human actor or bound anonymous browser session, exact action and parameters; it is single-use and consumed atomically with the write. Tool-call arguments from the LLM cannot contain or create an approval. The executor supplies the server-validated approval context. A changed action or expired approval requires fresh confirmation.

## B10 LLM and operations intelligence

Keep the provider/model configurable. `OpenAI gpt-4.1-mini` is an initial candidate, conditional on live availability and a tool-calling smoke test; it is not a hardcoded default or confirmed dependency. Each Agent request has at most six tool calls and a 30-second total timeout. Ordinary queue routes remain usable during provider outages.

For time-to-call, use up to the latest 20 valid completed service durations from the operating day. Use their median when at least five observations exist; otherwise use a clearly labelled assumed 2-minute service duration. Include estimated remaining service time for any called ticket. Exclude travel time and the customer's own service time. Return uncertainty, sample size, data provenance, and `asOf` time; never promise an exact wait.

The Personal Agent reads the authoritative configured hours, never recommends immediate issuance outside them, compares time-to-call with remaining operating time, warns when service before closing is unlikely, and may suggest a later valid day without promising a reservation. The Operations Agent calculates remaining operating time and service capacity, identifies end-of-day congestion and potentially unserved customers, distinguishes `expired` from other terminal outcomes, and may draft closing announcements for staff approval. It cannot autonomously expire tickets, pause issuance, or change hours.

Congestion is `low` at 0–4 waiting, `normal` at 5–14, `high` at 15–29, and `critical` at 30 or more. Also trigger analysis when estimated new-customer waiting time is at least 30 minutes. Repeated AI congestion analysis has a 10-minute cooldown. MVP monitoring runs while the dashboard is active; it is not guaranteed background monitoring. No RAG, vector database, long-term memory, or custom model training is included.

## Configurable settings versus fixed policy

| Category                                   | Values                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Manager-configurable station settings      | Station display name, daily window (B2), no-show wait 60–600 s (B3); staff access is managed separately                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Environment selection, not station setting | LLM provider and model, after availability/smoke test                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Fixed competition invariants               | Station timezone; one station/counter; one identical daily window (Manager sets the times, default 14:00–17:00); remote issuance only while open; local-midnight rollover without carryover; expiration at closing time; prefix `A` and minimum three digits; lifecycle and a no-show timer before any skip (Manager sets 60–600 s, default 180 s); privacy limits; one active ticket/one called ticket; rate limits; cookie/approval TTL; alert/polling/latency targets; Agent limits; wait-estimate and congestion rules |

Runtime configuration must not expose fixed invariants as editable Manager settings. A change to fixed policy requires an explicit update to this document, shared types, tests, and review by M1/M2.
