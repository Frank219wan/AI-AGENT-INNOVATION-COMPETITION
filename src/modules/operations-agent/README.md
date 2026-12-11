# Operations Agent

`analyzeOperations(snapshot, options)` produces deterministic metrics and a
closing forecast from a station-scoped snapshot. `getMockOperationsReport`
exercises the same calculation with synthetic data and adds staff
recommendations and an announcement draft when analysis is due.

## Use the staff dashboard

1. Sign in to `/staff` as an active staff member on a configured test stack.
   Open **Operations Agent** to see the report from the authenticated
   `GET /api/staff/queue` response.
2. Select **Use suggested copy** to refresh the draft from the current queue,
   then edit it if needed. **Review announcement** displays the exact text.
3. Choose **Approve and publish** to request a server approval and publish that
   exact text with the returned approval ID. Cancel returns to the draft.

The staff snapshot includes full shift outcome totals and at most 20 recent
terminal tickets across all outcomes. Live service pace uses the valid
completions in that bounded history. When the history cannot cover the
requested window, the report leaves the skip rate unavailable.

## Use the read-only metrics tool

`createMockOperationsMetricsTool()` returns a tool that M2’s `runAgent` can
register for synthetic evaluation. The model supplies `{ stationId, windowMinutes }`
and receives queue depth, service pace and its basis, skip rate, sample size
and observation time. For fixture-based consumers, `getMockOperationsReport`
provides the full mock report.

For live use, call `createOperationsMetricsTool({ stationId, readReport })` in
the server after staff authorization. Pass the station ID from the authorized
context and a reader for the same station and requested window. The runtime
tool returns aggregate fields only. Announcement publication goes through
the separate server approval workflow.

## Read the report

- Waiting count is the current queue depth. The outcome counts cover the
  selected window within the current operating day. Skip rate divides skipped
  tickets by completed plus skipped tickets and is unavailable when that
  denominator is zero.
- The estimator uses the latest 20 valid same-day call-to-completion durations.
  It uses their median from five observations and an explicitly labelled
  two-minute assumption below five. A called ticket contributes its estimated
  remaining service time.
- Congestion level follows queue depth. High or critical queue depth and a
  time-to-call of at least 30 minutes can trigger analysis independently.
  Pass the dashboard’s active state and the last analysis timestamp for the
  same station to enforce the ten-minute cooldown. Update that timestamp after
  analysis runs. Metrics stay available during cooldown.
- Waiting capacity counts full service slots after the current call. A slot
  ending at 17:00 misses closing. Estimated unserved waiting customers and the
  current call’s closing risk are forecasts. Expired outcomes come from the
  supplied backend records or synthetic fixture.
- A draft carries exact text and `requiresStaffApproval: true`. Staff approval
  and publication belong to the server’s announcement workflow. The mock
  report has no server or provider dependency.

## Verify the mock workflow

1. From the repository root, install the locked dependencies with
   `pnpm install --frozen-lockfile`.
2. Run `pnpm exec vitest run tests/agent/operations-agent.test.ts`.
   Run `pnpm exec vitest run tests/agent/operations-metrics-tool.test.ts` to
   check the read-only runtime adapter.
3. To replay the 16:55 example on its own, run
   `pnpm exec vitest run tests/agent/operations-agent.test.ts -t "returns a closing-risk report"`.
   Expect 18 waiting, a median of two minutes from five synthetic completions,
   one minute remaining on the current call, a 37-minute time-to-call, high
   congestion, five minutes until closing, one waiting slot, 17 waiting
   customers at risk, and a draft for staff approval.
4. Run `pnpm format:check` and `NEXT_TELEMETRY_DISABLED=1 pnpm check` for
   repository-wide verification.

The staff dashboard uses the server observation time for `asOf` and computes the
report and suggested copy locally. If multiple dashboards later invoke model
analysis, claim the station’s cooldown in shared state before invoking the
runtime so those dashboards cannot trigger duplicate runs.
