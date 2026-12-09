# M2 Personal Agent handoff

This module is a synthetic first-stage implementation. `consultPersonalAgent` reads a queue summary, fixed station hours, and a labelled wait estimate through `PersonalReadTools`. It returns deterministic warnings, an estimated call time, a fitting availability window, and at most an `issue_ticket` proposal. No ticket is issued by consultation.

The caller may pass a configured `LlmProvider` and model for optional explanation. Availability windows are matched locally and are not sent to the model. The shared runtime in `src/lib/llm` validates tool arguments, returns real tool results to the model, and enforces six calls and 30 seconds. The OpenAI-compatible adapter requires a server-side key, HTTPS endpoint, and explicit model selection. The offline synthetic tests do not establish live provider compatibility.

The proposal contains only `{ stationId }`, creation and expiry times, and a confirmation requirement. `submitConfirmedProposal` rejects a missing/expired confirmation and delegates to an injected `ApprovedIssueService`. M1 must implement that service with a server-created, exact-action, actor-bound, single-use approval consumed atomically with issuance. It must keep the cookie, idempotency key, approval handle, private token, and service credentials outside model messages. This module supplies no mock or live write executor; M3 should show the exact action to the user and invoke the approved server flow when M1 releases it.

`createMockPersonalReadTools` provides read-only synthetic queue data and a clearly labelled assumed two-minute service duration. It does not connect to Supabase or any external service. Replace it with authoritative reads during integration; retain the deterministic guards because model text must never determine whether issuance is allowed. The client should refresh the queue before confirmation, and M1's server remains authoritative for hours, active-ticket limits, approval, and issuance.

## Synthetic evaluation

Run `pnpm test:agent`. The test file covers 12 table-driven planning cases: open and available, before opening, at opening, at closing, paused, closed, stale queue, stale estimate, closing risk, no fitting availability, next-day availability, and no ticket intent. Additional cases cover provider outage, confirmation rejection/expiry, validated tool-result round trip, malformed approval-bearing arguments, the six-call limit, and timeout. The tests are synthetic and do not prove live HTTP, database, rate-limit, or provider behavior.
