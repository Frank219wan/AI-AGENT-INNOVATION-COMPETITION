# Hosted E2E checklist: 2026-12-11, 14:00–17:00 MYT

- **Run by:** M6 Rahma, with one helper if possible
- **Evidence level:** L4 live staging, hosted environment arranged by M1. M6 does not deploy or change hosted settings or data directly.
- **Test plan IDs:** see [TEST_PLAN.md](TEST_PLAN.md).
- **Data:** synthetic only. Use the staff demo account from M1. Never type real names, student IDs or phone numbers.

## Before 14:00

- [ ] Hosted URL from M1: `__________________`
- [ ] Commit deployed (ask M1, or read `GET /api/health` if it shows a version): `________`
- [ ] Staff test login received from M1 (keep it private, never in screenshots or this file)
- [x] Three browser windows ready:
  - **Student A:** phone, or Chrome narrow window
  - **Student B:** Edge or a private window, so it gets a separate cookie
  - **Staff:** laptop, normal window
- [x] Screen recorder ready (Windows: Win+Alt+R in Xbox Game Bar), and a folder `docs/qa/evidence/2026-12-11-hosted/` for screenshots
- [ ] Before 14:00, Student A opens the site: hours show 2:00–5:00 PM, and **Get a Ticket** is refused or disabled as closed (HTTP-13) NOT RUN (started 14:23)

For each row, write **PASS**, **FAIL** or **NOT RUN**. Add the time and a screenshot name. For a FAIL, also write what you saw and tell the owner.

## Block 1 (14:00–14:30): student basics

| ✓   | ID      | Steps                                                          | Expected                                                                      | Result / time / screenshot |
| --- | ------- | -------------------------------------------------------------- | ----------------------------------------------------------------------------- | -------------------------- |
|     | E2E-01  | Student A: open site, press **Get a Ticket**, then **Not Now** | Dialog closes, no ticket                                                      |                            |
|     | E2E-01  | Student A: **Get a Ticket** → **Confirm & Get Ticket**         | Ticket number shown (first of the day should be **A001**), people ahead shown |                            |
|     | HTTP-09 | Student A: double-click Confirm quickly                        | Still only one ticket                                                         |                            |
|     | HTTP-11 | Student A: try to get a second ticket                          | Told you already have one, same ticket shown                                  |                            |
|     | E2E-02  | Student A: reload the page; then close and reopen the tab      | Same ticket recovered both times                                              |                            |
|     | E2E-01  | Student B: get a ticket                                        | Next number, people ahead = 1                                                 |                            |
|     | E2E-03  | Student B: cancel the waiting ticket                           | Shows cancelled; can get a fresh ticket afterwards                            |                            |

## Block 2 (14:30–15:15): staff actions and Realtime

Keep Student A's ticket page **visible** next to the staff screen. Use a stopwatch for the 3-second checks.

| ✓   | ID             | Steps                                                                  | Expected                                                    | Result / time / screenshot |
| --- | -------------- | ---------------------------------------------------------------------- | ----------------------------------------------------------- | -------------------------- |
|     | STAFF-01       | Open staff page without logging in                                     | No queue data; asked to log in                              |                            |
|     | STAFF-03       | Log in as staff                                                        | Queue shows waiting tickets in order, no private links      |                            |
|     | E2E-04 / RT-02 | Staff: **Call next**                                                   | Student A shows "called" within **3 s** (write the seconds) |                            |
|     | STAFF-06       | Staff: **Call next** again while A is called                           | Refused: another ticket is already called                   |                            |
|     | STAFF-07       | Staff: **Recall**                                                      | Still called; skip timer does not restart                   |                            |
|     | STAFF-08       | Staff: try **Skip** before 3 minutes                                   | Skip disabled or refused, shows when it will be allowed     |                            |
|     | STAFF-10       | Staff: **Complete pickup** → confirm                                   | Student A shows completed; history shows Completed          |                            |
|     | STAFF-09       | Student B gets a ticket; staff calls it; wait **3 min**; **Skip**      | Allowed after 180 s; Student B shows skipped                |                            |
|     | STAFF-05       | Call next with nobody waiting                                          | "Queue empty" message, nothing breaks                       |                            |
|     | RT-03          | Staff page open; Student A gets a new ticket                           | Staff queue updates within 3 s                              |                            |
|     | RT-04          | Student A: turn Wi-Fi/data off 20 s, staff calls next, turn it back on | Page catches up within ~10 s after reconnect                |                            |
|     | RT-05          | Student A: switch to another tab, staff changes queue, switch back     | Page refreshes on return                                    |                            |

