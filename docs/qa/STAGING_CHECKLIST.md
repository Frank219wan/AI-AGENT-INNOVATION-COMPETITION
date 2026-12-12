# Staging and release checklist (M6, draft)

M6 does **not** deploy or touch any shared database without written approval from M1 (Frank). This list prepares for that moment.

## A. Before anyone asks for staging

- [ ] All feature branches merged into the agreed baseline through PRs with green CI
- [ ] `pnpm check`, `pnpm format:check` and `pnpm test:integration:db` pass on the release commit; results logged in EVIDENCE_REGISTER.md
- [ ] `.env.example` lists every variable; no real secret is committed (`git grep -i "service_role\|sk-"` finds nothing real)
- [ ] Mock data cannot be selected in production (API_CONTRACT "Mock contract")

## B. Approvals needed (record who and when)

| Item                                          | Approver | Approved? |
| --------------------------------------------- | -------- | --------- |
| Create a development/staging Supabase project | M1       |           |
| Apply migrations to it                        | M1       |           |
| Create a Vercel (or other) preview deployment | M1       |           |
| LLM provider key for staging                  | M1/M2    |           |

## C. After staging exists (each becomes an L4 evidence row)

- [ ] `GET /api/health` returns 200 on the deployed URL
- [ ] Browser cookie is `__Host-pf_browser`, HttpOnly, Secure, SameSite=Strict
- [ ] 20 parallel ticket requests over HTTP: 20 unique numbers (50 as extended)
- [ ] Issuance rejected before 14:00 and at/after 17:00 MYT
- [ ] Unfinished tickets show "expired" after 17:00; next day starts at A001
- [ ] Anonymous user cannot read other tickets or call staff routes
- [ ] Staff call-next updates the student page within 3 s (10 s polling when disconnected)
- [ ] Personal Agent issues a ticket only after the student confirms
- [ ] Operations Agent announcement published only after staff approval
- [ ] Queue still works with the LLM key removed
- [ ] Private ticket tokens do not appear in hosting access logs

## D. Demo day

- [ ] Demo URL, staff demo login and backup screen recording ready
- [ ] Synthetic demo data loaded (`tests/fixtures/demo/`), no personal data
- [ ] Every P0 criterion marked tested / blocked / not tested in the slides
