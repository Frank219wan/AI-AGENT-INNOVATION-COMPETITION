# ParcelFlow AI evidence register (M6)

One row per test run. Never delete a row; add a new one. A FAIL is still evidence.

Levels: **L1 SQL-only** (local disposable PostgreSQL), **L2 Mock** (fixtures, no database), **L3 Real HTTP (local)**, **L4 Live staging** (approved environment only). See [TEST_PLAN.md](TEST_PLAN.md).

| #   | Date (MYT) | Test IDs   | Level       | Branch @ commit                    | Command                    | Environment                                         | Result         | Evidence file                      | Run by |
| --- | ---------- | ---------- | ----------- | ---------------------------------- | -------------------------- | --------------------------------------------------- | -------------- | ---------------------------------- | ------ |
| 1   | 2026-12-10 | SQL-01..16 | L1 SQL-only | `feature/m2-queue-api` @ `73fa189` | `pnpm test:integration:db` | Node `v22.24.0`, Docker Desktop, postgres:16-alpine | `9/9 PASS`     | `evidence/2026-12-10-db-tests.txt` | M6     |
| 2   | 2026-12-10 | unit       | L2 Mock     | `feature/m2-queue-api` @ `73fa189` | `pnpm test`                | Node `v22.24.0`                                     | `10/10 passed` | same file                          | M6     |

## Open blockers (things we cannot test yet)

| Blocked test                                      | Why                                                                | Owner | Since      |
| ------------------------------------------------- | ------------------------------------------------------------------ | ----- | ---------- |
| HTTP-09, HTTP-10 (real ticket issuance over HTTP) | `POST /api/tickets` returns 503 until token/replay security review | M1/M2 | 2026-12-10 |
| HTTP-02..07 against a database                    | No approved development Supabase environment                       | M1    | 2026-12-10 |
| Staff actions, approvals, announcements           | APIs not built yet                                                 | M1    | 2026-12-10 |
| E2E-01..07                                        | Student/staff UIs in progress                                      | M3/M4 | 2026-12-10 |
| Realtime 3-second update target                   | Realtime not wired                                                 | M1    | 2026-12-10 |

## Known limitations to state in the presentation

- Database tests run on plain PostgreSQL 16 in Docker, not on Supabase.
- All data is synthetic. Nothing has been tested at a real parcel station.
