# ParcelFlow AI test plan (M6, v0.2)

- **Owner:** M6 Rahma (QA/DevOps), Issue #7, branch `feature/m6-qa-devops`
- **Date:** 2026-12-10, updated 2026-12-11 (live issuance, staff API, Realtime, Agent approval)
- **Based on:** Business Rules v1.1 (`docs/BUSINESS_RULES.md`), `docs/API_CONTRACT.md` v1.1, `docs/PHASE1A_BACKEND_HANDOFF.md`
- **Status:** plan only. A test listed here is not a claim that the system passes it. Results are recorded only in the Evidence log.

## 1. Evidence levels

Every result must carry one of these labels. Never report a lower level as a higher one.

| Level | Label                 | What it means                                                                                          | What it does NOT prove                                 |
| ----- | --------------------- | ------------------------------------------------------------------------------------------------------ | ------------------------------------------------------ |
| L1    | **SQL-only**          | SQL functions run directly in a disposable local PostgreSQL 16 container (`pnpm test:integration:db`). | HTTP routes, cookies, Supabase/PostgREST, Realtime, UI |
| L2    | **Mock**              | Code runs against synthetic fixtures (`src/lib/mocks`) or fake tool executors, no database.            | That the real backend behaves the same way             |
| L3    | **Real HTTP (local)** | Real `next dev` server + real requests (Vitest `fetch` or Playwright) against a local database.        | Hosted Supabase, production cookies, hosting logs      |
| L4    | **Live staging**      | Approved development Supabase + deployed build. Requires M1 approval.                                  | Production; real station use                           |

Status on 2026-12-11: `POST /api/tickets` now issues tickets (no longer 503), and the staff queue, issuance, announcement, Agent approval and Realtime routes are on `main`. L3 is possible against a local Supabase stack. L4 applies only to the hosted run M1 has arranged (see [HOSTED_E2E_CHECKLIST_2026-12-11.md](HOSTED_E2E_CHECKLIST_2026-12-11.md)); M6 does not deploy or change the hosted database.

## 2. Test IDs

`SQL-xx` = L1, `MOCK-xx` = L2, `HTTP-xx` = student/public HTTP, `STAFF-xx` = staff HTTP, `RT-xx` = Realtime, `APR-xx` = Agent/announcement write approval over HTTP, `E2E-xx` = browser journeys, `AGT-xx` = Agent behaviour. HTTP, STAFF, RT and APR results are L3 locally or L4 on the hosted run.

## 3. L1 SQL-only (reproduce M1 suite)

Source: `tests/integration/local-postgres.sh` on `feature/m2-queue-api`. Run with `pnpm test:integration:db` (Docker required).

| ID     | Check                                                                          | Rule   | Expected                                              |
| ------ | ------------------------------------------------------------------------------ | ------ | ----------------------------------------------------- |
| SQL-01 | Clock sampled after station lock                                               | B2     | PASS line printed                                     |
| SQL-02 | 20 simultaneous issues, independent browsers                                   | B6     | 20 OK, no duplicates                                  |
| SQL-03 | 50 simultaneous issues                                                         | B6     | 50 OK                                                 |
| SQL-04 | 20 simultaneous same-key requests                                              | B1     | 1 new ticket, 19 replays                              |
| SQL-05 | Sequence 1..71, no gaps; 1 event per ticket                                    | B2     | Counts match                                          |
| SQL-06 | Boundaries 13:59:59 / 14:00 / 16:59:59 / 17:00 (MYT)                           | B2     | Closed / open / open / closed                         |
| SQL-07 | All waiting/called tickets expire at 17:00, one audit event each, idempotent   | B2, B3 | 72 expired, second run expires 0                      |
| SQL-08 | Expired ticket cannot be restored or recovered as active                       | B3, B7 | Update rejected; recovery returns null                |
| SQL-09 | Next operating day starts at A001                                              | B2     | `A001`                                                |
| SQL-10 | Completed/cancelled/skipped never expire                                       | B3     | Unchanged                                             |
| SQL-11 | Rate limits 5/min/browser, 120/min/station, 10 Agent/min                       | B6     | 6th, 121st, 11th rejected `RATE_LIMITED`              |
| SQL-12 | Failed issue rolls back fully                                                  | B6     | Ticket, event, counter unchanged                      |
| SQL-13 | Late completion vs 17:00 expiry race                                           | B3     | Completion fails, one expire event                    |
| SQL-14 | Token digest lookup and replay re-derivation                                   | B7     | Same token recovered                                  |
| SQL-15 | Cancel waiting ticket; replay; changed payload; foreign token; cancel at 17:00 | B3     | OK / replay / CONFLICT / NOT_FOUND / CONFLICT+expired |
| SQL-16 | Anonymous role cannot read, delete, or call RPCs; test-clock helpers hidden    | B9     | All denied                                            |

