# ParcelFlow hosted E2E (preflight) PASSED

- Time (Asia/Kuala_Lumpur): 2026-12-12 00:53:51 to 2026-12-12 00:53:57
- App: https://ai-agent-innovation-competition.vercel.app; Supabase: hbrlydegfhpcxgpwfmxg; commit b1822ea
- Checks: 13/13 passed
- Realtime: no latency samples

| Time | Result | Check | HTTP | Detail |
| --- | --- | --- | --- | --- |
| 00:53:52 | PASS | app health 200 | 200 | 155 ms |
| 00:53:52 | PASS | station hours 200 | 200 | 422 ms |
| 00:53:52 | PASS | public queue summary 200 (hosted DB reachable) | 200 | 249 ms |
| 00:53:52 | PASS | same-origin write accepted |  | Origin https://ai-agent-innovation-competition.vercel.app |
| 00:53:52 | PASS | staff queue without token 401 | 401 | UNAUTHENTICATED 112 ms |
| 00:53:55 | PASS | staff.demo sign-in (Supabase Auth) |  |  |
| 00:53:55 | PASS | staff queue 200 role=staff (migration 006 + staff_members) | 200 | 517 ms staff |
| 00:53:55 | PASS | staff projection has no token/digest |  |  |
| 00:53:55 | PASS | manager.demo sign-in |  |  |
| 00:53:56 | PASS | staff queue 200 role=manager | 200 | 331 ms manager |
| 00:53:56 | PASS | anon can read station_realtime (migration 007), only 3 columns |  | ["station_id","version","updated_at"] |
| 00:53:56 | PASS | Realtime channel subscribed with anon key |  | SUBSCRIBED |
| 00:53:57 | PASS | outside hours: POST /api/tickets 409 STATION_CLOSED | 409 | STATION_CLOSED 257 ms |


