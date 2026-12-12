# ParcelFlow AI evidence register (M6)

One row per test run. Never delete a row; add a new one. A FAIL is still evidence.

Live site: https://parcelflow-ai.vercel.app (the old `ai-agent-innovation-competition.vercel.app` URL in rows 6–10 still works).

Levels: **L1 SQL-only** (local disposable PostgreSQL), **L2 Mock** (fixtures, no database), **L3 Real HTTP (local)**, **L4 Live staging** (approved environment only). See [TEST_PLAN.md](TEST_PLAN.md).

| #   | Date (MYT) | Test IDs                                               | Level           | Branch @ commit                                     | Command                                                       | Environment                                         | Result                                                                                         | Evidence file                           | Run by |
| --- | ---------- | ------------------------------------------------------ | --------------- | --------------------------------------------------- | ------------------------------------------------------------- | --------------------------------------------------- | ---------------------------------------------------------------------------------------------- | --------------------------------------- | ------ |
| 1   | 2026-12-10 | SQL-01..16                                             | L1 SQL-only     | `feature/m2-queue-api` @ `73fa189`                  | `pnpm test:integration:db`                                    | Node `v22.24.0`, Docker Desktop, postgres:16-alpine | `9/9 PASS`                                                                                     | `evidence/2026-12-10-db-tests.txt`      | M6     |
| 2   | 2026-12-10 | unit                                                   | L2 Mock         | `feature/m2-queue-api` @ `73fa189`                  | `pnpm test`                                                   | Node `v22.24.0`                                     | `10/10 passed`                                                                                 | same file                               | M6     |
| 3   | 2026-12-11 | AGT-03, APR (contract), MOCK-01/02                     | L2 Mock         | `feature/m6-qa-devops` @ `61e1d6c`                  | `pnpm exec vitest run tests/unit/qa-rules-and-safety.test.ts` | Node `v22.24.0`                                     | `30/30 passed`; CI green                                                                       | PR #15 CI                               | M6     |
| 4   | 2026-12-11 | MOCK-06 demo fixtures                                  | L2 Mock         | `feature/m6-qa-devops` @ `b1eed1a`                  | `pnpm exec vitest run tests/unit/qa-demo-fixtures.test.ts`    | Node `v22.24.0`                                     | `50/50 passed`; CI green after re-running a flaky M2 test                                      | PR #15 CI                               | M6     |
| 5   | 2026-12-11 | Hosted script (`pnpm e2e:hosted`)                      | L4 Live staging | `main` (PR #20)                                     | `pnpm e2e:hosted`                                             | App local on M1's Mac, hosted Supabase              | Reported all PASS by M1                                                                        | Not in repo (asked M1 on PR #15)        | M1     |
| 6   | 2026-12-12 | HTTP-06/07/10/13, STAFF-01/03, APR-06, language switch | L4 Live staging | Vercel deployment                                   | Browser panel, same-origin requests                           | Vercel + hosted Supabase                            | `all PASS`                                                                                     | `evidence/2026-12-12-live-vercel.md` §1 | M6     |
| 7   | 2026-12-12 | Business-hours and no-show settings                    | L4 Live staging | Vercel deployment                                   | Manager session, `PUT /api/staff/settings/*`                  | Vercel + hosted Supabase                            | `all PASS`; hours restored to 14:00–17:00                                                      | same file §2                            | M6     |
| 8   | 2026-12-12 | HTTP-07..17, STAFF-04..20, APR-01..12                  | L4 Live staging | Vercel deployment                                   | Browser panel, same-origin requests                           | Vercel + hosted Supabase                            | `43/43 PASS`                                                                                   | same file §3                            | M6     |
| 9   | 2026-12-12 | RT-02, E2E-07 (UI)                                     | L4 Live staging | Vercel deployment                                   | Student pages                                                 | Vercel                                              | `FAIL`: student Realtime not connected; assistant page not wired (F1, F2)                      | same file §4                            | M6     |
| 10  | 2026-12-12 | 17:00 expiry and STATION_CLOSED                        | L4 Live staging | Vercel deployment                                   | Browser panel, same-origin requests                           | Vercel + hosted Supabase                            | `9/9 PASS`; A009/A010 expired at 17:00:00                                                      | same file §5                            | M6     |
| 11  | 2026-12-12 | SQL suites (CI)                                        | L1 SQL-only     | `feature/m6-qa-devops` @ `d2c0d70` (main merged in) | `pnpm test:integration:db` (CI job `local-postgres`)          | GitHub Actions, postgres in Docker                  | `21/21 PASS`                                                                                   | CI log, PR #15                          | M6     |
| 12  | 2026-12-12 | F1/F2 re-check (RT-02, E2E-07 UI)                      | L4 Live staging | Vercel production (`parcelflow-ai.vercel.app`)      | Student pages                                                 | Vercel                                              | `PASS`: "Realtime connected" on `/student` and `/student/assistant`; no "not connected" banner | `evidence/2026-12-12-live-vercel.md` §7 | M6     |

## Open blockers (things we cannot test yet)

Updated 2026-12-12. Closed blockers stay listed so the history is visible.

| Blocked test                                 | Why                                                                 | Owner | Since      | Status                                                                                        |
| -------------------------------------------- | ------------------------------------------------------------------- | ----- | ---------- | --------------------------------------------------------------------------------------------- |
| HTTP-08..15 (real ticket issuance over HTTP) | `POST /api/tickets` returned 503 until token/replay security review | M1/M2 | 2026-12-10 | Closed 2026-12-11: issuance live on `main`                                                    |
| STAFF-01..21, APR-01..13                     | Staff, approval and announcement APIs not built                     | M1    | 2026-12-10 | Closed 2026-12-11: routes on `main`                                                           |
| RT-01..07                                    | Realtime not wired                                                  | M1    | 2026-12-10 | Closed 2026-12-11: migration 007 on `main`                                                    |
| E2E-01..09                                   | Student/staff UIs in progress                                       | M3/M4 | 2026-12-10 | Closed 2026-12-11: UIs merged (#16, #18)                                                      |
| L4 evidence on hosted environment            | Hosted run only during 14:00–17:00 MYT, arranged by M1              | M1    | 2026-12-11 | Closed 2026-12-12: live Vercel run, rows 6–9                                                  |
| E2E-09 next-day A001 on hosted environment   | Needs a second operating day                                        | M6    | 2026-12-11 | Partly: first QA ticket today was A002 after one earlier ticket; confirm A001 at next opening |

## Findings (updated 2026-12-12 17:15 MYT)

| #   | Finding                                                                                                                 | Owner   | Status                                     |
| --- | ----------------------------------------------------------------------------------------------------------------------- | ------- | ------------------------------------------ |
| F1  | Student pages never connect to Realtime (`live-runtime.ts` reports disconnected; 10 s polling only)                     | M3 / M1 | Fixed (PR #35, #36); re-checked, row 12    |
| F2  | AI Pickup Assistant page shows "not connected" although `/api/agent/consult` works (`agentAvailable: false` hard-coded) | M3 / M2 | Fixed (PR #25); re-checked, row 12         |
| F3  | Stale "open until 01:11" test announcement was live                                                                     | M1 / M4 | Fixed: staff Withdraw button (PR #30)      |
| F4  | Personal Agent reply summarises the snapshot instead of answering                                                       | M2      | Open                                       |
| F5  | Demo passwords shared in plain text                                                                                     | M1      | Change after the competition               |
| F6  | `personal-agent.test.ts` "discards a read tool result arriving after the deadline" was flaky (1/15 local)               | M2      | Fix merged on `main` (`5f35b4e`); watch CI |

## Known limitations to state in the presentation

- Database tests run on plain PostgreSQL 16 in Docker, not on Supabase.
- All data is synthetic. Nothing has been tested at a real parcel station.
