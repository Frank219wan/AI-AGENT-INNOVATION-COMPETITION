# Development and collaboration plan

## Sequence

| Date (2026) | Team target and exit evidence                                                                                                                 |
| ----------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| 9–10 Dec    | Freeze contracts, build transaction-safe queue API, mock-backed UIs and Agent runtimes in parallel. PRs demonstrate typed integration points. |
| 11–12 Dec   | Connect live tools, Realtime, approval paths and synthetic staging flow after team review.                                                    |
| 13 Dec      | Run concurrency, permission, recovery, Agent evaluation and failure tests. Cut P1 if P0 is unstable.                                          |
| 14 Dec      | Fix defects, prepare English slides, record actual test evidence, rehearse 10-minute demo and 5-minute Q&A.                                   |
| 15 Dec      | Freeze and team-review MVP, access details and submission.                                                                                    |
| 16 Dec      | Official submission deadline. Submission cannot be amended afterward.                                                                         |

The date targets before 16 December come from the team plan, not the handbook. Do not treat them as proof of progress.

## Branches and PRs

Use the existing branches in [team ownership](TEAM_RESPONSIBILITIES.md): M1 uses `feature/m2-queue-api`, M2 uses `feature/m1-personal-agent`, and M3–M6 use matching prefixes. Do not rename or reset them; use `fix/<topic>` for focused fixes. Commit and push progress to your own feature branch; open a small PR when the feature is ready and tell M1 when it is ready for integration. Include scope/owner, contract changes, actual test command/output, screenshots when UI changes, and unresolved decisions. GitHub requires zero approving reviews, but every PR still requires passing CI, a current branch and resolved review conversations; M1 coordinates code inspection and merging. Routine feature, frontend, Prompt and documentation changes may merge after M1 inspection. Database migrations, authentication, token/security, transaction consistency, shared API contracts, Agent write permissions and human approval mechanisms require independent review by a relevant teammate other than the author. Record the reviewer, reviewed commit SHA, findings and resolution in the PR; changes after review require renewed inspection. M1 verifies this evidence before merging. M1 and the affected module owner review shared contracts, M2 also reviews shared LLM/Agent contracts, and M6 reviews CI/deployment. Do not push directly to `main`, merge without M1 coordination, or force-push `main`. GitHub's review count does not remove application-level approval requirements.

## Testing structure

- `tests/unit`: state projection, validation, deterministic thresholds, estimate calculations.
- `tests/integration`: PostgreSQL transactions, RLS, authorization, idempotency, concurrent issue/call, API envelopes.
- `tests/e2e`: student/staff flows, browser recovery, reconnect, approval, no-LLM fallback.
- `tests/agent`: scripted synthetic prompts, tool-call validation, refusal/approval, uncertainty, provider outage.

Current CI checks lint, types, formatting, unit/available Vitest tests, and build. Add database-backed integration and browser E2E jobs only when deterministic test infrastructure exists. No production secrets in CI. M6 records staging environment, test data provenance, and release checklist.

## Demo and approval

Demo path: student constraint → Agent plan → explicit ticket confirmation → live staff call → congestion recommendation → staff-approved announcement → test evidence. All data must be fictional. Human confirmation is mandatory for Agent ticket issuance and public announcement. Staff alone control call, skip, complete, pause, and policy changes. The frozen B1–B10 rules govern the competition prototype; a real station pilot requires permission and a separate operational-policy review.