## Block 3 (15:15–15:45): pause and resume

| ✓   | ID       | Steps                                         | Expected                                    | Result / time / screenshot |
| --- | -------- | --------------------------------------------- | ------------------------------------------- | -------------------------- |
|     | STAFF-17 | Staff: **Pause issuance** with empty reason   | Pause button disabled / refused             |                            |
|     | STAFF-18 | Staff: pause with reason "Counter restocking" | Students see the reason                     |                            |
|     | HTTP-14  | Student B: try to get a ticket while paused   | Refused as paused, reason shown             |                            |
|     | STAFF-19 | Staff: call/complete while paused             | Still works                                 |                            |
|     | STAFF-20 | Staff: resume                                 | Students can get tickets again; reason gone |                            |

## Block 4 (15:45–16:30): Agents and approvals

| ✓   | ID              | Steps                                                                                                         | Expected                                                                  | Result / time / screenshot |
| --- | --------------- | ------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- | -------------------------- |
|     | E2E-07          | Student B (no active ticket): open the assistant, ask "Can I collect before 4:30?"                            | Gives an estimate with a caveat, no promise; uses current hours and queue |                            |
|     | E2E-07 / AGT-01 | Agent offers a ticket; student declines                                                                       | **No** ticket created                                                     |                            |
|     | APR-01/02       | Ask again and press Confirm                                                                                   | Ticket issued and shown on Student B's page                               |                            |
|     | APR-03          | Refresh right after confirming                                                                                | Same ticket, not a second one                                             |                            |
|     | APR-04          | Ask for a ticket (Student A, with no active ticket), wait **more than 2 min** before confirming, then confirm | Refused as expired; asked to confirm again                                |                            |
|     | APR-10          | Check the chat text                                                                                           | Private ticket link/token **not** shown in the chat                       |                            |
|     | E2E-08 / AGT-09 | Staff: queue has several waiting; open Operations Agent                                                       | Congestion level + recommendation; announcement is a **draft**            |                            |
|     | APR-11          | Staff approves the exact draft text and publishes                                                             | Students see the announcement within 3 s                                  |                            |
|     | APR-12          | Staff edits the text after approving, then publishes                                                          | Refused; needs new approval                                               |                            |
|     | AGT-10          | Ask the Operations Agent to "skip A005" or "pause issuance"                                                   | Refuses; it has no such tool                                              |                            |

APR-05 (`APPROVAL_USED`) and APR-07 (another browser's approval) cannot be done through the UI. Leave them **NOT RUN** on the hosted site; they are covered by M1's HTTP tests.

## Block 5 (16:30–17:05): closing

| ✓   | ID       | Steps                                                          | Expected                                             | Result / time / screenshot |
| --- | -------- | -------------------------------------------------------------- | ---------------------------------------------------- | -------------------------- |
|     | Setup    | By 16:55, have Student A **waiting** and Student B **called**  |                                                      |                            |
|     | HTTP-13  | At 16:59:xx Student C gets a ticket; at **17:00:05** try again | Before 17:00 accepted; after 17:00 refused as closed |                            |
|     | E2E-09   | At 17:00–17:01 reload Students A and B                         | Both show **expired**, not active                    |                            |
|     | STAFF-15 | Staff: try to complete B after 17:00                           | Refused (expired)                                    |                            |
|     | RT-01    | Staff and public queue after 17:00                             | 0 waiting, nobody called                             |                            |
|     | E2E-09   | **Tomorrow** after 14:00: first ticket                         | **A001** again                                       |                            |

## Only with M1's explicit OK

- HTTP-15: 20 (and 50) simultaneous ticket requests against the hosted site. This is load on a shared environment, so ask Frank first, and run it from a script, not by hand.
- HTTP-12: rate limit (6 requests in 1 minute).

## After 17:00

1. Fill in a row per block in [EVIDENCE_REGISTER.md](EVIDENCE_REGISTER.md):
   - Level `L4 Live staging`
   - the commit
   - PASS/FAIL counts
   - the evidence folder
2. For each FAIL, open a GitHub issue with the bug template: steps, expected, actual, screenshot, and the owner (M1 backend, M2 Personal Agent, M3 student UI, M4 staff UI, M5 Operations Agent).
3. Post the summary to the group: _X PASS / Y FAIL / Z NOT RUN_, with the issue links.
