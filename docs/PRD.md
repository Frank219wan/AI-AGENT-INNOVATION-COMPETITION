# ParcelFlow AI product requirements

## Source and priority

This is the development baseline from the 8 December 2026 bilingual competition plan (v2), reconciled with the original queue PRD (MVP v1.0) and the XMUM 2026 handbook. The team leader has frozen the competition prototype's B1–B10 rules in [BUSINESS_RULES.md](BUSINESS_RULES.md); that policy controls implementation where earlier source documents left choices open. The P0/P1 labels and internal dates are team proposals, not official competition rules. The handbook requires English slides and a functional AI Agent/MVP with access details by 16 December 2026; an English Word proposal is optional. The team has six members, within the handbook limit. Do not use personal, non-public, or confidential information in the competition project or demo.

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

## Frozen competition rules

| ID  | Development decision                                                                                                                                                                    |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| B1  | Remote anonymous issuance; one active ticket per browser; closed/paused blocks new tickets.                                                                                             |
| B2  | `Asia/Kuala_Lumpur`, local-midnight day, configurable demo hours defaulting to 10:00–18:00, one station/counter, FIFO, daily `A001` numbering; drain old queue before new-day issuance. |
| B3  | Only waiting → called/cancelled and called → called/completed/skipped; 180-second staff-controlled no-show; skipped customers take a new ticket.                                        |
| B4  | Staff keep manual parcel verification; no personal or tracking data; synthetic demo only.                                                                                               |
| B5  | No paper-ticket synchronization; staff may assist through isolated digital sessions.                                                                                                    |
| B6  | Distributed limits of 5 issuance/minute/browser, 120/minute/station, 10 Agent requests/minute/browser; 20 concurrent issues required and 50 extended.                                   |
| B7  | Server-generated cookie credential and private token, digest-only storage, 30-day cookie, same-browser recovery and private-link fallback.                                              |
| B8  | `peopleAhead` counts earlier waiting tickets only; alert at ≤3; 3-second staging target, 10-second disconnected polling.                                                                |
| B9  | Staff/Manager roles; exact, server-created, single-use, 120-second human approval for Agent ticket issue and announcement publish.                                                      |
| B10 | Configurable LLM provider/model; six tool calls and 30 seconds maximum; deterministic labelled wait estimate and congestion thresholds; queue survives LLM outage.                      |

These are development decisions for the competition prototype, not approved real-station operating rules. Before a production pilot, obtain station permission and revisit operational policy, personal-data handling, verification, abuse controls, and capacity. The digest-only idempotent token replay design still needs M1/M2 security review; it is a technical dependency, not an open B1–B10 business decision.
