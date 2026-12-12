# Live site QA run, 2026-12-12 (M6)

- **Site:** https://ai-agent-innovation-competition.vercel.app (Vercel), hosted Supabase `parcelflow-dev`. The production URL is now https://parcelflow-ai.vercel.app (the old URL still works); use the new one for future runs.
- **Level:** L4 live staging
- **Run by:** M6 Rahma with Claude, through the Claude desktop browser panel. API calls were made from the site's own pages (same origin), with the student browser cookie and the `manager.demo` staff session.
- **Data:** synthetic only. Test tickets A002–A004 were completed, skipped or cancelled. The test announcement was withdrawn. Pause was resumed. Hours were restored to 14:00–17:00. The queue was left empty and open.

## 1. Before opening (13:38–13:47 MYT)

| Check                                                                                                   | Result   |
| ------------------------------------------------------------------------------------------------------- | -------- |
| `GET /api/health`                                                                                       | 200 PASS |
| `GET /api/stations/current/hours`: 14:00–17:00 all days, `Asia/Kuala_Lumpur`, `no-store`, `no-referrer` | PASS     |
| `GET /api/stations/current/queue`: closed, 0 waiting                                                    | PASS     |
| HTTP-13: `POST /api/tickets` before 14:00 → 409 `STATION_CLOSED`                                        | PASS     |
| Agent issue with valid approval before 14:00 → 409 `STATION_CLOSED`                                     | PASS     |
| HTTP-10: missing `Idempotency-Key` / `browserCredential` in body → 400                                  | PASS     |
| Issue without browser session → 401 `UNAUTHENTICATED`                                                   | PASS     |
| HTTP-06: `GET /api/tickets/me` with no active ticket → 404                                              | PASS     |
| HTTP-07: unknown private token → 404 `NOT_FOUND`, `no-store`, `no-referrer`                             | PASS     |
| STAFF-01: staff queue with no / invalid token → 401                                                     | PASS     |
| APR-06: Agent issue with unknown approval → 403 `APPROVAL_REQUIRED`                                     | PASS     |
| STAFF-03: staff queue as manager → 200, role `manager`, no token/digest fields                          | PASS     |
| Chinese/English switch on student and staff pages; choice kept after reload (`lang=zh-CN`)              | PASS     |

## 2. Business-hours setting (13:47 MYT, queue empty)

| Check                                                                              | Result |
| ---------------------------------------------------------------------------------- | ------ |
| `PUT /api/staff/settings/hours` open after close → 400                             | PASS   |
| Bad format ("2pm") → 400                                                           | PASS   |
| Same hours → 200 `changed: false`                                                  | PASS   |
| Change close to 17:30 → 200 `changed: true`; public hours show 17:30 on all 7 days | PASS   |
| Restore 14:00–17:00 → 200 `changed: true`; public hours back to 14:00–17:00        | PASS   |
| Without sign-in → 401                                                              | PASS   |
| No-show wait 59 s → 400; same 180 s → `changed: false`                             | PASS   |

Not run: non-manager (`staff.demo`) → 403, and change while tickets active → 409 `ACTIVE_TICKETS`.

## 3. In-hours run (14:08–14:12 MYT): 43 / 43 PASS

