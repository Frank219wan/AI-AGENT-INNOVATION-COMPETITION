# ParcelFlow AI architecture

## Components and boundaries

```text
Student UI ─┐
Staff UI ───┼─> Next.js route handlers / server services ─> Supabase PostgreSQL
Agent UI ───┘                 │                         └─> Auth / authorized Realtime
                            └─> LLM provider adapter ─> validated Agent tools ─> same services
```

`src/app` owns routing and thin HTTP adapters. `src/modules/queue` owns server queue logic; `student` and `staff` own presentation; `personal-agent` and `operations-agent` own prompts, orchestration, and evaluations. `src/lib/contracts` holds runtime Zod schemas and inferred TypeScript types. `src/lib/llm/provider.ts` defines the provider-neutral tool-calling interface. `src/lib/mocks` holds synthetic fixtures. `supabase/migrations` is the sole schema-change location. No LLM receives database credentials.

## Decisions

- Single station and shared FIFO queue for MVP. The single active called ticket invariant assumes one counter, pending B2/B3 confirmation.
- State changes are server commands, not direct client table updates. Database functions/transactions lock station/day or a serializable counter row and validate expected versions.
- Issue number allocation and ticket insert are one transaction. A unique `(station_id, operating_date, sequence_number)` constraint is the final duplicate guard. Same idempotency key returns the original result.
- `peopleAhead` is a server projection: count active waiting tickets with earlier queue sequence, adjusted only through committed state. Never subtract displayed numbers.
- Realtime carries a public summary/version or authorized ticket update; the browser refetches the API on connection, reconnection, visibility return, or version gap. Avoid broadcasting token, credential, user identity, or raw ticket records publicly.
- Anonymous ticket access uses an unguessable bearer token; store only a digest at rest. Same-browser recovery uses a separate opaque credential in a secure cookie. Precise token/credential lifecycle is B7.
- Supabase Auth identifies staff. Server checks active membership and role for every staff command. RLS is defense in depth; service-role credentials are server-only.
- Provider adapter accepts structured tool definitions and returns normalized tool calls. All tool arguments pass Zod validation and authorization. Write tools require an approval record bound to action digest, actor, expiry, and single use.
- LLM outage or malformed output surfaces a typed upstream error for Agent workflows while ordinary queue routes remain available.

## Queue state machine

| From    | Command   | To        | Guard                                        |
| ------- | --------- | --------- | -------------------------------------------- |
| waiting | cancel    | cancelled | Owner token, before call                     |
| waiting | call next | called    | Staff, head of queue, no other called ticket |
| called  | recall    | called    | Staff, same ticket, audit event              |
| called  | skip      | skipped   | Staff, no-show rule B3 satisfied             |
| called  | complete  | completed | Staff, normal parcel verification            |

No other transition is allowed in P0. Rejoining a skipped ticket is **not defined**. Pause blocks issuance only; current holders can read status and staff can progress tickets. Every accepted state-changing command writes an audit event in the same transaction. Concurrent commands against stale `expectedVersion` return conflict; no double-call.

## Module dependency order

Contracts + fixtures → schema/RLS/transactions → API routes → UIs and Agent tools → authorized Realtime → integration/E2E/evaluation. UIs and Agent reasoning can proceed against fixtures while the backend is built.
