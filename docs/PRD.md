# ParcelFlow AI product requirements

## Source and priority

This is the development baseline from the 8 December 2026 bilingual competition plan (v2), reconciled with the original queue PRD (MVP v1.0) and the XMUM 2026 handbook. The P0/P1 labels and internal dates are team proposals, not official competition rules. The handbook requires English slides and a functional AI Agent/MVP with access details by 16 December 2026; an English Word proposal is optional. The team has six members, within the handbook limit. Do not use personal, non-public, or confidential information in the competition project or demo.

## P0 product scope

1. Student mobile web: QR/link access, station status, atomic ticket issue, same-browser active ticket recovery, live status/current call/people ahead, cancellation before call, in-page approaching-turn alert, reconnect refetch.
2. Staff/admin: Supabase Auth login, staff roles, waiting/current/completed views, call next, recall, skip, complete, issuance pause/resume with reason, basic station hours and policies, staff access, action audit.
3. Personal Collection Agent: reads queue/hours, estimates wait with provenance and uncertainty, considers user-supplied availability, proposes a plan, and issues a ticket only after explicit user approval. It reports the actual tool result.
4. Queue Operations Agent: reads aggregate metrics, uses a deterministic congestion trigger, proposes interventions and announcement text, and publishes only after staff approval. Staff control calls, pause, and policy.
5. Reliability/security: one station/shared queue; server-side state validation; atomic daily numbering and idempotent retries; least privilege and RLS; unguessable ticket token; public aggregate data only; recovery after refresh/reconnect; queue works during LLM outage.

## P1 and deferred

P1: daily aggregate report, better wait estimate, richer dashboard, optional multilingual interaction. Deferred: SMS/background push, OCR, courier integration, future reservations, multi-station/multi-counter, payments, custom model training, precise AI prediction. A ticket does not prove parcel readiness.

## Dependencies

- Ticket and staff UI depend on shared contracts and mock fixtures first, then transactional queue APIs.
- Realtime depends on authorized read models and versioned refetch, not on raw ticket table publication.
- Agents depend on validated read/write tools; Personal Agent needs issuance; Operations Agent needs metrics, congestion policy, and announcement approval.
- Acceptance E2E depends on seeded synthetic data, Supabase RLS, and stable API behavior.

## Open business decisions (must be resolved by product/station owner)

| ID  | Decision                                                                                 | Impact                                                          |
| --- | ---------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| B1  | Is remote issuance allowed, and what proves arrival/eligibility?                         | Abuse controls and station settings                             |
| B2  | What is the station timezone, operating-day cutoff, hours, and behavior across midnight? | Daily numbering and issue eligibility                           |
| B3  | Exact no-show timeout and skipped-ticket rejoin/reinstatement policy?                    | State machine and customer copy                                 |
| B4  | What is the normal parcel/collector verification process?                                | Staff completion workflow; never store tracking data by default |
| B5  | Is paper-ticket coexistence required?                                                    | Number allocation and operations                                |
| B6  | Expected daily/peak volume and rate-limit thresholds?                                    | Capacity and abuse tests                                        |
| B7  | How is same-browser credential generated, stored, rotated, and recovered after loss?     | One-active-ticket enforcement                                   |
| B8  | What approach-turn threshold should trigger the in-page alert?                           | Student UX                                                      |
| B9  | Who may edit station settings and publish announcements, and how is approval recorded?   | Roles and tool authorization                                    |
| B10 | Which LLM provider/model and fallback estimate policy are acceptable?                    | Cost, transparency, Agent behavior                              |

Until these are decided, interfaces may represent the options, but backend policy must not assert a final operational answer.