| Time (UTC) | Check                                             | HTTP | Reason               | Result |
| ---------- | ------------------------------------------------- | ---- | -------------------- | ------ |
| 06:08:01   | HTTP-08 issue 201 (A002)                          | 201  |                      | PASS   |
| 06:08:01   | HTTP-09 replay 200 same ticket and token          | 200  |                      | PASS   |
| 06:08:01   | HTTP-11 second ticket                             | 409  | ACTIVE_TICKET        | PASS   |
| 06:08:01   | HTTP-16 recovery via `/api/tickets/me`            | 200  |                      | PASS   |
| 06:08:01   | HTTP-07 private link 200, `no-store`              | 200  |                      | PASS   |
| 06:08:14   | STAFF-04 call_next calls A002                     | 200  |                      | PASS   |
| 06:08:14   | STAFF-14 same-key replay                          | 200  |                      | PASS   |
| 06:08:14   | STAFF-06 second call_next                         | 409  | CALLED_TICKET_EXISTS | PASS   |
| 06:08:14   | E2E-04 student sees called                        | 200  |                      | PASS   |
| 06:08:15   | STAFF-07 recall keeps calledAt and skipEligibleAt | 200  |                      | PASS   |
| 06:08:15   | STAFF-08 skip before 180 s                        | 409  | NO_SHOW_TIMER        | PASS   |
| 06:08:15   | STAFF-12 complete with old version                | 409  | STALE_VERSION        | PASS   |
| 06:08:16   | STAFF-10 complete                                 | 200  |                      | PASS   |
| 06:08:16   | Student sees completed                            | 200  |                      | PASS   |
| 06:08:16   | STAFF-05 call_next on empty queue                 | 409  | QUEUE_EMPTY          | PASS   |
| 06:08:16   | STAFF-11 command on non-called ticket             | 409  | NOT_CALLED           | PASS   |
| 06:08:24   | APR-01 issue approval 201, expires in 120 s       | 201  |                      | PASS   |
| 06:08:24   | APR-09 extra `approval` field rejected            | 400  | VALIDATION_ERROR     | PASS   |
| 06:08:25   | APR-02 Agent issue 201 (A003)                     | 201  |                      | PASS   |
| 06:08:25   | APR-03 exact retry, same ticket and token         | 200  |                      | PASS   |
| 06:08:25   | APR-05 approval reuse with new key                | 409  | APPROVAL_USED        | PASS   |
| 06:08:33   | STAFF-04 call Agent ticket A003                   | 200  |                      | PASS   |
| 06:08:33   | Student sees called                               | 200  |                      | PASS   |
| 06:08:46   | APR-11 staff announcement approval                | 201  |                      | PASS   |
| 06:08:46   | APR-12 publish with edited text                   | 403  | APPROVAL_REQUIRED    | PASS   |
| 06:08:46   | APR-11 publish exact text                         | 201  |                      | PASS   |
| 06:08:46   | Public queue shows announcement                   | 200  |                      | PASS   |
| 06:08:53   | Withdraw announcement                             | 200  |                      | PASS   |
| 06:08:53   | Withdraw again, `changed: false`                  | 200  |                      | PASS   |
| 06:08:53   | Public queue has no announcement                  | 200  |                      | PASS   |
| 06:08:53   | STAFF-17 pause without reason                     | 400  | VALIDATION_ERROR     | PASS   |
| 06:11:54   | STAFF-09 skip A003 after 180 s                    | 200  |                      | PASS   |
| 06:11:55   | Student sees skipped                              | 200  |                      | PASS   |
| 06:11:55   | APR-04 approval used after 201 s                  | 409  | APPROVAL_EXPIRED     | PASS   |
| 06:11:55   | STAFF-18 pause with reason                        | 200  |                      | PASS   |
| 06:11:55   | Public queue shows paused + reason                | 200  |                      | PASS   |
| 06:11:56   | HTTP-14 issue while paused                        | 409  | ISSUANCE_PAUSED      | PASS   |
| 06:11:56   | STAFF-20 pause again, `changed: false`            | 200  |                      | PASS   |
| 06:11:56   | STAFF-20 resume                                   | 200  |                      | PASS   |
| 06:11:56   | Public open, reason cleared                       | 200  |                      | PASS   |
| 06:11:56   | HTTP-08 new ticket after skip (A004)              | 201  |                      | PASS   |
| 06:11:57   | HTTP-17 cookie cancel                             | 200  |                      | PASS   |
| 06:11:57   | HTTP-17 cancel replay                             | 200  |                      | PASS   |

Final state: open, 0 waiting, none called, no announcement; counts completed 1, skipped 1, cancelled 1, expired 1 (the expired one is from an earlier test today).

## 4. Findings