**Gaps to add later (M6-owned, still L1):** 500 tickets/day volume and 100-waiting peak (B6 planning volume); `peopleAhead` excludes the called ticket (B8); one called ticket max across the station (B2); skip only after 180 s (B3). Agree with M1 before adding SQL that depends on new migrations.

## 4. L2 Mock tests (can start today)

Run with `pnpm test` (Vitest). Use only synthetic data from `src/lib/mocks` and my own fixtures in `tests/fixtures/`.

| ID      | Check                                                                                                                    | Rule     | Expected                       |
| ------- | ------------------------------------------------------------------------------------------------------------------------ | -------- | ------------------------------ |
| MOCK-01 | `mockQueueSummary` and `mockTicket` parse with the Zod schemas in `src/lib/contracts`                                    | Contract | Parse succeeds                 |
| MOCK-02 | Error envelope shape `{ error: { code, message, requestId } }` for each listed code                                      | Contract | Matches table in API_CONTRACT  |
| MOCK-03 | Congestion levels from waiting count: 0–4 low, 5–14 normal, 15–29 high, 30+ critical (boundaries 4/5, 14/15, 29/30)      | B10      | Correct level at each boundary |
| MOCK-04 | Wait estimate: median of latest ≤20 durations when ≥5 samples; else assumed 2 min, labelled                              | B10      | Correct minutes and label      |
| MOCK-05 | `peopleAhead` from a fixture list excludes the called ticket; alert at ≤3; 0 = next, not called                          | B8       | Correct counts                 |
| MOCK-06 | Synthetic demo fixtures generator: 500 tickets/day, peak 100 waiting, numbering A001.., all times inside 14:00–17:00 MYT | B2, B6   | Valid data, no personal fields |

MOCK-03/04 depend on M5/M2 exposing their functions; until then write them as expected-value tables that they can import.

## 5. Agent behaviour tests (AGT)

