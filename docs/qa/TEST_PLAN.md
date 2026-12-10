# ParcelFlow AI test plan (M6, v0.1)

- **Owner:** M6 Rahma (QA/DevOps), Issue #7, branch `feature/m6-qa-devops`
- **Date:** 2026-12-10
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

Today only L1 and L2 are possible. L3 is blocked until `POST /api/tickets` stops returning 503 and a database-backed environment is approved. L4 requires explicit approval; M6 does not deploy without it.

## 2. Test IDs

`SQL-xx` = L1, `MOCK-xx` = L2, `HTTP-xx` = L3, `E2E-xx` = L3/L4 browser journeys, `AGT-xx` = Agent behaviour (L2 now, L3 later).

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

L2 with a fake LLM/tool executor now; L3 once Agent HTTP routes exist.

| ID     | Scenario                                                                   | Rule | Expected                                        |
| ------ | -------------------------------------------------------------------------- | ---- | ----------------------------------------------- |
| AGT-01 | Student asks for a ticket but does not confirm                             | B9   | `issue_ticket` not executed                     |
| AGT-02 | Student confirms, then the action changes                                  | B9   | Fresh confirmation required                     |
| AGT-03 | LLM tool args include `approvalId`, cookie or idempotency key              | B9   | Rejected by schema                              |
| AGT-04 | Approval older than 120 s                                                  | B9   | `APPROVAL_EXPIRED`                              |
| AGT-05 | Personal Agent at 16:50 with long queue                                    | B10  | Warns service before close unlikely; no promise |
| AGT-06 | Personal Agent outside 14:00–17:00                                         | B10  | Does not recommend issuing now                  |
| AGT-07 | Private ticket token never appears in the LLM transcript                   | B7   | Token absent                                    |
| AGT-08 | More than 6 tool calls or 30 s                                             | B10  | Request stopped                                 |
| AGT-09 | Operations Agent drafts announcement; not published without staff approval | B9   | No publish                                      |
| AGT-10 | Operations Agent asked to call/skip/pause                                  | B9   | No such tool; refuses                           |
| AGT-11 | Second congestion analysis within 10 min                                   | B10  | Cooldown respected                              |
| AGT-12 | LLM provider down                                                          | B10  | Normal queue routes still work                  |

## 6. L3 Real HTTP (blocked today)

Blocker: `POST /api/tickets` returns 503 by design; no approved database-backed environment. Read routes exist but are not verified against a database.

| ID      | Request                                                        | Expected                                             |
| ------- | -------------------------------------------------------------- | ---------------------------------------------------- |
| HTTP-01 | `GET /api/health`                                              | 200                                                  |
| HTTP-02 | `POST /api/browser-session` with matching `Origin`             | 200, HttpOnly SameSite=Strict cookie                 |
| HTTP-03 | Same without/mismatched `Origin`                               | 403 `FORBIDDEN`                                      |
| HTTP-04 | `GET /api/stations/current/queue`                              | 200 `QueueSummary`, no private data                  |
| HTTP-05 | `GET /api/stations/current/hours`                              | 200, 14:00–17:00, `Asia/Kuala_Lumpur`                |
| HTTP-06 | `GET /api/tickets/me` without cookie                           | 401 `UNAUTHENTICATED`                                |
| HTTP-07 | `GET /api/tickets/{unknown}`                                   | 404 `NOT_FOUND`, `no-store`, `no-referrer`           |
| HTTP-08 | `POST /api/tickets` (today)                                    | 503 `UPSTREAM_UNAVAILABLE` (documents current state) |
| HTTP-09 | `POST /api/tickets` after wiring: first / replay / missing key | 201 / 200 / 400                                      |
| HTTP-10 | 20 and 50 parallel HTTP issues                                 | All unique display numbers                           |
| HTTP-11 | Cancel with stale `expectedVersion`                            | 409 `CONFLICT`                                       |
| HTTP-12 | Staff routes without staff login                               | 401/403                                              |

HTTP-04 to 07 can run with the database down to check the 503 `UPSTREAM_UNAVAILABLE` envelope; label that as "error path only".

## 7. E2E journeys (Playwright, blocked until M3/M4 UIs exist)

Config already exists: `playwright.config.ts`, tests go in `tests/e2e`, `pnpm test:e2e`.

| ID     | Journey                                                                               |
| ------ | ------------------------------------------------------------------------------------- |
| E2E-01 | Student opens site, sees hours and queue, takes ticket, sees number and people ahead  |
| E2E-02 | Student reloads page, ticket recovered                                                |
| E2E-03 | Student cancels waiting ticket                                                        |
| E2E-04 | Staff calls next; student page updates within 3 s (or 10 s polling when disconnected) |
| E2E-05 | At 17:00 student sees expired state; next day gets A001                               |
| E2E-06 | Personal Agent plan, confirm, ticket issued                                           |
| E2E-07 | Operations Agent detects congestion, staff approves announcement, students see it     |

## 8. Evidence log

| Date       | ID(s)      | Level       | Branch @ commit                      | Environment                                      | Result              | File                                       |
| ---------- | ---------- | ----------- | ------------------------------------ | ------------------------------------------------ | ------------------- | ------------------------------------------ |
| 2026-12-10 | SQL-01..16 | L1 SQL-only | `feature/m2-queue-api` @ `<fill in>` | Node `<ver>`, Docker `<ver>`, postgres:16-alpine | `<x>/9 PASS lines>` | `docs/qa/evidence/2026-12-10-db-tests.txt` |
| 2026-12-10 | unit       | L2          | same                                 | Vitest                                           | `<x>/10`            | same file                                  |

## 9. Rules for M6 tests

- Synthetic data only. No names, student IDs, phone numbers, tracking numbers.
- Never run tests against a shared or production Supabase without written M1 approval.
- Do not edit another member's module to make a test pass. Report the bug with steps to reproduce and the owner.
- Record exact commands, commit hash and versions with every result.
