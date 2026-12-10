-- Staff queue operations on a synthetic station with an owner-only explicit clock.
-- 2030-12-20 06:00Z is 14:00 Asia/Kuala_Lumpur; 09:00Z is the 17:00 close.
insert into auth.users(id) values
  ('00000000-0000-4000-8000-0000000000a1'),
  ('00000000-0000-4000-8000-0000000000a2'),
  ('00000000-0000-4000-8000-0000000000a3'),
  ('00000000-0000-4000-8000-0000000000a4')
on conflict do nothing;
insert into public.staff_members(auth_user_id,station_id,role,active) values
  ('00000000-0000-4000-8000-0000000000a1','00000000-0000-4000-8000-000000000001','staff',true),
  ('00000000-0000-4000-8000-0000000000a2','00000000-0000-4000-8000-000000000001','manager',true),
  ('00000000-0000-4000-8000-0000000000a3','00000000-0000-4000-8000-000000000001','staff',false)
on conflict do nothing;

do $$
declare
  s uuid := '00000000-0000-4000-8000-000000000001';
  staff uuid := '00000000-0000-4000-8000-0000000000a1';
  manager uuid := '00000000-0000-4000-8000-0000000000a2';
  inactive uuid := '00000000-0000-4000-8000-0000000000a3';
  stranger uuid := '00000000-0000-4000-8000-0000000000a4';
  fp bytea := decode(repeat('ab',32),'hex');
  r jsonb;
  t1 uuid; t2 uuid; t3 uuid;
  v_version bigint;
  v_station_version bigint;
  v_events integer;
