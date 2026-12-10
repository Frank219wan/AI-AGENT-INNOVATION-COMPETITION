# PostgreSQL distributed rate limiting design

**Status: proposed for M1 backend review, with M2 reviewing Agent-request integration.** Use PostgreSQL atomic counters for the competition MVP. This uses the existing Supabase PostgreSQL dependency and avoids adding Redis or another service. The Phase 1A branch contains a bucket table and SQL functions tested only in disposable local PostgreSQL; no external database has been changed.

## Policy and buckets

| Scope                       |                     Maximum | Key                                                                    |
| --------------------------- | --------------------------: | ---------------------------------------------------------------------- |
| Ticket issuance per browser |   5 requests per UTC minute | `(issue_browser, station_id, browser_credential_digest, minute_start)` |
| Ticket issuance per station | 120 requests per UTC minute | `(issue_station, station_id, minute_start)`                            |
| Agent requests per browser  |  10 requests per UTC minute | `(agent_browser, station_id, browser_credential_digest, minute_start)` |

Use fixed, half-open windows `[minute_start, minute_start + 60 seconds)` based on the PostgreSQL server clock, not individual Vercel process clocks. Sample the database clock once per request so browser and station charges use the same minute. A burst can straddle a minute boundary; that is an accepted MVP consequence of fixed windows and should be documented in load results. A unified bucket table can use non-null `scope`, `station_id`, `subject_key`, `minute_start`, and `attempt_count`, with a unique constraint on the first four fields. For browser scopes, `subject_key` is the credential digest; for the station scope it is a fixed non-secret sentinel. A nullable station subject must not undermine uniqueness. Staff dashboard Agent calls still require a server-issued browser credential in addition to staff auth. Store no raw cookie or token. `Retry-After` should describe the remaining seconds in the current window on HTTP 429.

## Atomic enforcement

M1 should implement a database function/transaction that upserts each applicable bucket and atomically increments `attempt_count`, clamped at `limit + 1`; `INSERT ... ON CONFLICT (scope, station_id, subject_key, minute_start) DO UPDATE SET attempt_count = LEAST(bucket.attempt_count + 1, limit + 1) RETURNING attempt_count` is pseudocode for the row-locking operation, not a migration. Charge both browser and station buckets for a new issuance attempt, then compare counts with limits. Commit the bucket changes even when the request is rejected for rate limits or station policy, so repeated attempts are counted. Use a returned result code rather than throwing and rolling back those counters. Agent-request charging occurs before any paid provider call. A database/limit-store failure fails closed for new issuance or Agent calls with a controlled error; existing ticket reads and staff queue processing remain available.

PostgreSQL documents the atomic `ON CONFLICT DO UPDATE` behavior under concurrency in its [INSERT reference](https://www.postgresql.org/docs/current/sql-insert.html). The combined issuance/replay transaction still needs M1's integration tests, with M6's independent verification; the SQL guarantee alone does not prove the whole workflow.

For issuance, first validate cookie ownership and the request fingerprint, then serialize the idempotency key and look for a committed result. An authorized exact replay returns the original ticket/token without consuming a new issuance bucket or allocating a new number. A key reused with another payload or by another browser never discloses the original token. If no committed result exists, charge buckets and execute issuance using the same serialized key. Concurrent same-key requests wait, then become replays after the first commit. The issuance transaction must still protect ticket uniqueness, one-active-ticket, daily counters, and audit events. M1 must decide whether the bucket charge and issuance live in one SQL function that commits error results or in coordinated transactions; the observable rules above are the acceptance contract.

`GET /api/tickets/me` and private-link reads are recovery, not issuance, and do not consume issuance buckets. They should have separate abuse controls if needed. A new idempotency key from a browser with an active ticket is an attempted new issuance and is charged before the one-active-ticket conflict. Malformed requests can be rejected before these buckets and should have a separate edge protection policy if abuse is observed; this design does not claim that B6 covers every attack path.

## Cleanup and observability

Keep bucket rows for at least 48 hours for debugging, then delete in bounded batches. An opportunistic cleanup on low-frequency requests can use a database advisory lock and a capped batch, outside the issuance critical path; M1 may later use an approved scheduled job. Record only scope, minute, station, counts, and a non-reversible credential digest. Do not log raw credentials, idempotency keys, ticket tokens, or personal data. Metrics should include allowed/rejected attempts and database errors without high-cardinality secret labels.

## Concurrency and failure tests for M1/M6

- From multiple server instances, the sixth same-browser issue attempt in one minute returns 429; the 121st station attempt returns 429; the 11th Agent request returns 429.
- Different browsers share the station bucket but not browser buckets. A minute-boundary test confirms reset and `Retry-After` semantics.
- Parallel requests cannot exceed a bucket limit through lost updates. Same-key replay creates no additional ticket or quota charge.
- Errors after bucket charging preserve the intended attempt count; transaction failures never commit a partial ticket/counter/event state.
- Cleanup cannot delete the current or previous minute's active bucket and cannot stall issuance.
