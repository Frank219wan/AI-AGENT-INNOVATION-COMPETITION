# Codex working rules for ParcelFlow AI

Read `docs/PRD.md`, `docs/ARCHITECTURE.md`, `docs/API_CONTRACT.md`, `docs/DATABASE_SCHEMA.md`, and `docs/TEAM_RESPONSIBILITIES.md` before changing shared interfaces. Follow the named ownership boundaries. Ask the relevant owner for review when crossing one.

## Scope

- One station and one shared queue. Keep the conventional queue usable when an LLM fails.
- The server and database own queue truth. Clients and LLMs cannot mutate ticket rows directly.
- Treat unresolved rules in `docs/PRD.md` as unresolved. Do not silently choose a no-show/rejoin, remote issuance, identity, or operating-day policy.
- Use synthetic data only. No personal, non-public, or confidential competition material in code, fixtures, prompts, logs, or demos.
- Do not deploy to production or modify an external database without explicit approval.

## Interfaces and changes

- Change Zod schemas in `src/lib/contracts` and `docs/API_CONTRACT.md` together. Include a migration note for breaking changes.
- Staff action and ticket issuance need transaction-safe backend implementations, idempotency, authorization, and event logs before UI integration.
- Agent writes require a fresh human approval tied to the exact action payload. Never allow an LLM to forge approval or use a service-role key.
- Preserve the error envelope and HTTP semantics in `docs/API_CONTRACT.md`.
- Use feature branches and PRs; avoid unrelated edits in another member's module.

## Verification

Run lint, typecheck, formatting, relevant tests, and build. State exactly which checks ran. Add tests for behavior with risk: concurrency, permissions, idempotency, reconnect, and Agent write approval. A passing contract fixture test does not prove queue behavior.