begin
  -- Authorization: inactive staff and non-members are refused before any read.
  r := private.staff_queue_snapshot_at(inactive,'2030-12-20 06:00:00+00');
  if r->>'code' <> 'FORBIDDEN' then raise exception 'inactive snapshot: %',r; end if;
  r := private.staff_queue_action_at(stranger,'call_next',null,null,
    'staff-stranger-key-01','2030-12-20 06:00:00+00');
  if r->>'code' <> 'FORBIDDEN' then raise exception 'stranger action: %',r; end if;
  r := private.staff_set_issuance_at(inactive,true,'Break',null,'2030-12-20 06:00:00+00');
  if r->>'code' <> 'FORBIDDEN' then raise exception 'inactive pause: %',r; end if;

  -- Input validation.
  r := private.staff_queue_action_at(staff,'reorder',null,null,
    'staff-bad-action-key1','2030-12-20 06:00:00+00');
  if r->>'code' <> 'VALIDATION_ERROR' then raise exception 'unknown action: %',r; end if;
  r := private.staff_queue_action_at(staff,'complete',null,0,
    'staff-bad-action-key2','2030-12-20 06:00:00+00');
  if r->>'code' <> 'VALIDATION_ERROR' then raise exception 'missing ticket: %',r; end if;
  r := private.staff_queue_action_at(staff,'call_next',gen_random_uuid(),null,
    'staff-bad-action-key3','2030-12-20 06:00:00+00');
  if r->>'code' <> 'VALIDATION_ERROR' then raise exception 'call_next ticket: %',r; end if;

  r := private.staff_queue_action_at(staff,'call_next',null,null,
    'staff-empty-queue-001','2030-12-20 06:00:00+00');
  if r->>'code' <> 'CONFLICT' or r->>'reason' <> 'QUEUE_EMPTY' then
    raise exception 'empty queue: %',r; end if;

  -- Three waiting tickets.
  r := private.issue_ticket_at(s,decode(repeat('5e01',16),'hex'),'staff-issue-key-0001',fp,
    gen_random_uuid(),decode(repeat('5f01',16),'hex'),'v1','2030-12-20 06:01:00+00');
  t1 := (r->>'ticketId')::uuid;
  r := private.issue_ticket_at(s,decode(repeat('5e02',16),'hex'),'staff-issue-key-0002',fp,
    gen_random_uuid(),decode(repeat('5f02',16),'hex'),'v1','2030-12-20 06:01:10+00');
  t2 := (r->>'ticketId')::uuid;
  r := private.issue_ticket_at(s,decode(repeat('5e03',16),'hex'),'staff-issue-key-0003',fp,
    gen_random_uuid(),decode(repeat('5f03',16),'hex'),'v1','2030-12-20 06:01:20+00');
  t3 := (r->>'ticketId')::uuid;
  if t1 is null or t2 is null or t3 is null then raise exception 'staff test issue failed'; end if;

  r := private.staff_queue_snapshot_at(staff,'2030-12-20 06:02:00+00');
  if r->>'code' <> 'OK' or r->>'role' <> 'staff'
     or (r->'queue'->>'waitingCount')::int <> 3
     or jsonb_array_length(r->'queue'->'waiting') <> 3
     or (r->'queue'->'waiting'->0->>'id')::uuid <> t1
     or r->'queue'->'current' <> 'null'::jsonb
     or r::text like '%digest%' or r::text like '%token%' then
    raise exception 'snapshot: %',r; end if;

  -- call_next takes the FIFO head.
  select version into v_station_version from public.stations where id=s;
  r := private.staff_queue_action_at(staff,'call_next',null,null,
    'staff-call-key-000001','2030-12-20 06:03:00+00');
  if r->>'code' <> 'OK' or r->>'replay' <> 'false' or (r->'ticket'->>'id')::uuid <> t1
     or r->'ticket'->>'status' <> 'called'
     or r->'ticket'->>'calledAt' <> '2030-12-20T06:03:00.000000Z'
     or r->'ticket'->>'skipEligibleAt' <> '2030-12-20T06:06:00.000000Z'
     or (r->>'queueVersion')::bigint <> v_station_version + 1 then
    raise exception 'call_next: %',r; end if;

  -- Exact replay returns the same ticket and writes nothing.
  r := private.staff_queue_action_at(staff,'call_next',null,null,
    'staff-call-key-000001','2030-12-20 06:03:05+00');
  if r->>'code' <> 'OK' or r->>'replay' <> 'true' or (r->'ticket'->>'id')::uuid <> t1 then
    raise exception 'call replay: %',r; end if;
  if (select count(*) from public.queue_events where ticket_id=t1 and action='call') <> 1 then
    raise exception 'replay duplicated call event'; end if;
  -- Same key, different command.
  r := private.staff_queue_action_at(staff,'complete',t1,1,
    'staff-call-key-000001','2030-12-20 06:03:05+00');
  if r->>'code' <> 'CONFLICT' or r->>'reason' <> 'IDEMPOTENCY_MISMATCH' then
    raise exception 'key reuse: %',r; end if;

  -- Second call while one is called: no double-call (other staff, new key).
  r := private.staff_queue_action_at(manager,'call_next',null,null,
    'staff-call-key-000002','2030-12-20 06:03:10+00');
  if r->>'code' <> 'CONFLICT' or r->>'reason' <> 'CALLED_TICKET_EXISTS' then
    raise exception 'double call: %',r; end if;

  -- Recall keeps the initial called_at.
  select version into v_version from public.tickets where id=t1;
  r := private.staff_queue_action_at(staff,'recall',t1,v_version,
    'staff-recall-key-0001','2030-12-20 06:04:00+00');
  if r->>'code' <> 'OK' or r->'ticket'->>'calledAt' <> '2030-12-20T06:03:00.000000Z'
     or (r->'ticket'->>'version')::bigint <> v_version + 1 then
    raise exception 'recall: %',r; end if;

  -- Stale version.
  r := private.staff_queue_action_at(staff,'complete',t1,v_version,
    'staff-stale-key-00001','2030-12-20 06:04:10+00');
  if r->>'code' <> 'CONFLICT' or r->>'reason' <> 'STALE_VERSION' then
    raise exception 'stale complete: %',r; end if;

  -- Skip before 180 seconds from the initial call is refused, even after recall.
  r := private.staff_queue_action_at(staff,'skip',t1,v_version+1,
    'staff-skip-early-0001','2030-12-20 06:05:59+00');
  if r->>'code' <> 'CONFLICT' or r->>'reason' <> 'NO_SHOW_TIMER'
     or r->>'skipEligibleAt' <> '2030-12-20T06:06:00.000000Z' then
    raise exception 'early skip: %',r; end if;

  -- Complete the called ticket.
  r := private.staff_queue_action_at(manager,'complete',t1,v_version+1,
    'staff-complete-key-01','2030-12-20 06:05:00+00');
  if r->>'code' <> 'OK' or r->'ticket'->>'status' <> 'completed'
     or r->'ticket'->>'completedAt' <> '2030-12-20T06:05:00.000000Z' then
    raise exception 'complete: %',r; end if;
  r := private.staff_queue_action_at(staff,'recall',t1,v_version+2,
    'staff-terminal-key-01','2030-12-20 06:05:10+00');
  if r->>'code' <> 'CONFLICT' or r->>'reason' <> 'NOT_CALLED' then
    raise exception 'terminal recall: %',r; end if;

  -- Waiting tickets cannot be completed/skipped directly.
  r := private.staff_queue_action_at(staff,'complete',t3,0,
    'staff-waiting-done-01','2030-12-20 06:05:10+00');
  if r->>'code' <> 'CONFLICT' or r->>'reason' <> 'NOT_CALLED' then
    raise exception 'complete waiting: %',r; end if;

  -- Next call takes t2 (FIFO), then skip after the timer. The trigger checks
  -- real database time, so the owner-only setup moves called_at into the past.
  r := private.staff_queue_action_at(staff,'call_next',null,null,
    'staff-call-key-000003','2030-12-20 06:06:00+00');
  if (r->'ticket'->>'id')::uuid <> t2 then raise exception 'FIFO call: %',r; end if;
  alter table public.tickets disable trigger tickets_enforce_transition;
  update public.tickets set called_at=clock_timestamp()-interval '1 hour' where id=t2;
  alter table public.tickets enable trigger tickets_enforce_transition;
  r := private.staff_queue_action_at(staff,'skip',t2,1,
    'staff-skip-key-000001','2030-12-20 06:10:00+00');
  if r->>'code' <> 'OK' or r->'ticket'->>'status' <> 'skipped' then
    raise exception 'skip: %',r; end if;

  -- Audit: one staff event per accepted write, with the actor id.
  select count(*) into v_events from public.queue_events
    where actor_type='staff' and ticket_id in (t1,t2);
  if v_events <> 5 then raise exception 'staff events: %',v_events; end if;
  if exists(select 1 from public.queue_events where actor_type='staff'
      and ticket_id in (t1,t2) and actor_id is null) then
    raise exception 'staff event missing actor'; end if;

  -- Pause blocks issuance but not staff progress; repeating is a no-op.
  select version into v_station_version from public.stations where id=s;
  r := private.staff_set_issuance_at(staff,true,'',null,'2030-12-20 06:11:00+00');
  if r->>'code' <> 'VALIDATION_ERROR' then raise exception 'pause no reason: %',r; end if;
  r := private.staff_set_issuance_at(staff,true,'Short break',v_station_version - 1,
    '2030-12-20 06:11:00+00');
  if r->>'code' <> 'CONFLICT' or r->>'reason' <> 'STALE_VERSION' then
    raise exception 'stale pause: %',r; end if;
  r := private.staff_set_issuance_at(staff,true,'  Short break ',v_station_version,
    '2030-12-20 06:11:00+00');
  if r->>'code' <> 'OK' or r->>'changed' <> 'true'
     or r->'status'->>'operatingStatus' <> 'paused'
     or r->'status'->>'pauseReason' <> 'Short break' then
    raise exception 'pause: %',r; end if;
  r := private.staff_set_issuance_at(staff,true,'Short break',null,'2030-12-20 06:11:30+00');
  if r->>'changed' <> 'false' then raise exception 'pause repeat: %',r; end if;
  r := private.issue_ticket_at(s,decode(repeat('5e04',16),'hex'),'staff-issue-key-0004',fp,
    gen_random_uuid(),decode(repeat('5f04',16),'hex'),'v1','2030-12-20 06:12:00+00');
  if r->>'code' <> 'ISSUANCE_PAUSED' then raise exception 'paused issue: %',r; end if;
  r := private.staff_queue_action_at(staff,'call_next',null,null,
    'staff-call-key-000004','2030-12-20 06:12:00+00');
  if r->>'code' <> 'OK' or (r->'ticket'->>'id')::uuid <> t3 then
    raise exception 'call while paused: %',r; end if;
  r := private.staff_set_issuance_at(manager,false,'ignored',null,'2030-12-20 06:13:00+00');
  if r->>'code' <> 'OK' or r->'status'->>'pauseReason' is not null
     or r->'status'->>'operatingStatus' <> 'open' then
    raise exception 'resume: %',r; end if;
  if (select count(*) from public.queue_events where station_id=s
      and action in ('pause_issuance','resume_issuance')
      and created_at between '2030-12-20 06:00:00+00' and '2030-12-20 07:00:00+00') <> 2 then
    raise exception 'pause events'; end if;

  -- At 17:00 the called ticket expires first; staff cannot complete it.
  r := private.staff_queue_action_at(staff,'complete',t3,1,
    'staff-late-complete-1','2030-12-20 09:00:00+00');
  if r->>'code' <> 'CONFLICT' or r->>'reason' <> 'TICKET_EXPIRED' then
    raise exception 'complete after close: %',r; end if;
  r := private.staff_queue_action_at(staff,'call_next',null,null,
    'staff-late-call-key-1','2030-12-20 09:00:00+00');
  if r->>'code' <> 'STATION_CLOSED' then raise exception 'call after close: %',r; end if;
  r := private.staff_queue_snapshot_at(manager,'2030-12-20 09:00:01+00');
  if r->'queue'->>'operatingStatus' <> 'closed' or r->'queue'->'current' <> 'null'::jsonb
     or (r->'queue'->'counts'->>'expired')::int <> 1
     or (r->'queue'->'counts'->>'completed')::int <> 1
     or (r->'queue'->'counts'->>'skipped')::int <> 1 then
    raise exception 'closing snapshot: %',r; end if;

  -- Deactivation takes effect on the next command.
  update public.staff_members set active=false where auth_user_id=staff;
  r := private.staff_queue_action_at(staff,'call_next',null,null,
    'staff-deactivated-key','2030-12-21 06:00:00+00');
  if r->>'code' <> 'FORBIDDEN' then raise exception 'deactivated: %',r; end if;
  update public.staff_members set active=true where auth_user_id=staff;
end $$;
