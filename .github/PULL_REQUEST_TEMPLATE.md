## Module owner

Member (M1–M6):

## What changed

Describe the implemented behavior and link the Issue or acceptance criterion.

## Changed files and impact

List the main files and affected modules, routes, database objects, or users.

## API contract

- [ ] No API or shared TypeScript contract change
- [ ] Contract changed; updated `docs/API_CONTRACT.md` and `src/lib/contracts`, and requested M1 plus affected-owner review

Describe any breaking change and migration path:

## Implementation status

- [ ] Mock only
- [ ] Live integration
- [ ] Mixed; explain which paths are live:

## Verification

Commands run and actual results (include failures or skipped checks):

```text

```

## Known issues and remaining work

List open business-rule decisions, limitations, and follow-up Issues.

## Frontend evidence

Add screenshots for UI changes, or write “Not applicable”. Use synthetic data only.

## Review routing

- [ ] Routine change: M1 inspection is sufficient after required CI
- [ ] Shared contracts: requested M1 and affected-owner review; M2 for shared LLM/Agent contracts
- [ ] Database migration, authentication, token/security, or transaction consistency: requested an independent non-author review
- [ ] Agent write permission or human approval mechanism: requested M1 and relevant Agent-owner review
- [ ] CI or deployment config: requested M6 review

For sensitive changes, record the non-author reviewer, reviewed commit SHA, findings, and resolution. New commits after review need renewed inspection. M1 confirms this evidence before merging:

Do not merge until required CI passes, the branch is current, M1 coordinates integration, and review conversations are resolved. GitHub requires zero approving reviews; this does not remove independent review for sensitive changes or application-level human approval. Do not include secrets or real parcel/customer data.
