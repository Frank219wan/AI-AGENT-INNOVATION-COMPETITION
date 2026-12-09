# Phase 1 integration handoff

**Status:** proposed technical handoff dependent on Business Rules v1.0 in PR #8. This document does not change the six owners or expand P0 scope. PR #8 is the contract gate; PR #1 adds collaboration templates separately. Until PR #8 is reviewed and merged, independent synthetic mock work may proceed, but live integrations must not claim the v1.0 contracts are on `main`.

## Corrections to existing Issues

| Issue                                                                                             | Outdated or incomplete statement                                      | Correct v1.0 handoff                                                                                                                                                                                                                              |
| ------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [#2 M1 Personal Agent](https://github.com/Frank219wan/AI-AGENT-INNOVATION-COMPETITION/issues/2)   | “B7 and B10 remain unresolved.”                                       | B7/B10 policy is frozen. M1/M2 still review token replay and bootstrap design; provider/model needs a paid-authorized live smoke test. Tool arguments cannot carry approval or browser credential.                                                |
| [#3 M2 Backend](https://github.com/Frank219wan/AI-AGENT-INNOVATION-COMPETITION/issues/3)          | “B2, B3, and B7 must be resolved.”                                    | Implement frozen local-midnight/FIFO/180-second lifecycle. Review [TICKET_TOKEN_SECURITY.md](TICKET_TOKEN_SECURITY.md) and [RATE_LIMITING.md](RATE_LIMITING.md) before migration; no external database change without approval.                   |
| [#4 M3 Student UI](https://github.com/Frank219wan/AI-AGENT-INNOVATION-COMPETITION/issues/4)       | B7 credential policy and B8 alert threshold appear open.              | Browser credential is server-issued in a cookie; never send it in JSON. Alert at `peopleAhead <= 3`; zero means next, not called. Refetch on Realtime events and poll every 10 seconds while disconnected.                                        |
| [#5 M4 Staff UI](https://github.com/Frank219wan/AI-AGENT-INNOVATION-COMPETITION/issues/5)         | B3/B9 decisions appear open.                                          | Skip only after 180 seconds from initial call; recall does not reset timer. Staff/Manager may approve exact announcement text; Manager alone edits station name/hours and staff access.                                                           |
| [#6 M5 Operations Agent](https://github.com/Frank219wan/AI-AGENT-INNOVATION-COMPETITION/issues/6) | B9/B10 decisions appear open.                                         | Use latest 20 valid same-day durations, median from five or labelled two-minute fallback; exact congestion bands and 10-minute cooldown. Dashboard-active monitoring only. Publication uses server-created staff approval.                        |
| [#7 M6 QA/DevOps](https://github.com/Frank219wan/AI-AGENT-INNOVATION-COMPETITION/issues/7)        | Test plan names 20 concurrent requests but omits v1.0 boundary tests. | Keep 20 as required and add the approved 50-request extension, 500/day synthetic volume, 100 peak waiting, rate limits, old-day drain, token replay/rotation, and six-call/30-second Agent limits. Do not claim CI unit checks prove these flows. |

These are proposed corrections to the existing Issue descriptions. They do not alter the Issues or assign unknown GitHub accounts. The owner of each Issue should update the body or link this handoff after PR #8 is accepted.

## Exact starting steps

All members need Node.js 22 and pnpm 11.25.0. On a fresh clone, run `git fetch origin`, `git switch --track origin/<your-branch>`, and `pnpm install --frozen-lockfile`. If the branch already exists locally, use `git switch <your-branch>`. Keep the unmerged member work intact. After PR #8 lands on `main`, synchronize as follows from each member's own branch:

```bash
git fetch origin
git switch <your-branch>
git merge origin/main
pnpm install --frozen-lockfile
pnpm check
pnpm format:check
git push origin HEAD
```

Resolve conflicts in your branch and rerun checks; do not reset a shared branch or force push. If PR #1 or another PR merges before PR #8, PR #8 must update against the new `main` and repeat CI/review. Each feature branch then merges the resulting `origin/main` once. M1/M2 review shared contracts, M2 reviews migrations, M6 reviews CI/deployment changes.

| Member and branch                | First independent work                                                                                                  | Handoff dependency                                                                                                   |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| M1 `feature/m1-personal-agent`   | Use synthetic read-only tools and provider abstraction; run offline LLM smoke harness; draft approval executor boundary | M2 security review/token design and approved live API before ticket write; paid authorization before live model test |
| M2 `feature/m2-queue-api`        | Review token/replay and PostgreSQL limiter designs; draft migrations, RLS, and transaction tests locally                | PR #8 contract merge; external development database approval before applying migrations                              |
| M3 `feature/m3-student-ui`       | Build fixture-backed mobile pages, alert, recovery and confirm UI                                                       | M2 cookie bootstrap/queue API and M1 approval interface; use v1.0 contract after merge                               |
| M4 `feature/m4-staff-ui`         | Build fixture-backed role-aware dashboard, settings and approval UI                                                     | M2 staff API/auth and M5 recommendation payload; skip timer and setting permissions are frozen                       |
| M5 `feature/m5-operations-agent` | Implement deterministic metric/estimate/threshold functions and synthetic evaluations                                   | M2 aggregate metrics/announcement service, M4 staff approval UI; no guaranteed background monitor                    |
| M6 `feature/m6-qa-devops`        | Build synthetic fixtures and risk-based concurrency/security/E2E plans; collect evidence                                | M2 live transaction/RLS API and M3–M5 flows; staging/deployment require separate approval                            |

Use [API_CONTRACT.md](API_CONTRACT.md), [BUSINESS_RULES.md](BUSINESS_RULES.md), [TICKET_TOKEN_SECURITY.md](TICKET_TOKEN_SECURITY.md), and [RATE_LIMITING.md](RATE_LIMITING.md) as the review package. Token and rate designs remain proposed until M1/M2 sign off. Ordinary queue functionality must stay independent of model availability.
