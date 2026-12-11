# ParcelFlow AI evidence register (M6)

One row per test run. Never delete a row; add a new one. A FAIL is still evidence.

Levels: **L1 SQL-only** (local disposable PostgreSQL), **L2 Mock** (fixtures, no database), **L3 Real HTTP (local)**, **L4 Live staging** (approved environment only). See [TEST_PLAN.md](TEST_PLAN.md).

| #   | Date (MYT) | Test IDs   | Level       | Branch @ commit                    | Command                    | Environment                                         | Result         | Evidence file                      | Run by |
| --- | ---------- | ---------- | ----------- | ---------------------------------- | -------------------------- | --------------------------------------------------- | -------------- | ---------------------------------- | ------ |
| 1   | 2026-12-10 | SQL-01..16 | L1 SQL-only | `feature/m2-queue-api` @ `73fa189` | `pnpm test:integration:db` | Node `v22.24.0`, Docker Desktop, postgres:16-alpine | `9/9 PASS`     | `evidence/2026-12-10-db-tests.txt` | M6     |
| 2   | 2026-12-10 | unit       | L2 Mock     | `feature/m2-queue-api` @ `73fa189` | `pnpm test`                | Node `v22.24.0`                                     | `10/10 passed` | same file                          | M6     |

## Open blockers (things we cannot test yet)

Updated 2026-12-11. Closed blockers stay listed so the history is visible.

| Blocked test                                 | Why                                                                 | Owner | Since      | Status                                     |
| -------------------------------------------- | ------------------------------------------------------------------- | ----- | ---------- | ------------------------------------------ |
| HTTP-08..15 (real ticket issuance over HTTP) | `POST /api/tickets` returned 503 until token/replay security review | M1/M2 | 2026-12-10 | Closed 2026-12-11: issuance live on `main` |
| STAFF-01..21, APR-01..13                     | Staff, approval and announcement APIs not built                     | M1    | 2026-12-10 | Closed 2026-12-11: routes on `main`        |
| RT-01..07                                    | Realtime not wired                                                  | M1    | 2026-12-10 | Closed 2026-12-11: migration 007 on `main` |
| E2E-01..09                                   | Student/staff UIs in progress                                       | M3/M4 | 2026-12-10 | Closed 2026-12-11: UIs merged (#16, #18)   |
| L4 evidence on hosted environment            | Hosted run only during 14:00–17:00 MYT, arranged by M1              | M1    | 2026-12-11 | Open: hosted run today                     |
| E2E-09 next-day A001 on hosted environment   | Needs a second operating day                                        | M6    | 2026-12-11 | Open: check on 2026-12-12                  |

## Known limitations to state in the presentation

- Database tests run on plain PostgreSQL 16 in Docker, not on Supabase.
- All data is synthetic. Nothing has been tested at a real parcel station.
