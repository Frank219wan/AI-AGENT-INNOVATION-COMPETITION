#!/usr/bin/env bash
# Concurrent staff commands against the disposable container from local-postgres.sh.
# Usage: staff-concurrency.sh <container> <scratch-dir>. Synthetic data only.
set -euo pipefail
container="$1"
out="$2/staff"
mkdir -p "$out"
station="00000000-0000-4000-8000-000000000001"
staff="00000000-0000-4000-8000-0000000000a1"
manager="00000000-0000-4000-8000-0000000000a2"
day="2030-12-22"

sql() { docker exec "$container" psql -v ON_ERROR_STOP=1 -U postgres -Atc "$1"; }

for n in 1 2 3; do
  sql "select private.issue_ticket_at('$station',decode(repeat('5c0$n',16),'hex'),
    'staff-conc-issue-000$n',decode(repeat('ab',32),'hex'),gen_random_uuid(),
    decode(repeat('5d0$n',16),'hex'),'v1','$day 06:0$n:00+00')" | grep -q '"OK"'
done

# 10 staff call_next commands with different keys: exactly one ticket is called.
pids=()
for n in $(seq 1 10); do
  actor="$staff"; [ $((n % 2)) -eq 0 ] && actor="$manager"
  (sql "select private.staff_queue_action_at('$actor','call_next',null,null,
    'staff-conc-call-$(printf '%04d' "$n")','$day 06:10:00+00')" > "$out/call-$n") &
  pids+=("$!")
done
for pid in "${pids[@]}"; do wait "$pid"; done
ok="$(grep -l '"code": "OK"' "$out"/call-* | wc -l | tr -d ' ')"
busy="$(grep -l 'CALLED_TICKET_EXISTS' "$out"/call-* | wc -l | tr -d ' ')"
if [ "$ok" != "1" ] || [ "$busy" != "9" ]; then
  echo "Concurrent call_next: $ok OK, $busy refused (want 1/9)" >&2
  exit 1
fi
called="$(sql "select display_number from public.tickets where station_id='$station' and status='called'")"
if [ "$called" != "A001" ]; then
  echo "Concurrent call_next did not call the FIFO head: $called" >&2
  exit 1
fi
echo "PASS 10 concurrent call_next: one call of the FIFO head, 9 conflicts"

ticket="$(sql "select id from public.tickets where station_id='$station' and status='called'")"
version="$(sql "select version from public.tickets where id='$ticket'")"
# 10 concurrent completes with the same expected version and different keys.
pids=()
for n in $(seq 1 10); do
  (sql "select private.staff_queue_action_at('$staff','complete','$ticket',$version,
    'staff-conc-done-$(printf '%04d' "$n")','$day 06:11:00+00')" > "$out/done-$n") &
  pids+=("$!")
done
for pid in "${pids[@]}"; do wait "$pid"; done
ok="$(grep -l '"code": "OK"' "$out"/done-* | wc -l | tr -d ' ')"
if [ "$ok" != "1" ] || [ "$(sql "select count(*) from public.queue_events where ticket_id='$ticket' and action='complete'")" != "1" ]; then
  echo "Concurrent complete accepted $ok writes" >&2
  exit 1
fi
echo "PASS 10 concurrent completes: one write, one audit event"

# 10 concurrent retries of one key: one call, nine replays of the same ticket.
pids=()
for n in $(seq 1 10); do
  (sql "select private.staff_queue_action_at('$staff','call_next',null,null,
    'staff-conc-same-key-01','$day 06:12:00+00')" > "$out/same-$n") &
  pids+=("$!")
done
for pid in "${pids[@]}"; do wait "$pid"; done
first="$(grep -l '"replay": false' "$out"/same-* | wc -l | tr -d ' ')"
replays="$(grep -l '"replay": true' "$out"/same-* | wc -l | tr -d ' ')"
if [ "$first" != "1" ] || [ "$replays" != "9" ]; then
  echo "Same-key call_next: $first first, $replays replays" >&2
  exit 1
fi
echo "PASS 10 concurrent same-key call_next: one call, 9 replays"
