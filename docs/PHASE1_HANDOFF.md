# Phase 1 team handoff (ownership v3.0)

PR #8 is the Business Rules v1.1 and API Contract v1.1 gate. PR #9 contains proposed security, rate-limit, environment and LLM-smoke designs; they are not implemented services. PR #1 contains collaboration templates. Check each PR's merge status before assuming its files are on `main`. Issues #2–#7 carry the confirmed owners and branch mapping.

## Common local start

Install Node.js 22 and pnpm 11.25.0. On a fresh clone:

```bash
git fetch origin
git switch --track origin/<assigned-branch>
pnpm install --frozen-lockfile
pnpm dev
```

Read `AGENTS.md`, `docs/BUSINESS_RULES.md`, `docs/API_CONTRACT.md` and your Issue. Use typed synthetic fixtures until the live service is approved and available. For a locally existing branch, run `git switch <assigned-branch>` instead of `--track`.

After reviewed PRs land on `main`, first commit or safely stash local work, then synchronize your own branch:

```bash
git status --short
git fetch origin
git switch <assigned-branch>
git merge origin/main
pnpm install --frozen-lockfile
pnpm check
pnpm format:check
git push origin HEAD
```

Resolve conflicts in your branch and rerun checks. Never reset, rename, delete or force-push another member's branch.

## M1 — Frank219wan

- **Role / Issue / branch:** backend, architecture and integration; #3; `feature/m2-queue-api`.
- **Owned paths:** `src/modules/queue`, `src/app/api`, `supabase/migrations`, architecture/database docs.
- **Deliverables:** migrations/RLS, staff authorization, atomic issuance, queue state machine, approval enforcement, transaction-safe APIs, authorized Realtime.
- **Dependencies:** PR #8 contracts; M2 review of ticket-token and Agent interfaces; approval before external database changes; M3–M5 consumers.
- **Acceptance:** revised B1–B10 and API Contract v1.1; fixed 14:00–17:00 issuance, audited expiration, next-day A001 without carryover, concurrency, replay, authorization and rate limits verified by meaningful tests.
- **Codex:** use the assigned branch; implement backend in small PRs; document contract changes and request affected-owner reviews.

## M2 — june250630

- **Role / Issue / branch:** Personal Agent and shared LLM runtime; #2; `feature/m1-personal-agent`.
- **Owned paths:** `src/modules/personal-agent`, `src/lib/llm`, relevant `tests/agent`.
- **Deliverables:** provider abstraction, validated tools, Personal Agent, human-confirmed issuance flow, synthetic evaluation.
- **Dependencies:** PR #8 contracts; M1's approved issue/approval service; M5 shared runtime needs; paid-API authorization for a live smoke test.
- **Acceptance:** argument validation, tool-result round trip, six-call/30-second limits, failure fallback, closing-time warning/no future reservation, and no model-supplied approval or credential.
- **Codex:** start with mocks/read-only tools and `pnpm smoke:llm`; do not claim live compatibility from offline results; coordinate runtime with M5.

## M3 — yuanxiaoyu779

- **Role / Issue / branch:** student frontend; #4; `feature/m3-student-ui`.
- **Owned paths:** `src/modules/student` and student-facing routes.
- **Deliverables:** mobile ticket, status, recovery, cancellation, Realtime and Personal Agent UI.
- **Dependencies:** PR #8 contracts; M1 cookie/queue APIs and M2 Agent interface; use typed mocks first.
- **Acceptance:** accessible alert at `peopleAhead <= 3`, zero means next, 10-second disconnected polling, expired as terminal with next-day reissue guidance, recovery/error states, UI screenshots/tests.
- **Codex:** keep browser credentials out of JSON; request review when shared interfaces change.

## M4 — Yasmin-001

- **Role / Issue / branch:** staff/admin frontend; #5; `feature/m4-staff-ui`.
- **Owned paths:** `src/modules/staff` and staff-facing routes.
- **Deliverables:** login, queue dashboard, call/recall/skip/complete, settings, announcement approval, Operations dashboard.
- **Dependencies:** PR #8 contracts; M1 Auth/queue/approval APIs and M5 recommendation payloads; use mocks first.
- **Acceptance:** role-aware controls/errors, 180-second skip guard before closing, expired tickets excluded from controls, read-only 14:00–17:00 hours, exact-text approval, accessible UI and screenshots/tests.
- **Codex:** treat server authorization as authoritative; do not add privileged client writes.

## M5 — Gizmo-coding

- **Role / Issue / branch:** Operations Agent; #6; `feature/m5-operations-agent`.
- **Owned paths:** `src/modules/operations-agent` and relevant `tests/agent`.
- **Deliverables:** aggregate metrics, congestion, wait estimates, recommendations, announcement draft tool, evaluations.
- **Dependencies:** M1 metrics/approval services; M2 shared LLM runtime; M4 dashboard/approval UI.
- **Acceptance:** latest 20 valid same-day durations, labelled fallback, frozen thresholds/10-minute cooldown, remaining operating-time and unserved-risk estimates, distinct expired metrics, and staff approval before publication.
- **Codex:** keep decisions deterministic; use synthetic data and coordinate provider/tool changes with M2.

## M6 — rahmaabdesslem5-debug

- **Role / Issue / branch:** QA, DevOps and materials; #7; `feature/m6-qa-devops`.
- **Owned paths:** `.github/workflows`, `tests` infrastructure, deployment/evidence docs.
- **Deliverables:** unit/integration/E2E/Agent harnesses, concurrency/security tests, synthetic data, staging plan, English evidence.
- **Dependencies:** M1 API/RLS, M2–M5 flows, approval before staging/deployment or external database changes.
- **Acceptance:** reproducible 20/50 concurrent issue tests, 500/day and 100-waiting limits, replay/rotation/rate-limit tests, deterministic 13:59:59/14:00/16:59:59/17:00 expiration and completion-race tests, and honest CI evidence.
- **Codex:** test behavior rather than mirrored fixtures; keep data synthetic; record actual commands/results.
