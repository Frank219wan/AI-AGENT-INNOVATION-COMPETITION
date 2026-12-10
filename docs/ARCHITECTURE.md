# ParcelFlow AI architecture

## Components and boundaries

```text
Student UI ─┐
Staff UI ───┼─> Next.js route handlers / server services ─> Supabase PostgreSQL
Agent UI ───┘                 │                         └─> Auth / authorized Realtime
                            └─> LLM provider adapter ─> validated Agent tools ─> same services
```

`src/app` owns routing and thin HTTP adapters. M1 owns `src/modules/queue`, backend routes, migrations/RLS and integration; M3/M4 own `student`/`staff` presentation; M2/M5 own `personal-agent`/`operations-agent` respectively. `src/lib/contracts` holds runtime Zod schemas and inferred TypeScript types. `src/lib/business-rules.ts` holds frozen policy constants and configurable station defaults; [BUSINESS_RULES.md](BUSINESS_RULES.md) is authoritative. M2 owns the shared provider-neutral `src/lib/llm` runtime and coordinates model integration with M5. `src/lib/mocks` holds synthetic fixtures. `supabase/migrations` is the sole schema-change location. No LLM receives database credentials.

## Decisions

- One station, one counter, and one shared FIFO queue are fixed for the competition MVP. The `called` invariant spans all operating dates.
- State changes are server commands, not direct client table updates. Database functions/transactions lock station/day or a serializable counter row and validate expected versions.
- The operating date changes at `Asia/Kuala_Lumpur` local midnight; timestamps are UTC. Daily 14:00–17:00 hours are fixed; issuance is allowed only inside this window. At 17:00 unfinished waiting/called tickets expire transactionally with audit events. No active queue carries over or blocks the next day. Issue number allocation and ticket insert are one transaction; the number is `A` plus at least three digits, restarting at `A001` each day and expanding beyond 999. A unique `(station_id, operating_date, sequence_number)` constraint is the final duplicate guard.
- A browser credential has at most one active waiting/called ticket; expiration releases this restriction. Same idempotency key returns the original ticket's current state, including expired, and usable access without making another ticket. The digest-only replay design requires M1/M2 security review before implementation.
- `peopleAhead` is a server projection counting only earlier active `waiting` tickets, excluding a currently called ticket. Zero means next, not called. Never subtract displayed numbers.
- Expiration increments the station version and emits the same authorized refetch hint. Realtime carries a public summary/version or authorized ticket update; the browser refetches the API on connection, reconnection, visibility return, or version gap. While disconnected, the visible ticket page polls every 10 seconds; staging update target is 3 seconds. Avoid broadcasting token, credential, user identity, or raw ticket records publicly.
- The server generates high-entropy credential/token values. A 30-day `HttpOnly`, `SameSite`, production-`Secure` cookie supports same-browser recovery; a private token link supports cookie-loss access. Store only digests. Apply CSRF, `no-store`, no-referrer, and safe-logging protections.
- Supabase Auth identifies staff. Server checks active membership and role for every staff command. RLS is defense in depth; service-role credentials are server-only.
- Provider adapter accepts structured tool definitions and returns normalized tool calls. All tool arguments pass Zod validation and authorization. The LLM cannot provide approval or browser credential fields. The server binds approval to actor, exact action/parameters, a 120-second expiry, and single use; it consumes approval atomically with the write. Agent execution is capped at six tool calls and 30 seconds per request.
- LLM outage or malformed output surfaces a typed upstream error for Agent workflows while ordinary queue routes remain available.
- Distributed server-side limits are 5 issue requests/minute/browser, 120/minute/station, and 10 Agent requests/minute/browser. No process-local enforcement. Operations Agent uses deterministic congestion thresholds and a 10-minute analysis cooldown while the dashboard is active.

## Queue state machine

| From    | Command   | To        | Guard                                           |
| ------- | --------- | --------- | ----------------------------------------------- |
| waiting | cancel    | cancelled | Owner token/cookie, before call                 |
| waiting | call next | called    | Staff, head of queue, no other called ticket    |
| called  | recall    | called    | Staff; preserve initial call time and timer     |
| called  | skip      | skipped   | Staff; at least 180 seconds after first call    |
| called  | complete  | completed | Staff, normal parcel verification, before close |
| waiting | expire    | expired   | Backend, at local 17:00, one audit event        |
| called  | expire    | expired   | Backend, at local 17:00, one audit event        |

No other transition is allowed in P0. Expired tickets cannot be recalled, called, completed or restored. No automatic skip, called-ticket cancellation, or terminal-state restoration. Skipped and expired customers obtain a new ticket through normal issuance in a valid operating period. Pause blocks issuance only; current holders can read status and staff can progress tickets before closing. Every accepted state-changing command writes an audit event in the same transaction. Concurrent commands against stale `expectedVersion` return conflict; no double-call.

## Module dependency order

Contracts + fixtures → schema/RLS/transactions → API routes → UIs and Agent tools → authorized Realtime → integration/E2E/evaluation. UIs and Agent reasoning can proceed against fixtures while the backend is built.
