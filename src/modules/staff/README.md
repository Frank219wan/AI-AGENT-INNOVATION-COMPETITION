# Staff Console

Run `pnpm dev` and open `/staff`. Select a demo role or open `/staff?demo=manager` directly. No environment variables or credentials are needed.

The local session starts at 14:16 Malaysia time and advances with the browser clock. Reloading or signing out resets the synthetic queue and announcements. The Staff role handles the queue and announcements. The Manager role can also edit the station display name. Operating hours stay read-only.

The `StaffClient` boundary uses shared staff queue, settings and approval types. The browser-local implementation is demo data only. Integration requires an authenticated client that fetches the server role, reads queue snapshots, sends idempotency keys for queue writes and delegates exact-text approval and publication to the server. Manager settings and Operations Agent results remain mock-backed. Estimated wait and capacity use the labeled two-minute assumption until the M5 metrics adapter is available.

Validate with `pnpm test` and `pnpm exec playwright test tests/e2e/staff.spec.ts` (run the dev server first if npm is unavailable).