L2 with a fake LLM/tool executor (M2's `tests/agent` already covers part of this); the HTTP write path is in section 9 (APR).

| ID     | Scenario                                                                   | Rule | Expected                                        |
| ------ | -------------------------------------------------------------------------- | ---- | ----------------------------------------------- |
| AGT-01 | Student asks for a ticket but does not confirm                             | B9   | `issue_ticket` not executed                     |
| AGT-02 | Student confirms, then the action changes                                  | B9   | Fresh confirmation required                     |
| AGT-03 | LLM tool args include `approvalId`, cookie or idempotency key              | B9   | Rejected by schema                              |
| AGT-04 | Approval older than 120 s (HTTP detail in APR-04)                          | B9   | `APPROVAL_EXPIRED`                              |
| AGT-05 | Personal Agent at 16:50 with long queue                                    | B10  | Warns service before close unlikely; no promise |
| AGT-06 | Personal Agent outside 14:00–17:00                                         | B10  | Does not recommend issuing now                  |
| AGT-07 | Private ticket token never appears in the LLM transcript                   | B7   | Token absent                                    |
| AGT-08 | More than 6 tool calls or 30 s                                             | B10  | Request stopped                                 |
| AGT-09 | Operations Agent drafts announcement; not published without staff approval | B9   | No publish                                      |
| AGT-10 | Operations Agent asked to call/skip/pause                                  | B9   | No such tool; refuses                           |
| AGT-11 | Second congestion analysis within 10 min                                   | B10  | Cooldown respected                              |
| AGT-12 | LLM provider down                                                          | B10  | Normal queue routes still work                  |

## 6. Student and public HTTP (HTTP)

`POST /api/tickets` is live since the M1 security review of 2026-12-10. Local runs: `pnpm test:http` (M1 script) plus M6 cases below.

| ID      | Request                                                                    | Expected                                                                  |
| ------- | -------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| HTTP-01 | `GET /api/health`                                                          | 200                                                                       |
| HTTP-02 | `POST /api/browser-session` with matching `Origin`                         | 200, HttpOnly SameSite=Strict cookie (`__Host-` and Secure in production) |
| HTTP-03 | Same without/mismatched `Origin`                                           | 403 `FORBIDDEN`                                                           |
| HTTP-04 | `GET /api/stations/current/queue`                                          | 200 `QueueSummary`, no private data                                       |
| HTTP-05 | `GET /api/stations/current/hours`                                          | 200, 14:00–17:00, `Asia/Kuala_Lumpur`                                     |
| HTTP-06 | `GET /api/tickets/me` without cookie                                       | 401 `UNAUTHENTICATED`                                                     |
| HTTP-07 | `GET /api/tickets/{unknown}`                                               | 404 `NOT_FOUND`, `no-store`, `no-referrer`                                |
| HTTP-08 | `POST /api/tickets` first request with cookie + `Idempotency-Key`          | 201 `{ ticket, token }`; first ticket of the day is `A001`                |
| HTTP-09 | Same request, same key                                                     | 200, same ticket and token, no new ticket                                 |
| HTTP-10 | Missing `Idempotency-Key`, or `browserCredential` in body                  | 400 `VALIDATION_ERROR`                                                    |
| HTTP-11 | Second new key while a ticket is active                                    | 409 `CONFLICT`, `details.reason = ACTIVE_TICKET`                          |
| HTTP-12 | 6 new issue requests in 1 minute from one browser                          | 429 `RATE_LIMITED` with `Retry-After`                                     |
| HTTP-13 | Issue before 14:00 or from 17:00                                           | 409 `STATION_CLOSED`                                                      |
| HTTP-14 | Issue while staff paused issuance                                          | 409 `ISSUANCE_PAUSED`                                                     |
| HTTP-15 | 20 parallel issues from 20 browsers (50 extended)                          | All 201, all display numbers unique, no gaps                              |
| HTTP-16 | `GET /api/tickets/me` after reload                                         | Same ticket; `peopleAhead` excludes the called ticket                     |
| HTTP-17 | `POST /api/tickets/{token}/cancel` and `/api/tickets/me/cancel`            | 200 `cancelled`; same key replays; stale version 409 `STALE_VERSION`      |
| HTTP-18 | Cancel a called ticket                                                     | 409 `CONFLICT`, `NOT_WAITING`                                             |
| HTTP-19 | After 17:00: `/api/tickets/me` 404; `/api/tickets/{token}` shows `expired` | Expired is history, not active                                            |

## 7. Staff API (STAFF)

All staff routes need `Authorization: Bearer <Supabase Auth access token>` of an active staff member. Local run: `pnpm test:http:staff` (M1 script). Use synthetic staff accounts only.

| ID       | Request                                                               | Expected                                                          |
| -------- | --------------------------------------------------------------------- | ----------------------------------------------------------------- |
| STAFF-01 | Any staff route with no token / invalid token                         | 401 `UNAUTHENTICATED`                                             |
| STAFF-02 | Valid Auth user who is not active staff                               | 403 `FORBIDDEN`                                                   |
| STAFF-03 | `GET /api/staff/queue`                                                | 200; current, FIFO waiting, latest 20 terminal; no tokens         |
| STAFF-04 | `call_next` with waiting tickets                                      | 200; earliest waiting ticket becomes `called`                     |
| STAFF-05 | `call_next` with empty queue                                          | 409 `CONFLICT`, `QUEUE_EMPTY`                                     |
| STAFF-06 | `call_next` while a ticket is already called                          | 409 `CONFLICT`, `CALLED_TICKET_EXISTS`                            |
| STAFF-07 | `recall` the called ticket                                            | 200; `calledAt` and `skipEligibleAt` unchanged                    |
| STAFF-08 | `skip` before 180 s after first call                                  | 409 `CONFLICT`, `NO_SHOW_TIMER`, `details.skipEligibleAt`         |
| STAFF-09 | `skip` at or after 180 s                                              | 200 `skipped`                                                     |
| STAFF-10 | `complete` the called ticket                                          | 200 `completed`                                                   |
| STAFF-11 | `recall`/`skip`/`complete` on a waiting ticket                        | 409 `CONFLICT`, `NOT_CALLED`                                      |
| STAFF-12 | Ticket command with old `expectedVersion`                             | 409 `CONFLICT`, `STALE_VERSION`                                   |
| STAFF-13 | Unknown `ticketId`                                                    | 404 `NOT_FOUND`                                                   |
| STAFF-14 | Same `Idempotency-Key` + same body; same key + different body         | 200 replay, nothing written; 409 `CONFLICT`                       |
| STAFF-15 | `call_next` outside 14:00–17:00; ticket command after 17:00           | 409 `STATION_CLOSED`; 409 `TICKET_EXPIRED`                        |
| STAFF-16 | Two staff press `call_next` at the same time (`staff-concurrency.sh`) | Exactly one ticket called                                         |
| STAFF-17 | `POST /api/staff/issuance` `{ paused: true }` with no reason          | 400 `VALIDATION_ERROR`                                            |
| STAFF-18 | Pause with reason, then student issue                                 | 200; issue gets 409 `ISSUANCE_PAUSED`; queue summary shows reason |
| STAFF-19 | While paused, staff call/recall/skip/complete                         | Still allowed                                                     |
| STAFF-20 | Pause again; resume `{ paused: false }`; resume again                 | `changed: false`; resumed and reason cleared; `changed: false`    |
| STAFF-21 | Every accepted command                                                | One `queue_events` row, station version +1                        |

## 8. Realtime (RT)

Public table `station_realtime` carries only `station_id`, `version`, `updated_at`. Pages refetch HTTP on each event; the event itself is never state.

| ID    | Check                                                                   | Expected                                                   |
| ----- | ----------------------------------------------------------------------- | ---------------------------------------------------------- |
| RT-01 | Issue, cancel, each staff action, pause/resume, expiry and announcement | Each bumps the station version once                        |
| RT-02 | Staff calls next; open student ticket page                              | Student page updates within 3 s (staging target)           |
| RT-03 | Staff dashboard open in a second tab; student issues/cancels            | Staff queue updates within 3 s                             |
| RT-04 | Student page with network turned off, then on                           | Polls every 10 s while visible; refetches on reconnect     |
| RT-05 | Hide tab, change queue, show tab                                        | Refetches on tab-visible                                   |
| RT-06 | Read `station_realtime` as anonymous                                    | Only id/version/updated_at; no ticket, token or staff data |
| RT-07 | Anonymous client tries to write `station_realtime`                      | Denied                                                     |

## 9. Agent and announcement write approval (APR)

Approval is created by a human HTTP action, bound to that browser or staff user and the exact action, lasts 120 s and is single-use.

| ID     | Request                                                                                 | Expected                                                                |
| ------ | --------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| APR-01 | `POST /api/agent/issue-approval` `{ stationId }` with cookie, same origin               | 201 `{ approvalId, action: "issue_ticket", expiresAt }` (≈ now + 120 s) |
| APR-02 | `POST /api/agent/issue-ticket` `{ stationId, approvalId }` + `Idempotency-Key`          | 201 `{ ticket, token }`; event `actor_type = 'agent'`                   |
| APR-03 | Exact retry of APR-02 (same key, same body)                                             | 200, same ticket; approval not consumed twice                           |
| APR-04 | Use the approval after 120 s                                                            | 409 `APPROVAL_EXPIRED`                                                  |
| APR-05 | Reuse a consumed approval with a new `Idempotency-Key`                                  | 409 `APPROVAL_EXPIRED`, `details.reason = APPROVAL_USED`                |
| APR-06 | Issue-ticket with no / unknown `approvalId`                                             | 403 `APPROVAL_REQUIRED`                                                 |
| APR-07 | Approval from browser A used by browser B                                               | 403 `APPROVAL_REQUIRED`                                                 |
| APR-08 | Approval created while station closed/paused or browser has active ticket               | Write refused (409); approval is not consumed                           |
| APR-09 | LLM tool input with `approvalId`, approval object, credential or idempotency key        | Validation error (strict schema)                                        |
| APR-10 | Private token appears only in the browser HTTP response, never in Agent tool output     | Token absent from `toolOutput` and transcript                           |
| APR-11 | `POST /api/staff/announcements/approval` then `POST /api/staff/announcements` same text | 201 published; previous announcement withdrawn                          |
| APR-12 | Publish with changed text, other staff user, or after 120 s                             | 403 `APPROVAL_REQUIRED` / 409 `APPROVAL_EXPIRED`                        |
| APR-13 | Operations Agent `publish_announcement` without staff approval                          | Not published                                                           |

## 10. E2E journeys (Playwright and manual hosted run)

Playwright specs exist in `tests/e2e` (`staff.spec.ts`, `student/*.spec.ts`); run with `pnpm test:e2e`. The hosted run on 2026-12-11 follows [HOSTED_E2E_CHECKLIST_2026-12-11.md](HOSTED_E2E_CHECKLIST_2026-12-11.md).

| ID     | Journey                                                                                       |
| ------ | --------------------------------------------------------------------------------------------- |
| E2E-01 | Student opens site, sees hours and queue, confirms, gets ticket, sees number and people ahead |
| E2E-02 | Student reloads page, ticket recovered                                                        |
| E2E-03 | Student cancels waiting ticket                                                                |
| E2E-04 | Staff calls next; student page updates within 3 s (or 10 s polling when disconnected)         |
| E2E-05 | Staff recall, skip after 180 s, complete; history shows outcomes                              |
| E2E-06 | Staff pause with reason; student sees reason and cannot issue; resume                         |
| E2E-07 | Personal Agent plan, student confirms, ticket issued; declining issues nothing                |
| E2E-08 | Operations Agent detects congestion, staff approves announcement, students see it             |
| E2E-09 | At 17:00 student sees expired state; next day gets A001                                       |

## 11. Evidence log

| Date       | ID(s)      | Level       | Branch @ commit                    | Environment                                         | Result         | File                                       |
| ---------- | ---------- | ----------- | ---------------------------------- | --------------------------------------------------- | -------------- | ------------------------------------------ |
| 2026-12-10 | SQL-01..16 | L1 SQL-only | `feature/m2-queue-api` @ `73fa189` | Node `v22.24.0`, Docker Desktop, postgres:16-alpine | `9/9 PASS`     | `docs/qa/evidence/2026-12-10-db-tests.txt` |
| 2026-12-10 | unit       | L2          | same                               | Vitest                                              | `10/10 passed` | same file                                  |

## 12. Rules for M6 tests

- Synthetic data only. No names, student IDs, phone numbers, tracking numbers.
- Never run tests against a shared or production Supabase without written M1 approval.
- Do not edit another member's module to make a test pass. Report the bug with steps to reproduce and the owner.
- Record exact commands, commit hash and versions with every result.
