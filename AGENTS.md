# Codex working rules for ParcelFlow AI

Read `docs/BUSINESS_RULES.md`, `docs/PRD.md`, `docs/ARCHITECTURE.md`, `docs/API_CONTRACT.md`, `docs/DATABASE_SCHEMA.md`, and `docs/TEAM_RESPONSIBILITIES.md` before changing shared interfaces. `docs/BUSINESS_RULES.md` is authoritative for the competition prototype. Follow the v3.0 ownership boundaries in `docs/TEAM_RESPONSIBILITIES.md`: M1 owns backend/database/integration, M2 Personal Agent/shared LLM, M3 student UI, M4 staff UI, M5 Operations Agent, and M6 QA/DevOps. M1 uses the historical `feature/m2-queue-api` branch and M2 uses `feature/m1-personal-agent`. Ask the relevant owner for review when crossing one.

## Scope

- One station and one shared queue. Keep the conventional queue usable when an LLM fails.
- The server and database own queue truth. Clients and LLMs cannot mutate ticket rows directly.
- Implement frozen B1–B10 rules from `docs/BUSINESS_RULES.md` and typed values from `src/lib/business-rules.ts`. Changes to fixed invariants require a policy PR and M1/M2 review. The rules do not authorize a real-station pilot.
- Use synthetic data only. No personal, non-public, or confidential competition material in code, fixtures, prompts, logs, or demos.
- Do not deploy to production or modify an external database without explicit approval.

## Interfaces and changes

- Change Zod schemas in `src/lib/contracts` and `docs/API_CONTRACT.md` together. Include a migration note for breaking changes. M1 and the affected module owner review shared contracts; M2 also reviews shared LLM/Agent contracts. M1 reviews migrations; M6 reviews CI/deployment.
- Do not accept browser credentials from issue-ticket JSON or approval records from LLM tool arguments. The server creates both and validates human approval against the exact action.
- Staff action and ticket issuance need transaction-safe backend implementations, idempotency, authorization, and event logs before UI integration.
- Agent writes require a fresh human approval tied to the exact action payload. Never allow an LLM to forge approval or use a service-role key.
- Preserve the error envelope and HTTP semantics in `docs/API_CONTRACT.md`.
- Use feature branches and PRs; avoid unrelated edits in another member's module.
- Commit and push progress on your assigned branch, open a PR when ready, and inform M1 for integration. GitHub requires zero approving reviews, but every PR still needs passing CI and M1 integration coordination. Routine changes may merge after M1 inspection. Database migrations, authentication, token/security, transaction consistency, shared API contracts, Agent write permissions and human approval mechanisms need independent review by a relevant teammate other than the author. Record the reviewer, reviewed commit SHA, findings and resolution in the PR; changes after review require renewed inspection. M1 verifies this evidence before merging. Never push directly to `main` or merge without M1 coordination. GitHub's review setting does not change application-level human approval requirements.

## Verification

Run lint, typecheck, formatting, relevant tests, and build. State exactly which checks ran. Add tests for behavior with risk: concurrency, permissions, idempotency, reconnect, and Agent write approval. A passing contract fixture test does not prove queue behavior.
