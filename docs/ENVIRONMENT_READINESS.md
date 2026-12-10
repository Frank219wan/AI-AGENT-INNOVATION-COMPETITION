# Development environment readiness checklist

This checklist records configuration _names and handling_, never values. The current `.env.example` intentionally contains empty placeholders. `.env.local` and Vercel secrets are outside Git. No external Supabase project/database change, deployment, or paid LLM call has been made. Phase 1A SQL migrations were tested only in disposable local PostgreSQL.

| Variable                          | Location                          | Required for                            | Check before live integration                                                                        |
| --------------------------------- | --------------------------------- | --------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `NEXT_PUBLIC_SUPABASE_URL`        | Browser-safe, server too          | Supabase project routing                | URL belongs to the approved development/staging project                                              |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY`   | Browser-safe publishable/anon key | Supabase Auth/client reads              | Key is the intended browser-safe key; RLS is tested                                                  |
| `SUPABASE_SERVICE_ROLE_KEY`       | Server only                       | Privileged server services              | Never exposed through `NEXT_PUBLIC_*`, client imports, logs, or previews                             |
| `LLM_PROVIDER`                    | Server only                       | Provider adapter                        | Exact provider selected after smoke test; no hardcoded fallback                                      |
| `LLM_MODEL`                       | Server only                       | Provider adapter                        | Model ID confirmed by live availability and tool-call test                                           |
| `LLM_API_KEY`                     | Server only                       | Paid provider requests                  | Stored only in approved secret storage; spending authorized before live test                         |
| `TICKET_TOKEN_ACTIVE_KEY_VERSION` | Server only                       | New ticket token derivation             | Matches a deployed versioned HMAC key, such as `v1`                                                  |
| `TICKET_TOKEN_HMAC_KEY_V1`        | Server only                       | Ticket replay/private-link verification | Independent random 32-byte key encoded as canonical base64url without padding; never print or commit |

For planned rotation, add a new server-only key variable for the next version while retaining V1 for existing links. All Vercel instances in the same environment must receive the same keys and active version. Development, staging, and production must have different keys. Changing key bytes under an existing version breaks replay and links.

## Local setup and validation

1. Copy `.env.example` to `.env.local` and fill only values authorized for the local development project. The tracked template remains blank for all secrets.
2. Confirm the file is ignored by Git (`git check-ignore .env.local`) and that no credential value appears in code, PRs, CI output, synthetic fixtures, or screenshots.
3. Before M1's live backend work, verify Supabase Auth, RLS, and server/client separation against an approved non-production project. The presence of variables alone does not prove this.
4. Before M2's paid model test, verify provider/model, approved API spending, and the explicit `--live --authorize-paid-api` smoke-test gate in [LLM_SMOKE_TEST.md](LLM_SMOKE_TEST.md).
5. Before live ticket services, M1/M2 review [TICKET_TOKEN_SECURITY.md](TICKET_TOKEN_SECURITY.md) and [RATE_LIMITING.md](RATE_LIMITING.md). Do not generate production signing keys in source control.

The public key is intentionally browser-safe; database protection depends on correct RLS and server authorization. The service-role key and HMAC keys are server-only. Synthetic mock work and the offline smoke test need none of these values.
