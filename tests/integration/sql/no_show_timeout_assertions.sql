-- Business Rules v1.3: manager-configurable no-show grace period (60-600 s).
-- 2031-01-07 is a Tuesday. 06:00Z = 14:00 KL (default hours 14:00-17:00).
do $$
declare
  s uuid := '00000000-0000-4000-8000-000000000001';
  staff uuid := '00000000-0000-4000-8000-0000000000a1';
  manager uuid := '00000000-0000-4000-8000-0000000000a2';
  stranger uuid := '00000000-0000-4000-8000-0000000000a4';
  fp bytea := decode(repeat('ab',32),'hex');
  r jsonb; v bigint; t uuid; tv bigint; n integer; rejected boolean;
begin
  if (select no_show_timeout_seconds from public.stations where id=s) <> 180 then
    raise exception 'default grace period is not 180'; end if;
  r := private.staff_queue_snapshot_at(staff,'2031-01-07 06:00:00+00');
  if (r->'queue'->>'noShowTimeoutSeconds')::integer <> 180 then
    raise exception 'snapshot lacks grace period: %', r->'queue'; end if;

  -- Only an active manager may change it.
  r := private.staff_set_no_show_timeout_at(staff,120,null,'2031-01-07 06:00:00+00');
  if r->>'code' <> 'FORBIDDEN' then raise exception 'staff changed grace: %', r; end if;
  r := private.staff_set_no_show_timeout_at(stranger,120,null,'2031-01-07 06:00:00+00');
  if r->>'code' <> 'FORBIDDEN' then raise exception 'stranger changed grace: %', r; end if;

  -- Range 60..600.
  r := private.staff_set_no_show_timeout_at(manager,59,null,'2031-01-07 06:00:00+00');
  if r->>'code' <> 'VALIDATION_ERROR' then raise exception '59 accepted'; end if;
  r := private.staff_set_no_show_timeout_at(manager,601,null,'2031-01-07 06:00:00+00');
  if r->>'code' <> 'VALIDATION_ERROR' then raise exception '601 accepted'; end if;
  r := private.staff_set_no_show_timeout_at(manager,null,null,'2031-01-07 06:00:00+00');
  if r->>'code' <> 'VALIDATION_ERROR' then raise exception 'null accepted'; end if;
  r := private.staff_set_no_show_timeout_at(manager,120,0,'2031-01-07 06:00:00+00');
  if r->>'reason' is distinct from 'STALE_VERSION' then raise exception 'stale version: %', r; end if;

  select version into v from public.stations where id=s;
  select count(*) into n from public.queue_events where action='set_no_show_timeout';
  r := private.staff_set_no_show_timeout_at(manager,60,v,'2031-01-07 06:00:00+00');
  if r->>'code' <> 'OK' or not (r->>'changed')::boolean
     or (r->'setting'->>'noShowTimeoutSeconds')::integer <> 60
     or (r->'setting'->>'version')::bigint <> v+1 then
    raise exception 'manager change: %', r; end if;
  if (select count(*) from public.queue_events where action='set_no_show_timeout') <> n+1 then
    raise exception 'change not audited'; end if;
  if (select metadata->>'from' from public.queue_events where action='set_no_show_timeout'
      order by created_at desc limit 1) <> '180' then
    raise exception 'audit lacks previous value'; end if;
  -- Same value is a no-op.
  r := private.staff_set_no_show_timeout_at(manager,60,null,'2031-01-07 06:00:00+00');
  if (r->>'changed')::boolean or (r->'setting'->>'version')::bigint <> v+1 then
    raise exception 'unchanged value bumped version'; end if;

  -- Skip follows the configured 60 s; skipEligibleAt reports it.
  r := private.issue_ticket_at(s,decode(repeat('0c01',16),'hex'),'noshow-issue-key-0001',fp,
    gen_random_uuid(),decode(repeat('0c11',16),'hex'),'v1','2031-01-07 06:00:00+00');
  if r->>'code' <> 'OK' then raise exception 'issue: %', r; end if;
  r := private.staff_queue_action_at(staff,'call_next',null,null,
    'noshow-call-key-00001','2031-01-07 06:01:00+00');
  if r->>'code' <> 'OK' or r->'ticket'->>'skipEligibleAt' <> '2031-01-07T06:02:00.000000Z' then
    raise exception 'call skipEligibleAt: %', r; end if;
  t := (r->'ticket'->>'id')::uuid;
  tv := (r->'ticket'->>'version')::bigint;
  r := private.staff_queue_snapshot_at(staff,'2031-01-07 06:01:10+00');
  if r->'queue'->'current'->>'skipEligibleAt' <> '2031-01-07T06:02:00.000000Z' then
    raise exception 'snapshot skipEligibleAt: %', r->'queue'->'current'; end if;

  -- Cannot change while a ticket is called.
  r := private.staff_set_no_show_timeout_at(manager,300,null,'2031-01-07 06:01:10+00');
  if r->>'reason' is distinct from 'SERVING_TICKET' then
    raise exception 'changed under called ticket: %', r; end if;

  r := private.staff_queue_action_at(staff,'skip',t,tv,
    'noshow-skip-early-0001','2031-01-07 06:01:59+00');
  if r->>'reason' is distinct from 'NO_SHOW_TIMER'
     or r->>'skipEligibleAt' <> '2031-01-07T06:02:00.000000Z' then
    raise exception 'early skip at 59 s: %', r; end if;
  -- The update trigger checks real database time, so move called_at 70 s into
  -- the past: accepted under a 60 s grace, it would be refused under 180 s.
  alter table public.tickets disable trigger tickets_enforce_transition;
  update public.tickets set called_at=clock_timestamp()-interval '70 seconds' where id=t;
  alter table public.tickets enable trigger tickets_enforce_transition;
  r := private.staff_queue_action_at(staff,'skip',t,tv,
    'noshow-skip-ontime-001','2031-01-07 06:02:00+00');
  if r->>'code' <> 'OK' or r->'ticket'->>'status' <> 'skipped' then
    raise exception 'skip at 60 s: %', r; end if;

  -- Table constraint rejects out-of-range values written directly.
  rejected := false;
  begin
    update public.stations set no_show_timeout_seconds=30 where id=s;
  exception when check_violation then rejected := true; end;
  if not rejected then raise exception 'out-of-range grace accepted'; end if;

  -- Restore the default for any later assertions.
  r := private.staff_set_no_show_timeout_at(manager,180,null,'2031-01-07 06:03:00+00');
  if r->>'code' <> 'OK' or not (r->>'changed')::boolean then raise exception 'restore: %', r; end if;
end $$;
