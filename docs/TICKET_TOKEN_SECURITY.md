# Private ticket token and idempotent replay design

**Status: M1 security review recorded 2026-12-10 (see [below](#m1-security-review-2026-12-10)); M2 to confirm Agent-facing parts in the PR review.** This design implements the competition policy in [BUSINESS_RULES.md](BUSINESS_RULES.md) without storing plaintext ticket tokens. The browser issuance route is wired; no deployed service or external database has been touched.

## Threat and ownership model

A private ticket link is a bearer credential: anyone holding it can read that ticket. The public queue exposes only aggregates and display numbers, never ticket UUIDs, browser credentials, tokens, or digests. The browser credential proves ownership for same-browser recovery and idempotent replay; an `Idempotency-Key` alone proves nothing. The LLM sees the actual non-secret ticket result, while the server sends the private token directly to the authorized browser outside the model transcript.

## Generation and storage

1. Before any ticket issue, bootstrap a server-generated 32-byte browser credential from a CSPRNG. Set an `HttpOnly`, production-`Secure`, `SameSite` cookie with a 30-day TTL. Phase 1A proposes and implements `POST /api/browser-session` with a same-origin `Origin` check so the client can confirm the cookie is present before `POST /api/tickets`. Its path and `SameSite=Strict` mode still require M1/M2 contract review. Use a host-only cookie with `Path=/` in production. Store `SHA-256(credential)` as a 32-byte digest. Do not rotate while an active ticket is associated with the presented credential.
2. Generate each ticket ID using a CSPRNG UUIDv4 (122 random bits). The database enforces UUID uniqueness. This UUID is not a public ticket number and is never used alone as an access credential.
3. Generate a 32-byte versioned server-only HMAC key. For active key version `v1`, derive `mac = HMAC-SHA256(key_v1, domain || version || station_uuid || ticket_uuid)`, where `domain` is a fixed length-delimited byte string such as `ParcelFlowAI:private-ticket:v1` and UUIDs are encoded as 16-byte values. Construct the token as `pt1.v1.<base64url(mac)>` without padding. The domain and version prevent accidental reuse with other HMAC purposes. A new random ticket ID gives a distinct token without storing plaintext.
4. Store `SHA-256(UTF8(token))` as `token_digest` and `v1` as `token_key_version` with the ticket. Index the digest uniquely. Store no plaintext token, browser credential, or signing key in PostgreSQL. The response may contain the token and private link only for the authorized browser.

Phase 1A migrations add `token_key_version` and a composite idempotency ownership/payload record in the backend branch only. M1 owns the migration; M2 reviews Agent integration and this security design. No external database has been changed.

## Verification and replay

For a private-link read, validate the token's syntax and key version, hash the exact canonical token bytes, and look up `token_digest`. If a row is found, require the presented key version to match the ticket's stored version, then rederive the expected HMAC from its stored ticket/station UUID and key version. Compare equal-length MAC bytes with a constant-time primitive such as Node `timingSafeEqual`; also compare the stored and calculated digest in constant time after lookup. Index lookup itself is not constant time, so use a uniform `NOT_FOUND` response and avoid revealing whether a version, digest, or ticket failed. Rate-limit abusive reads separately if needed; the token's entropy is the primary guessing defense.

For `POST /api/tickets`, require the already-established browser cookie and a client-generated 16–128 character `Idempotency-Key` header. Define a versioned request fingerprint over canonical `{ method, route, stationId }`. In one database transaction, serialize on `(station_id, browser_credential_digest, idempotency_key)`; check any existing claim before charging issuance rate limits or allocating a number. A matching owner/key/fingerprint returns the original ticket's current state and a rederived token. A different fingerprint with the same owner/key returns `CONFLICT`. A key presented by another browser must never reveal or replay the first browser's ticket; prefer a composite unique key including the browser digest. If retaining a global key uniqueness constraint, return a generic conflict after an owner mismatch. Concurrent duplicate requests wait for the first transaction and then replay its committed result. If the first transaction rolls back, the retry can issue once.

The token rederived for replay must match the stored digest before it is returned. An active ticket under the same browser but a _new_ idempotency key is handled by the one-active-ticket rule; the new key cannot be used to extract the old private token. `GET /api/tickets/me` can recover active ticket state by cookie; the original key or private link remains the path to the token. After 17:00, an authorized exact-key replay returns the original `expired` state and private token without issuing a new ticket, while active recovery excludes it. After an interrupted issue response, replay works when the browser cookie survived. If both the cookie and undelivered token were lost, automatic recovery is impossible without weakening ownership; this matches B7 and must be clear in UI copy.

The issuance transaction also enforces station/open-day policy, one active ticket per browser, atomic counter allocation, and event append. The rate-limit design in [RATE_LIMITING.md](RATE_LIMITING.md) specifies the ordering of replay checks and counter charges.

## Key rotation

`TICKET_TOKEN_ACTIVE_KEY_VERSION` selects the version for new tickets; `TICKET_TOKEN_HMAC_KEY_V1` is server-only. Each ticket retains its key version. Planned rotation adds `V2`, deploys both keys to every server instance, switches the active version for new issues, and retains V1 while V1 private links must work. Do not change a key's bytes under an existing version. Reconstructing historical tokens requires the old key; a retention or link-expiry policy must be approved before retiring it. If V1 is compromised, stop issuing with V1, revoke affected links or rekey them through an authenticated-cookie flow, and disclose that old links may stop working. Do not silently claim uninterrupted recovery after emergency revocation.

Separate development, staging, and production keys. Secret values belong only in local untracked environment files and approved server-side deployment secrets; never in `NEXT_PUBLIC_*`, browser bundles, SQL, prompts, test fixtures, logs, CI output, or PRs.

## Transport and logging

Private responses use `Cache-Control: no-store` and `Referrer-Policy: no-referrer`. Ticket pages load no third-party assets. Redact token-bearing URL paths, headers, cookies, approval handles, and raw model/tool results from application and hosting logs; verify hosting access-log behavior before live use. Cookie-backed writes require Origin/CSRF checks. Use HTTPS outside local development. Realtime and public summaries never carry private identifiers.

## Required security tests for M1/M2

- A second browser reusing the same idempotency key cannot obtain the first token; same-owner/different-payload gets conflict.
- 20/50 concurrent same-key retries produce one ticket; independent browser credentials produce distinct tickets and numbers.
- A committed issue followed by a lost response replays the same token with the persisted cookie; losing both credentials has no automatic recovery.
- Token tampering, wrong version, unknown digest, malformed encoding, and wrong station return indistinguishable public errors.
- Planned rotation keeps old links working while old keys remain; removing a compromised key rejects those links.
- Cookies are `HttpOnly`, `SameSite`, and production-`Secure`; CSRF, no-store, no-referrer, and log redaction are verified.
- No plaintext token or credential appears in database rows, Realtime, LLM input/output, CI logs, or analytics.

## M1 security review (2026-12-10)

Scope: `POST /api/tickets`, `POST /api/tickets/{token}/cancel`, new `POST /api/tickets/me/cancel`, `issue_ticket_atomic_hex`, `cancel_waiting_ticket_hex`, new `cancel_browser_ticket_hex`.

| Check               | Result                                                                                                                                                                                                                                                                                                |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| CSRF                | Same-origin `Origin` (and `Sec-Fetch-Site` when sent) plus `SameSite=Strict` HttpOnly cookie on every write.                                                                                                                                                                                          |
| Ownership           | Issue and cookie-cancel bind to `SHA-256(cookie)`; the cookie must be a canonical 32-byte value. Credentials in the JSON body are rejected (strict schema).                                                                                                                                           |
| Replay              | Claim keyed by station, browser digest and key; fingerprint mismatch returns `CONFLICT`; another browser can never read the first token. 20 concurrent same-key requests give one ticket.                                                                                                             |
| Token handling      | Only the digest and key version are stored; token rederived and verified in constant time before return; only in a `no-store`, `no-referrer` body. Missing signing key fails closed with 503 before any write.                                                                                        |
| Rate limits         | 5/browser and 120/station per minute charged in the same transaction; 429 now carries `Retry-After`.                                                                                                                                                                                                  |
| Input limits        | **Fixed:** bodies over 1 KiB rejected; `Idempotency-Key` restricted to 16–128 visible ASCII.                                                                                                                                                                                                          |
| Errors              | Generic messages, no stack or identifiers; non-secret `details.reason` added for `ACTIVE_TICKET`, `NOT_WAITING`, `STALE_VERSION`.                                                                                                                                                                     |
| Database privileges | Public wrappers `security definer`, executable only by `service_role`; clock-parametrised `private.*` functions not executable by `service_role`; tested.                                                                                                                                             |
| Human confirmation  | The route needs a browser cookie and same-origin request, so it is reached only by the student's own action in the UI. An LLM tool cannot call it; Agent issuance stays blocked until the approval flow (`POST /api/agent/issue-approval`) exists. The student UI must show an explicit confirm step. |
| Recovery gap        | **Fixed:** `POST /api/tickets/me/cancel` cancels by cookie after `GET /api/tickets/me` recovery without reissuing the token.                                                                                                                                                                          |

Still open before a live demo: verify hosting access-log redaction for `/api/tickets/*`, run the HTTP path against an approved Supabase project, and set `TICKET_TOKEN_ACTIVE_KEY_VERSION` and `TICKET_TOKEN_HMAC_KEY_V1` as server-only secrets.
