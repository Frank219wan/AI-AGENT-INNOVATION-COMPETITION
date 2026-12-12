# ParcelFlow AI

Foundation for a six-person hackathon prototype: one parcel station, one shared queue, a student collection agent, and a staff operations agent. Business Rules v1.1 fixes daily operation at 14:00–17:00 Asia/Kuala_Lumpur and expires unfinished tickets at closing. The Phase 1A backend branch adds versioned SQL migrations, a browser-session bootstrap, read adapters, and isolated atomic-issuance/token primitives. Live issuance remains blocked pending M1/M2 security review; staff actions, Supabase Auth integration, Realtime and Agent behavior are **not implemented**.

## Live demo

Production (Vercel, Singapore): **https://parcelflow-ai.vercel.app** — `/` landing page, `/student` student space, `/staff` staff console, `/api/health` health check.
The older address https://ai-agent-innovation-competition.vercel.app still serves the same deployment, but use the new one in submissions, demos and tests. Browser-session cookies are host-only, so a ticket taken on one address is not recovered on the other.

## Start locally

1. Install Node.js 22 and pnpm 11.25.0, then run `pnpm install --frozen-lockfile`.
2. Copy `.env.example` to `.env.local`. Keep credentials local. The starter page and contract tests need no Supabase or LLM credentials.
3. Run `pnpm dev`, then open `http://localhost:3000` and `http://localhost:3000/api/health`.
4. Run `pnpm lint`, `pnpm typecheck`, `pnpm format:check`, `pnpm test`, and `pnpm build` before a PR.

`pnpm test:e2e` is reserved for browser scenarios after the UI is built. The empty integration, Agent, and E2E directories are explicit work slots, not evidence of coverage.

## Read before coding

- [Product requirements](docs/PRD.md) and [acceptance criteria](docs/ACCEPTANCE_CRITERIA.md)
- [Frozen competition business rules](docs/BUSINESS_RULES.md) and [typed policy defaults](src/lib/business-rules.ts)
- [Architecture](docs/ARCHITECTURE.md), [API contract](docs/API_CONTRACT.md), and [database schema](docs/DATABASE_SCHEMA.md)
- [Team ownership](docs/TEAM_RESPONSIBILITIES.md), [development plan](docs/DEVELOPMENT_PLAN.md), and [Codex instructions](AGENTS.md)
- [Phase 1 handoff](docs/PHASE1_HANDOFF.md), [Phase 1A backend handoff](docs/PHASE1A_BACKEND_HANDOFF.md), [ticket token design](docs/TICKET_TOKEN_SECURITY.md), [rate limiting design](docs/RATE_LIMITING.md), [environment checklist](docs/ENVIRONMENT_READINESS.md), and [LLM smoke test](docs/LLM_SMOKE_TEST.md)

The source documents are in the repository root. The competition handbook governs submission requirements; the newer bilingual plan proposes the competition MVP; the original PRD provides queue requirements. The team leader's B1–B10 development decisions are frozen in `docs/BUSINESS_RULES.md`. They apply to the competition prototype only; a real station must approve its own operating policy before a pilot.

## Mock integration

`src/lib/mocks/fixtures.ts` contains synthetic, schema-checked examples; `src/lib/mocks/client.ts` offers a typed in-process mock read API. Frontend and Agent developers can use it without a database. `PARCELFLOW_MOCK_API` is reserved for local development and must never enable mock writes in production. No public mock HTTP route is implemented yet.

## Git workflow

Use the existing branches in [team ownership](docs/TEAM_RESPONSIBILITIES.md): M1 `feature/m2-queue-api`, M2 `feature/m1-personal-agent`, and M3–M6 their matching prefixes. The first two prefixes are historical. PRs should identify the owner, linked acceptance criterion, changed contract, test evidence, and any unresolved rule. Shared contracts require M1 and the affected module owner review; M2 also reviews LLM/Agent contracts. M1 owns database migrations; M6 reviews CI/deployment. Never commit `.env.local`, real parcel records, API keys, or personal information.

No deployment or external database change is part of this initialization.
