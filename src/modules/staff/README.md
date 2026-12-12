# Staff Console

## Real queue on a local Supabase stack

Start a disposable local stack with `pnpm exec supabase start`. Put its `API_URL` and `ANON_KEY` from `pnpm exec supabase status -o env` in `.env.local` as `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY`. Put the local `SERVICE_ROLE_KEY` in `SUPABASE_SERVICE_ROLE_KEY` for the existing server routes. Keep the service role and passwords out of browser configuration and Git.

Create synthetic users in local Supabase Auth and link them to the station in `staff_members` as active `staff` and `manager` through the local admin console. Then run `pnpm dev` and open `/staff`. The app uses Supabase password sign-in and reads the verified role from `GET /api/staff/queue`. Both roles can call, recall, skip after the no-show wait (default 180 seconds), complete, and pause or resume issuance. On the settings page a manager can change the daily hours and the no-show wait (60–600 seconds).

Queue reads refresh from Realtime hints, on reconnect, when the tab becomes visible, and every ten seconds while disconnected. The dashboard uses the server snapshot time for the countdown and refreshes at the operating boundaries. The server decides ticket state and expiry. An interrupted queue action is retried once with the original idempotency key. A conflict refreshes the queue for staff review.

Open **Operations Agent** for live queue analysis and a suggested announcement. **Review announcement** shows the exact text. **Approve and publish** requests server approval and publishes with that approval ID. **Live announcement** shows what is published now and whether students see it today. **Edit** copies it into the draft; publishing the change still goes through review and approval and replaces the old one. **Withdraw** asks for confirmation, then takes it down without a replacement. See the [Operations Agent guide](../operations-agent/README.md).

## Synthetic demo

Use the demo role buttons or open `/staff?demo=manager` directly. The demo starts at 14:16 Malaysia time and resets on reload or sign-out. It also shows simulated metrics, announcement approval, and demo manager station editing.

## Verification

Run `pnpm test` and `pnpm exec playwright test tests/e2e/staff.spec.ts`. The staff adapter tests cover bearer auth, verified roles, exact-key retries, conflict handling and a closed snapshot. The separate `pnpm test:http:staff` suite exercises the supported API paths on a fresh local Supabase stack during operating hours.

Run `pnpm exec playwright test -c playwright.staff-live.config.ts` to exercise the live staff interface against intercepted synthetic HTTP responses. The suite starts its own development server on port 31741 and checks exact-text confirmation, approval mismatch, and queue changes during review. It requires a Playwright Chromium installation and uses synthetic configuration with no Supabase stack.