| #   | Finding                                                                                                                                                                                                                                                                                                                                | Severity for demo      | Owner   |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------- | ------- |
| F1  | Student pages never connect to Realtime. `src/modules/student/services/live-runtime.ts` reports `connected: false` and has no Supabase subscription, so every student page shows "Live Realtime is not connected" and relies on 10 s polling. The staff page shows "Live updates". RT-02 (3 s target) cannot pass on the student side. | High                   | M3 / M1 |
| F2  | AI Pickup Assistant page says the Personal Agent is not connected (`agentAvailable: false` hard-coded in `live-runtime.ts`), but `POST /api/agent/consult` works on the live site and returned a real answer. The UI is not wired to the API.                                                                                          | High                   | M3 / M2 |
| F3  | A stale test announcement ("pickup desk open until 01:11 tonight") was live and contradicted the 14:00–17:00 hours; the Personal Agent itself flagged the contradiction. It was replaced and withdrawn during this run, so none is live now.                                                                                           | Medium (fixed for now) | M1 / M4 |
| F4  | Personal Agent answer to "When should I pick up?" was a summary of the queue snapshot rather than a direct recommendation, and in Chinese for an English question (the browser language was set to Chinese at the time).                                                                                                               | Low                    | M2      |
| F5  | Demo staff and manager passwords were shared in the group chat in plain text. Fine for synthetic demo accounts; change them after the competition.                                                                                                                                                                                     | Low                    | M1      |

## 5. 17:00 closing check

Run from the browser panel with same-origin requests and the manager session. Times are MYT.

| Time (MYT) | Check                                                            | HTTP | Code           | Result |
| ---------- | ---------------------------------------------------------------- | ---- | -------------- | ------ |
| 16:56:31   | Staff queue before closing: open, 1 waiting (A009)               | 200  |                | PASS   |
| 16:58:00   | Issue student ticket A010, 1 person ahead                        | 201  |                | PASS   |
| 16:58:20   | `GET /api/tickets/me` shows A010 waiting                         | 200  |                | PASS   |
| 16:58:25   | Private link shows A010 waiting                                  | 200  |                | PASS   |
| 17:00:00   | A009 and A010 move to `expired` (server time 17:00:00.83)        |      |                | PASS   |
| 17:00:22   | `GET /api/tickets/me` after closing                              | 404  | NOT_FOUND      | PASS   |
| 17:00:22   | Private link shows A010 `expired`, `peopleAhead: null`           | 200  |                | PASS   |
| 17:00:22   | `POST /api/tickets` after closing                                | 409  | STATION_CLOSED | PASS   |
| 17:00:22   | Staff queue: `closed`, 0 waiting, none called, A009/A010 expired | 200  |                | PASS   |

Result: 9/9 PASS. Waiting tickets expire at 17:00 on the live site and new tickets are refused. A009 was a ticket someone else issued at 16:11; it expired with A010 as expected.

## 6. Not covered today

- UI clicks for the staff console (this run used the same APIs the UI calls).
- 20/50 concurrent issues on the live site (HTTP-15), rate limit (HTTP-12), cross-browser approval (APR-07).
- Non-manager 403 on hours and no-show settings.

## 7. Updates after the run

| Finding | Status | Fix                                                                                         | Re-check                                                                                                                                                                                        |
| ------- | ------ | ------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| F1      | Fixed  | PR #35 (student Realtime hints) merged 15:30 MYT, PR #36 ("Realtime connected" label) 15:39 | M1 re-checked on hosted after the merges. M6 re-checked 17:13 MYT on https://parcelflow-ai.vercel.app: `/student` and `/student/assistant` show "Realtime connected", no "not connected" banner |
| F2      | Fixed  | PR #25 (live Personal Agent on the student UI) merged 15:13 MYT                             | M1: consult, proposal and confirm worked on hosted. M6 17:14 MYT: assistant page loads with the message box and "Live queue guidance", no "not connected" banner                                |
| F3      | Fixed  | PR #30 staff Withdraw button (merged 10:22 MYT, before the run)                             | Withdraw used in §3                                                                                                                                                                             |
