# M3 student frontend — Campus Utility and bilingual UI

## Campus Utility and bilingual refinement (2026-12-11)

Student Home, My Ticket, AI Assistant and their dialogs now use the scoped
Campus Utility design: white surfaces, orange primary actions, functional
typography, separators and a single ticket. No external font, UI framework,
translation service or new dependency is used. Desktop uses a compact top nav;
mobile keeps the three-item bottom nav. The composer measures the visual viewport
to stay above that nav. A reduced-viewport browser test covers this behavior;
physical mobile keyboard testing remains part of manual acceptance.

The supplied tokens are retained. White text on primary #C84A12 is 4.73:1,
#666666 text on white 5.74:1, #237D50 on white 5.10:1, and #B42318 on white
6.57:1. Active desktop navigation uses darker #A83C0B on its orange-tinted surface
to meet normal-text contrast. Focus outlines and touch targets are explicit.

### Product references actually reviewed

- [Waitwhile guest status](https://help.waitwhile.com/en/articles/9949637-the-customer-status-page-real-time-updates-for-your-customers)
  and official queue screenshots: wait estimate, queue position and one join flow.
- [WaitWell queue management](https://waitwellsoftware.com/solutions/queue-management/):
  queue status and supporting operations. Its official interactive tour iframe did
  not load in the browser; no signed-in product experience is claimed.
- [Qminder visitor website](https://www.qminder.com/features/visitor-website/):
  official mobile status/next-step screenshots, including the called state.
- [QueueBee](https://www.queuebee.com.my/): official mobile queue/ticket screenshots,
  prominent number and supporting queue details.
- [InPost pickup flow](https://inpost.co.uk/how-to-pick-up-your-parcel): functional
  headings, confident brand color and linear pickup instructions.
- [Intercom Messenger examples](https://www.intercom.com/help/en/articles/7837525-customize-fin-ai-agent-in-the-messenger):
  actual documented message view, restrained header, bubbles and anchored input.

Only layout/information principles are borrowed. No brand assets or source were copied.

### Student catalogs and team locale

`i18n/en.ts` and `zh-CN.ts` share compile-checked keys. `core.ts` handles typed key
lookup, interpolation, Intl plurals, station-zone dates/times and the isolated
`parcelflow.student.locale.v1` preference. The student Provider adapts the upstream team I18nProvider and pf_locale cookie
(en/zh) to typed student catalogs (en/zh-CN). The cookie wins over the legacy
student preference; a legacy value migrates only when no cookie exists. Switching
updates the team context without recreating Runtime, clearing tickets, resetting
proposals or triggering business writes. Shared root layout/theme are inherited
unchanged from main. Dialogs include their own
language controls so pending confirmations remain open during a switch.

`feedback.ts` maps existing human-readable service errors in the presentation
layer; it does not change error codes, decisions or envelopes. Known recovery,
storage, rate-limit, authorization, version and expiry guidance is localized.
Unrecognized feedback uses a conservative localized failure message. New upstream
messages need corresponding mapping review; private/backend details are never
sent to an automatic translation service.

Synthetic Agent replies follow the input language, including Chinese ticket
intent and afternoon availability. Messages already sent/received are immutable
text and are not retranslated; fixed UI, proposal labels and controls update.
Server station names and free-form server content remain authoritative. No
locale field is invented for M2 and no synthetic reply is presented as Live.
Live Agent ticket issuance now uses explicit student confirmation, server approval
and the Agent issue route. Live mode subscribes to Supabase Realtime version hints
(`subscribeQueueUpdates`) when the public URL/anon key are set; otherwise it polls.

New tests check catalog/parameter parity, storage failure, plurals/time zones,
Chinese deterministic Agent behavior, all six states, five widths in both
languages, retained draft/history, confirmation/recovery/version safety and
no language-triggered writes. Existing business/HTTP/race regressions remain.
Browser screenshots are synthetic and stay outside Git or in ignored test output.
Final Integration authorization permits a focused M3 commit, feature-branch push and a new Draft follow-up PR after verification. PR #16 is already merged; its earlier approval does not cover this new UI/localization code. Ready awaits visual acceptance. No migration, Hosted bulk write or deployment is authorized.

## Preserved Ticket HTTP integration

Student-owned implementation for Issue #4: Home, My Ticket and AI Assistant.
The current local branch includes origin/main through
5db8f30 (PR #28), including the merged #16, Hosted E2E runner,
Operations Agent, configured operating hours, team i18n, bilingual landing page
and staff-approved station announcements. PR #16 was subsequently merged by the team;
this local visual-review phase leaves that remote delivery unchanged.
No student-authored changes to shared contracts, backend, database, lockfile or CI.
The upstream translation coverage test now resolves literal keys against the
actual imported dictionary; both catalogs remain covered. Frank should review
this small test integration change with the student refinement.

Live Home, Ticket, Assistant and confirmation display the configured opening and
closing times in the selected language. A changed window at issue preflight
requires a fresh review. Synchronization replaces its provisional default timer
when authoritative hours arrive; tests cover earlier/later non-default closing.
Synthetic scenarios intentionally retain the default 14:00–17:00 window.

## Runtime selection

The default in development and production is the same-origin Live HTTP client.
Failures show an unavailable state, never synthetic success or automatic fallback.
Use /student?runtime=mock for an explicit development-only synthetic preview.
Scenario links such as /student/ticket?demo=waiting also opt into Mock; student
navigation preserves that selection. Production ignores both query switches.
Demo controls, synthetic storage and simulated Agent/Realtime exist only in Mock.

UI and Provider use the local StudentRuntime, StudentApi and StudentAgentClient
ports in types.ts. StudentTicket is the approved shared TicketView, including
its actual ticket version; it is never a queue-version approximation.
The development effect replay reuses a runtime creation promise so private
fragment credentials are not lost during Strict Mode initialization.

## Approved HTTP adapter

| Endpoint                         | Implemented behavior                                                                                   |
| -------------------------------- | ------------------------------------------------------------------------------------------------------ |
| GET /api/stations/current/queue  | Validate QueueSummary; server status is authoritative.                                                 |
| GET /api/stations/current/hours  | Validate actual station projection and fixed daily 14:00–17:00 hours.                                  |
| POST /api/browser-session        | Bootstrap browser-managed HttpOnly recovery cookie after explicit confirmation, before issuance.       |
| POST /api/tickets                | Only stationId in JSON; stable Idempotency-Key; validate ticket and token.                             |
| GET /api/tickets/me              | Cookie active recovery; 401/404 means no recovered active ticket, not proof an uncertain write failed. |
| GET /api/tickets/{token}         | Private historical read, including terminal tickets; never silently replace an invalid private link.   |
| POST /api/tickets/me/cancel      | Cookie cancellation after reviewing exact ID/version/status; expectedVersion in JSON.                  |
| POST /api/tickets/{token}/cancel | Private-link cancellation using actual ticket version; stable logical request key.                     |

All fetches use same-origin credentials, no-store and no-referrer. No Supabase
management client or service key is imported into student code. Error bodies are
validated, with static UI messages rather than raw backend details. Retry-After
deadlines are retained for rate-limited and uncertain writes. Reads/writes abort
after 15 seconds, timers/listeners are cleaned up, and ordinary synchronization
coalesces refresh hints without starving slow reads.

Only a user confirming the ordinary issue dialog may initiate its bootstrap/write.
The first Get a Ticket click, Not Now, X and Escape do not issue or bootstrap.
The dialog shows station/status/queue/assumed estimate/17:00 expiry, uses a mobile
bottom sheet and desktop centered layout, traps its enabled controls' Tab cycle,
restores focus and prevents repeated confirmation. Fresh status/date/active-ticket
preflight precedes issuance; the server remains the final authority.

## Request outcomes and credential handling

A non-secret sessionStorage journal records one pending logical intent before a
ticket POST: idempotency key plus station ID, or reviewed ticket ID/version and
cancellation channel. Never store tokens, cookies or approval handles there.
Network loss, write 5xx, timeout or malformed success remains uncertain; do not
claim success or allow another logical write. Retry same request replays the
original key, including after reload, without automatic background POSTs.
Empty recovery reads do not clear an unknown HTTP outcome.

Successful ticket/cancellation responses enter the synchronization state before
follow-up reads. Read failures preserve that confirmed result and offer read
retry. Storage denial/corruption blocks new writes rather than silently losing
the recovery journal. A failed journal clear also blocks further writes while
retaining the successful response.

Private tokens remain in adapter memory. Copy private ticket link is explicit;
the credential is placed in a URL fragment, consumed and removed before HTTP
reads. It is absent from ViewModels, request journals, Agent input and automatic
navigation links. Keep that copied link private. A token-only ticket requires
reopening its private link after a full refresh; Cookie recovery only recovers
the browser's active ticket. Terminal history also requires the private link
after reload. Replaying a pending private cancellation needs that same link.

Cookie cancellation's current shared API accepts expectedVersion but no reviewed
ticket ID. The client checks identity/version before POST and rejects a mismatched
response as uncertain. A cross-tab ticket replacement between preflight and commit
cannot be made atomic by frontend checks; M1 must assess target binding in the
backend. This adapter does not claim cross-tab transaction/security guarantees.

## Mock and unimplemented services

The existing synthetic clock, six lifecycle states, issue/cancel recovery,
daily rollover, Agent explicit confirmation and deterministic failure scenarios
are preserved. Mock storage-write failure makes current session memory authoritative.
Its synchronous final approval boundary validates expiry/action/day/status/version
and conflict after simulated waits. These are Mock properties, not server approval.

Main now supplies a shared Realtime helper, server approval/executor primitives,
and `POST /api/agent/consult` with a 10/minute browser limit.
Live mode now uses that helper for version hints only; every hint refetches HTTP state,
and without the public URL/anonymous key the status says Realtime unavailable. M2 conversational
HTTP consultation is now called from Live student mode after browser-session
bootstrap. The student client sends only station ID, message and locale; it
validates the response and translates the known deterministic advice and warnings.
An unavailable model is labelled honestly and never replaced with a synthetic
conversation. A returned proposal stays read-only until the student presses
Confirm. The client then rechecks the queue, obtains a 120-second server
approval and posts to the Agent issue route with a stable idempotency key.
Approval handles remain in memory only. The browser journal stores only a
non-secret request marker; after a reload it reads Cookie recovery and never
replays an approval credential. If no active ticket can be verified, new writes
remain blocked pending M1-supported outcome lookup or manual verification.
Visible ticket pages poll authoritative HTTP every 10 seconds; online/visibility
return and operating boundaries refresh. No synthetic event is presented as Live.
Ordinary ticketing remains independent. Mock Agent keeps its existing
confirmation with no extra ordinary confirmation dialog. Controlled browser
fixtures verify consultation, cookie bootstrap, bilingual output, explicit
confirmation, approval expiry, Agent issuance and Retry-After behavior. Hosted
consultation returned completed AI status in both languages on 2026-12-12;
the closed station yielded no proposal. This is not a Hosted DB write test.

## Environment and integration limits

Only backend code reads SUPABASE_SERVICE_ROLE_KEY and ticket-signing keys from
ignored .env.local. Never put secrets in NEXT_PUBLIC variables, source, examples,
screenshots, logs or chat. NEXT_PUBLIC_SUPABASE_URL is the public project address.
M1 must provide/approve local project access and a coordinated synthetic test slot.

The current backend validates a canonical 32-byte base64url signing key without
padding. Raw standard-base64 openssl output is not that format. Independently
generated keys using the same active version are not interchangeable across
instances: private tokens and idempotency replay need M1's key-version coordination.
No signing configuration or shared security implementation is changed here.

Controlled HTTP tests intercept every API request and cannot touch Hosted data.
Local unconfigured backend reads returned queue/hours 503 UPSTREAM_UNAVAILABLE
and cookie recovery 401 UNAUTHENTICATED. This proves route availability and honest
failure handling, not Supabase connectivity. Hosted issue/cancel writes remain
explicitly deferred by the user pending M1's test arrangement.

## Verification

Run pnpm test:unit, pnpm exec playwright test tests/e2e/student --workers=1,
pnpm check, pnpm format:check and git diff --check. Browser suites use Edge on
Windows and Playwright Chromium elsewhere, five widths (375/390/430/768/1440),
real controls and exact ticket identity. Unit tests cover the three prior P1
regressions plus HTTP envelopes, versioning, idempotency, aborts and recovery.

Stop the local development server before the production build if generated Next
route types conflict, regenerate with pnpm exec next typegen, and restart preview
after checks. Do not change shared TypeScript/Next configuration to hide cache errors.
Browser screenshots and generated reports remain in ignored test output or outside
the repository. The new Draft follow-up records current test results; PR #16 contains the
previous integration review. Controlled fixtures do not prove hosted database behavior.

A full-check run exposed an intermittent upstream Agent test failure at
tests/agent/personal-agent.test.ts:363: its real 10ms deadline sometimes returns
provider_unavailable instead of timeout. An isolated rerun passed. No M2 runtime
or test was changed; retain this result for M2 review rather than weakening assertions.

After the PR #24 main merge, two full-check runs each passed 247/248 tests and
failed that same upstream deadline case. The earlier PR #23 baseline passed
248/248. Report the latest full check as failed; do not substitute the isolated
passing result. Build and student-only checks are verified separately.
