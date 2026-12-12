#!/usr/bin/env bash
set -euo pipefail

# Disposable PostgreSQL only: no published port, credentials, or external database.
test_container="parcelflow-phase1a-$$"
test_output="$(mktemp -d)"
cleanup() {
  docker rm -f "$test_container" >/dev/null 2>&1 || true
  rm -rf "$test_output"
}
trap cleanup EXIT

docker run --rm -d --name "$test_container" -e POSTGRES_HOST_AUTH_METHOD=trust postgres:16-alpine >/dev/null
until docker exec "$test_container" pg_isready -U postgres >/dev/null 2>&1; do sleep 0.2; done
sleep 1 # The image briefly stops its bootstrap server before starting PostgreSQL normally.
docker exec "$test_container" psql -v ON_ERROR_STOP=1 -U postgres -c   'create role anon; create role authenticated; create role service_role; create schema auth; create table auth.users(id uuid primary key);' >/dev/null
for migration in supabase/migrations/*.sql; do
  docker exec -i "$test_container" psql -v ON_ERROR_STOP=1 -U postgres < "$migration" >/dev/null
done
docker exec -i "$test_container" psql -v ON_ERROR_STOP=1 -U postgres < tests/integration/sql/seed.sql >/dev/null

# The authoritative clock must be sampled after waiting for the station lock.
(
  docker exec "$test_container" psql -v ON_ERROR_STOP=1 -U postgres -c "
    begin;
    select id from public.stations where id='00000000-0000-4000-8000-000000000001'
      for no key update;
    select pg_sleep(0.8);
    commit;" > "$test_output/station-lock" 2>&1
) &
clock_holder_pid="$!"
sleep 0.1
clock_delay="$(docker exec "$test_container" psql -v ON_ERROR_STOP=1 -U postgres -Atc "
  select extract(epoch from private.lock_station_clock(
    '00000000-0000-4000-8000-000000000001') - statement_timestamp()) > 0.2")"
wait "$clock_holder_pid"
if [ "$clock_delay" != "t" ]; then
  echo "Station clock was not sampled after acquiring the lock" >&2
  exit 1
fi
echo "PASS authoritative clock sampled after station lock"

issue() {
  local n="$1"
  local browser_hex token_hex
  browser_hex="$(printf '%064x' "$n")"
  token_hex="$(printf '%064x' "$((n + 10000))")"
  docker exec "$test_container" psql -v ON_ERROR_STOP=1 -U postgres -Atc "select private.issue_ticket_at('00000000-0000-4000-8000-000000000001',decode('$browser_hex','hex'),'parallel-issue-$n',decode(repeat('ab',32),'hex'),gen_random_uuid(),decode('$token_hex','hex'),'v1','2030-12-09 06:00:00+00')"
}

parallel_issues() {
  local start="$1" count="$2" pids=() n
  for n in $(seq "$start" "$((start + count - 1))"); do
    (issue "$n" > "$test_output/$n") &
    pids+=("$!")
  done
  for n in "${pids[@]}"; do wait "$n"; done
  for n in $(seq "$start" "$((start + count - 1))"); do
    if ! grep -q '"code": "OK", "replay": false' "$test_output/$n"; then
      echo "Issuance $n did not succeed" >&2
      exit 1
    fi
  done
  echo "PASS $count concurrent independent issues"
}

parallel_issues 1 20
parallel_issues 21 50

same_key_issue() {
  local n="$1"
  local token_hex
  token_hex="$(printf '%064x' "$((40000 + n))")"
  docker exec "$test_container" psql -v ON_ERROR_STOP=1 -U postgres -Atc "select private.issue_ticket_at('00000000-0000-4000-8000-000000000001',decode(lpad(to_hex(90000),64,'0'),'hex'),'concurrent-same-key-90000',decode(repeat('ab',32),'hex'),gen_random_uuid(),decode('$token_hex','hex'),'v1','2030-12-09 06:00:00+00')"
}
pids=()
for n in $(seq 1 20); do
  (same_key_issue "$n" > "$test_output/same-$n") &
  pids+=("$!")
done
for pid in "${pids[@]}"; do wait "$pid"; done
if [ "$(grep -l '"replay": false' "$test_output"/same-* | wc -l | tr -d ' ')" != "1" ]; then
  echo "Concurrent same-key requests did not create exactly one ticket" >&2
  exit 1
fi
if [ "$(grep -l '"replay": true' "$test_output"/same-* | wc -l | tr -d ' ')" != "19" ]; then
  echo "Concurrent same-key requests did not replay 19 times" >&2
  exit 1
fi
echo "PASS 20 concurrent same-key requests: one issue, 19 replays"

docker exec -i "$test_container" psql -v ON_ERROR_STOP=1 -U postgres < tests/integration/sql/assertions.sql >/dev/null
echo "PASS SQL issuance, replay, closing policy, expiration, limits, rollback, projections"

# A late staff completion holding the row lock must fail; expiration then wins once.
race_ticket="00000000-0000-4000-8000-00000000face"
docker exec "$test_container" psql -v ON_ERROR_STOP=1 -U postgres -c "
insert into public.tickets(id,station_id,operating_date,sequence_number,display_number,
  status,token_digest,token_key_version,browser_credential_digest,called_at,created_at,updated_at)
values('$race_ticket','00000000-0000-4000-8000-000000000001',
  (clock_timestamp() at time zone 'Asia/Kuala_Lumpur')::date-1,9999,'A9999',
  'called',decode(repeat('fa',32),'hex'),'v1',decode(repeat('fb',32),'hex'),
  clock_timestamp()-interval '1 day',clock_timestamp()-interval '1 day',
  clock_timestamp()-interval '1 day')" >/dev/null
(
  docker exec "$test_container" psql -v ON_ERROR_STOP=1 -U postgres -c "
    begin;
    select id from public.tickets where id='$race_ticket' for update;
    select pg_sleep(0.5);
    update public.tickets set status='completed',version=version+1,updated_at=clock_timestamp()
      where id='$race_ticket';
    commit;" > "$test_output/late-completion" 2>&1
) &
late_pid="$!"
sleep 0.1
docker exec "$test_container" psql -v ON_ERROR_STOP=1 -U postgres -Atc \
  "select public.expire_due_tickets('00000000-0000-4000-8000-000000000001')" >/dev/null
if wait "$late_pid"; then
  echo "Late completion unexpectedly succeeded" >&2
  exit 1
fi
docker exec "$test_container" psql -v ON_ERROR_STOP=1 -U postgres -Atc "
select (select status='expired' from public.tickets where id='$race_ticket')
  and (select count(*)=1 from public.queue_events where ticket_id='$race_ticket' and action='expire')" |
  grep -qx 't'
echo "PASS closing expiration versus late completion race"

docker exec "$test_container" psql -v ON_ERROR_STOP=1 -U postgres -c "delete from public.rate_limit_buckets" >/dev/null
node --experimental-strip-types tests/integration/token-db.mjs "$test_container"
docker exec -i "$test_container" psql -v ON_ERROR_STOP=1 -U postgres \
  < tests/integration/sql/cancel_assertions.sql >/dev/null
echo "PASS waiting-ticket cancellation, exact replay and closing boundary"
docker exec -i "$test_container" psql -v ON_ERROR_STOP=1 -U postgres \
  < tests/integration/sql/browser_cancel_assertions.sql >/dev/null
echo "PASS cookie-bound cancellation, ownership, replay and closing boundary"
docker exec -i "$test_container" psql -v ON_ERROR_STOP=1 -U postgres \
  < tests/integration/sql/staff_action_assertions.sql >/dev/null
echo "PASS staff call/recall/skip/complete/pause, FIFO, replay, versions, closing, auth"
bash tests/integration/staff-concurrency.sh "$test_container" "$test_output"
docker exec -i "$test_container" psql -v ON_ERROR_STOP=1 -U postgres \
  < tests/integration/sql/realtime_assertions.sql >/dev/null
docker exec "$test_container" psql -v ON_ERROR_STOP=1 -U postgres -Atc \
  "set role anon; select count(*) from public.station_realtime" | tail -1 | grep -qx '1'
if docker exec "$test_container" psql -v ON_ERROR_STOP=1 -U postgres -Atc \
  "set role anon; update public.station_realtime set version=0" >/dev/null 2>&1; then
  echo "Anonymous realtime write unexpectedly allowed" >&2
  exit 1
fi
echo "PASS realtime version mirror: synced on writes, anon read-only, no private columns"
docker exec -i "$test_container" psql -v ON_ERROR_STOP=1 -U postgres \
  < tests/integration/sql/approval_assertions.sql >/dev/null
echo "PASS Agent write approvals: actor/text binding, 120 s expiry, single use, atomic consume"
docker exec -i "$test_container" psql -v ON_ERROR_STOP=1 -U postgres \
  < tests/integration/sql/hours_assertions.sql >/dev/null
echo "PASS configurable hours: manager-only, validation, no change under active tickets, expiry at configured close"
docker exec -i "$test_container" psql -v ON_ERROR_STOP=1 -U postgres \
  < tests/integration/sql/no_show_timeout_assertions.sql >/dev/null
echo "PASS configurable no-show grace: manager-only, 60-600 s, no change while called, skip follows setting"
docker exec -i "$test_container" psql -v ON_ERROR_STOP=1 -U postgres \
  < tests/integration/sql/announcement_day_assertions.sql >/dev/null
echo "PASS announcements: students see same KL day only; staff read, withdraw, audit, idempotent retry"

docker exec "$test_container" psql -v ON_ERROR_STOP=1 -U postgres -Atc   'grant select on public.tickets to anon; set role anon; select count(*) from public.tickets' |
  tail -1 | grep -qx '0'
if docker exec "$test_container" psql -v ON_ERROR_STOP=1 -U postgres -Atc   "set role anon; select public.issue_ticket_atomic('00000000-0000-4000-8000-000000000001',decode(repeat('01',32),'hex'),'unauthorized-issue-1',decode(repeat('02',32),'hex'),gen_random_uuid(),decode(repeat('03',32),'hex'),'v1')" >/dev/null 2>&1; then
  echo "Anonymous execution unexpectedly allowed" >&2
  exit 1
fi
if docker exec "$test_container" psql -v ON_ERROR_STOP=1 -U postgres -Atc "set role anon; delete from public.tickets" >/dev/null 2>&1; then
  echo "Anonymous ticket write unexpectedly allowed" >&2
  exit 1
fi
if docker exec "$test_container" psql -v ON_ERROR_STOP=1 -U postgres -Atc \
  "set role service_role; select private.expire_due_tickets_at('00000000-0000-4000-8000-000000000001',clock_timestamp())" >/dev/null 2>&1; then
  echo "Clock-parametrized expiration unexpectedly exposed to service_role" >&2
  exit 1
fi
if docker exec "$test_container" psql -v ON_ERROR_STOP=1 -U postgres -Atc \
  "set role service_role; select private.issue_ticket_at('00000000-0000-4000-8000-000000000001',decode(repeat('01',32),'hex'),'test-private-access-0001',decode(repeat('02',32),'hex'),gen_random_uuid(),decode(repeat('03',32),'hex'),'v1',clock_timestamp())" >/dev/null 2>&1; then
  echo "Clock-parametrized issuance unexpectedly exposed to service_role" >&2
  exit 1
fi
if docker exec "$test_container" psql -v ON_ERROR_STOP=1 -U postgres -Atc \
  "set role anon; select public.cancel_waiting_ticket_hex('00000000-0000-4000-8000-000000000001',repeat('01',64),'unauthorized-cancel-0001',0)" >/dev/null 2>&1; then
  echo "Anonymous cancellation RPC execution unexpectedly allowed" >&2
  exit 1
fi
if docker exec "$test_container" psql -v ON_ERROR_STOP=1 -U postgres -Atc \
  "set role anon; select public.cancel_browser_ticket_hex(repeat('01',32),'unauthorized-cancel-0002',0)" >/dev/null 2>&1; then
  echo "Anonymous cookie cancellation RPC execution unexpectedly allowed" >&2
  exit 1
fi
if docker exec "$test_container" psql -v ON_ERROR_STOP=1 -U postgres -Atc \
  "set role service_role; select private.cancel_browser_ticket_at('00000000-0000-4000-8000-000000000001',decode(repeat('01',32),'hex'),'test-private-access-0002',0,clock_timestamp())" >/dev/null 2>&1; then
  echo "Clock-parametrized cookie cancellation unexpectedly exposed to service_role" >&2
  exit 1
fi
docker exec "$test_container" psql -v ON_ERROR_STOP=1 -U postgres -Atc \
  "set role service_role; select public.cancel_browser_ticket_hex(repeat('0d',32),'service-cancel-key-0001',0)" |
  grep -q '"NOT_FOUND"'
echo "PASS RLS default-deny and RPC permission"
for denied in \
  "set role anon; select public.staff_queue_action('00000000-0000-4000-8000-0000000000a2','call_next',null,null,'anon-staff-call-0001')" \
  "set role authenticated; select public.staff_queue_snapshot('00000000-0000-4000-8000-0000000000a2')" \
  "set role authenticated; select public.staff_set_issuance('00000000-0000-4000-8000-0000000000a2',true,'x',null)" \
  "set role authenticated; select public.staff_set_hours('00000000-0000-4000-8000-0000000000a2','09:00','21:00',null)" \
  "set role service_role; select private.staff_set_hours_at('00000000-0000-4000-8000-0000000000a2','09:00','21:00',null,clock_timestamp())" \
  "set role authenticated; select public.staff_set_no_show_timeout('00000000-0000-4000-8000-0000000000a2',120,null)" \
  "set role service_role; select private.staff_set_no_show_timeout_at('00000000-0000-4000-8000-0000000000a2',120,null,clock_timestamp())" \
  "set role anon; select public.create_issue_approval_hex('00000000-0000-4000-8000-000000000001',repeat('01',32))" \
  "set role authenticated; select public.staff_current_announcement('00000000-0000-4000-8000-0000000000a2')" \
  "set role anon; select public.staff_withdraw_announcement('00000000-0000-4000-8000-0000000000a2',gen_random_uuid())" \
  "set role service_role; select private.staff_withdraw_announcement_at('00000000-0000-4000-8000-0000000000a2',gen_random_uuid(),clock_timestamp())" \
  "set role authenticated; select public.publish_announcement('00000000-0000-4000-8000-0000000000a2',gen_random_uuid(),'x',null,true)" \
  "set role anon; select * from public.agent_approvals" \
  "set role service_role; select private.issue_ticket_with_approval_at('00000000-0000-4000-8000-000000000001',decode(repeat('01',32),'hex'),gen_random_uuid(),'svc-private-issue-01',decode(repeat('02',32),'hex'),gen_random_uuid(),decode(repeat('03',32),'hex'),'v1',clock_timestamp())" \
  "set role service_role; select private.staff_queue_action_at('00000000-0000-4000-8000-0000000000a2','call_next',null,null,'svc-private-call-001',clock_timestamp())"; do
  if docker exec "$test_container" psql -v ON_ERROR_STOP=1 -U postgres -Atc "$denied" >/dev/null 2>&1; then
    echo "Staff RPC unexpectedly allowed: $denied" >&2
    exit 1
  fi
done
docker exec "$test_container" psql -v ON_ERROR_STOP=1 -U postgres -Atc \
  "set role service_role; select public.staff_queue_snapshot('00000000-0000-4000-8000-0000000000a4')" |
  grep -q '"FORBIDDEN"'
echo "PASS staff and approval RPC permissions"
node --experimental-strip-types tests/integration/rpc-signatures.mjs "$test_container"
