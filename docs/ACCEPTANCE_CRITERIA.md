# MVP acceptance criteria and evidence plan

These are targets, not completed tests. Mark each item passed only with a command, test run, or recorded demo evidence. Use synthetic records.

| ID  | Acceptance target                                                                                                           | Test level                                                    |
| --- | --------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| Q1  | 20 simultaneous ticket requests for one operating day produce unique, monotonic sequence numbers and one event each         | Database integration/load                                     |
| Q2  | Same idempotency key does not create a second ticket; one active browser credential cannot acquire another                  | Integration                                                   |
| Q3  | Concurrent staff `call_next` requests cannot call two tickets or skip the head; stale version conflicts                     | Integration/load                                              |
| Q4  | Valid transitions only; recall keeps `called`; cancel allowed only before call; all accepted actions audited                | Unit + integration                                            |
| Q5  | People-ahead count remains correct after cancel, skip, and complete; never derived from display-number subtraction          | Integration/E2E                                               |
| Q6  | Pause blocks new tickets while current holders can still read; hours/day reset follow approved policy                       | Integration/E2E                                               |
| Q7  | Refresh preserves same-browser active ticket; reconnect refetches server truth; live call appears promptly                  | E2E                                                           |
| S1  | Anonymous users cannot invoke staff commands, enumerate private tickets, or read sensitive records; RLS backs server policy | Security integration                                          |
| S2  | Staff roles restrict settings and announcement publication; approval is exact, fresh, single-use                            | Integration                                                   |
| A1  | Personal Agent reads actual queue/hours and labels estimate uncertainty; does not claim parcel readiness or exact wait      | Scripted Agent evaluations                                    |
| A2  | Ticket issue executes only after user confirms; denied/expired/changed approval does not write                              | Agent + integration                                           |
| A3  | Operations Agent uses deterministic congestion signal, suggests action, and publishes only exact staff-approved text        | Agent + integration                                           |
| A4  | Both Agents reject bad tool arguments, do not fabricate tool results, and fail safely when LLM is unavailable               | At least 10 synthetic scripted scenarios per Agent (proposed) |
| C1  | English slides and functioning Agent/MVP access details are ready and team-reviewed before submission                       | Release checklist                                             |

For Q7, set a measurable latency threshold after a staging baseline; “promptly” in the PRD has no numeric SLA. Record actual latency. The handbook does not mandate the proposed 10 scenarios per Agent.
