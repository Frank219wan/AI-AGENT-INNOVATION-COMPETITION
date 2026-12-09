# Six-member ownership and handoffs

| Member                   | Owns                                                                                                                | Main directories                                                        | Handoff                                                     |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- | ----------------------------------------------------------- |
| 1. Lead / Personal Agent | Architecture, provider abstraction, tool schemas, personal planning and confirmed issue flow; interface review      | `src/modules/personal-agent`, shared contract review, architecture docs | Uses Member 2 services; gives Member 3 Agent UI contract    |
| 2. Backend               | PostgreSQL migrations/RLS, transactions, queue state machine, staff auth, HTTP services, fixtures                   | `src/modules/queue`, `supabase/migrations`, route handlers, schema docs | Supplies working endpoints and seed fixtures to Members 3–5 |
| 3. Student frontend      | Mobile ticketing, recovery, status, cancellation, alerts, personal Agent UI                                         | `src/modules/student`, student routes                                   | Starts with typed mocks; swaps in backend client            |
| 4. Staff/admin frontend  | Login, queue controls, settings, operations/approval UI                                                             | `src/modules/staff`, staff routes                                       | Starts with typed mocks; integrates Member 2 and 5          |
| 5. Operations Agent      | Aggregate metrics, deterministic congestion trigger, recommendations, wait estimate, announcement tool, evaluations | `src/modules/operations-agent`, `tests/agent`                           | Gives Member 4 approval UI contract; uses backend services  |
| 6. QA/DevOps/product     | CI, test harnesses, synthetic demo data, staging/release checklist, English submission evidence                     | `.github`, `tests`, deployment docs                                     | Verifies end-to-end flows; manages staging after approval   |

Shared `src/lib/contracts` changes require Members 1 and 2 review. Member 2 alone merges migrations. Member 6 maintains CI and test harnesses; feature owners add tests for their behavior. Avoid editing another member's module without coordination. All members contribute English explanation and actual test evidence.

## Independent starting tasks

1. Lead: define provider adapter and approval UX/API shape; build Personal Agent against fixture-backed tools; no live issue write until Member 2 service exists.
2. Backend: implement frozen B2/B3/B7, security-review digest-only idempotent token replay with M1, write migrations and RLS, then transaction-safe issuance/action services and route handlers.
3. Student UI: build mobile pages using `QueueSummary`/`TicketView` fixtures and an injectable client; add refresh/reconnect refetch and accessible in-page alert.
4. Staff UI: build auth shell and queue/settings/approval screens against fixture-backed client; preserve role and expected-version errors.
5. Operations Agent: implement aggregate metric/threshold logic and scripted evaluations with synthetic data; integrate approved announcement service later.
6. QA/DevOps: expand risk-based tests, configure synthetic seed/staging, document measured results, prepare English demo materials; do not deploy without approval.
