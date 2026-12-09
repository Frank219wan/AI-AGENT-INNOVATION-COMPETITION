# Six-member ownership and handoffs (v3.0)

Member numbers identify people; the M1/M2 feature-branch prefixes are historical and must remain unchanged.

| Member              | GitHub                 | Responsibility                                                                                                              | Primary paths                                                                         | Branch / Issue                     |
| ------------------- | ---------------------- | --------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- | ---------------------------------- |
| M1 Team Leader      | @Frank219wan           | Architecture, backend, migrations/RLS, authorization, queue transactions, approval enforcement, Realtime, final integration | `src/modules/queue`, `src/app/api`, `supabase/migrations`, architecture/database docs | `feature/m2-queue-api` / #3        |
| M2 XIANG JINGZHE    | @june250630            | Personal Collection Agent and shared LLM runtime                                                                            | `src/modules/personal-agent`, `src/lib/llm`, relevant `tests/agent`                   | `feature/m1-personal-agent` / #2   |
| M3 MAOMAO           | @yuanxiaoyu779         | Student frontend and Personal Agent UI                                                                                      | `src/modules/student`, student routes                                                 | `feature/m3-student-ui` / #4       |
| M4 Yasmin-001       | @Yasmin-001            | Staff and admin frontend, Operations dashboard                                                                              | `src/modules/staff`, staff routes                                                     | `feature/m4-staff-ui` / #5         |
| M5 Manar_Hm         | @Gizmo-coding          | Operations Agent and model integration with M2                                                                              | `src/modules/operations-agent`, relevant `tests/agent`                                | `feature/m5-operations-agent` / #6 |
| M6 Rahma Abdessalem | @rahmaabdesslem5-debug | QA, DevOps, test infrastructure, competition materials                                                                      | `.github/workflows`, `tests`, deployment/evidence docs                                | `feature/m6-qa-devops` / #7        |

M1 owns shared contracts and backend integration. GitHub requires zero approving reviews; routine PRs still need passing CI and M1 inspection before coordinated merging. Changes to `src/lib/contracts` or `docs/API_CONTRACT.md` need M1 and the affected module owner to review; M2 also reviews shared LLM/Agent contracts. M1 reviews database migrations, authentication and security, arranging an independent reviewer when M1 is the author. M6 reviews CI/deployment configuration. Agent write permissions and human approval mechanisms need M1 and the relevant Agent owner to review. Sensitive PRs must record a non-author review of the current commit and M1's confirmation before merge. CODEOWNERS requests reviews but does not enforce path-level write permissions or guarantee approval.

## Independent starting tasks

1. M1: review ticket-token design with M2 and rate limiting; implement migrations, RLS, queue services, APIs and authorized Realtime. Do not touch an external database without approval.
2. M2: implement provider abstraction, validated tools and Personal Agent using synthetic mocks; coordinate shared runtime with M5 and backend approval/issuance with M1.
3. M3: build student pages with typed fixtures, then integrate M1's cookie/queue APIs and M2's Agent interface.
4. M4: build role-aware staff/admin pages with typed fixtures, then integrate M1's staff APIs and M5's recommendations.
5. M5: build deterministic metrics, congestion/estimate logic and evaluations; coordinate LLM runtime with M2 and announcement approval with M1/M4.
6. M6: build risk-based test harnesses, synthetic evidence and release preparation; verify team flows after integration, and deploy only after approval.
