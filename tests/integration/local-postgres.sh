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
docker exec "$test_container" psql -v ON_ERROR_STOP=1 -U postgres -c   'create role anon; create role authenticated; create role service_role; create schema auth; create table auth.users(id uuid primary key);' >/dev/null
for migration in supabase/migrations/*.sql; do
  docker exec -i "$test_container" psql -v ON_ERROR_STOP=1 -U postgres < "$migration" >/dev/null
done
docker exec -i "$test_container" psql -v ON_ERROR_STOP=1 -U postgres < tests/integration/sql/seed.sql >/dev/null

issue() {
  local n="$1"
  local browser_hex token_hex
  browser_hex="$(printf '%064x' "$n")"
  token_hex="$(printf '%064x' "$((n + 10000))")"
  docker exec "$test_container" psql -v ON_ERROR_STOP=1 -U postgres -Atc     "select public.issue_ticket_atomic('00000000-0000-4000-8000-000000000001',decode('$browser_hex','hex'),'parallel-issue-$n',decode(repeat('ab',32),'hex'),gen_random_uuid(),decode('$token_hex','hex'),'v1')" 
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
  docker exec "$test_container" psql -v ON_ERROR_STOP=1 -U postgres -Atc "select public.issue_ticket_atomic('00000000-0000-4000-8000-000000000001',decode(lpad(to_hex(90000),64,'0'),'hex'),'concurrent-same-key-90000',decode(repeat('ab',32),'hex'),gen_random_uuid(),decode('$token_hex','hex'),'v1')"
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
echo "PASS SQL issuance, replay, recovery, policy, limits, rollback, projections"
docker exec "$test_container" psql -v ON_ERROR_STOP=1 -U postgres -c "delete from public.rate_limit_buckets" >/dev/null
node --experimental-strip-types tests/integration/token-db.mjs "$test_container"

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
echo "PASS RLS default-deny and RPC permission"
