# Staff Console

## Real queue on a local Supabase stack

Start a disposable local stack with `pnpm exec supabase start`. Put its `API_URL` and `ANON_KEY` from `pnpm exec supabase status -o env` in `.env.local` as `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY`. Put the local `SERVICE_ROLE_KEY` in `SUPABASE_SERVICE_ROLE_KEY` for the existing server routes. Keep the service role and passwords out of browser configuration and Git.

Create synthetic users in local Supabase Auth and link them to the station in `staff_members` as active `staff` and `manager` through the local admin console. Then run `pnpm dev` and open `/staff`. The app uses Supabase password sign-in and reads the verified role from `GET /api/staff/queue`. Both roles can call, recall, skip after 180 seconds, complete, and pause or resume issuance. The live settings page is read-only while the manager settings endpoint is pending.

Queue reads refresh from Realtime hints, on reconnect, when the tab becomes visible, and every ten seconds while disconnected. The dashboard uses the server snapshot time for the countdown and refreshes at the operating boundaries. The server decides ticket state and expiry. An interrupted queue action is retried once with the original idempotency key. A conflict refreshes the queue for staff review.

## Synthetic demo

Use the demo role buttons or open `/staff?demo=manager` directly. The demo starts at 14:16 Malaysia time and resets on reload or sign-out. It also shows manager station editing, estimated metrics, and announcement approval. Those controls remain demo-only in this phase.

## Verification

Run `pnpm test` and `pnpm exec playwright test tests/e2e/staff.spec.ts`. The staff adapter tests cover bearer auth, verified roles, exact-key retries, conflict handling and a closed snapshot. The separate `pnpm test:http:staff` suite exercises the supported API paths on a fresh local Supabase stack during operating hours.
