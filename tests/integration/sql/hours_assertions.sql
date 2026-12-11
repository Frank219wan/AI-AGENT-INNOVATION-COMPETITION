-- Business Rules v1.2: manager-configurable daily hours on a synthetic station.
-- 2031-01-06 is a Monday. 02:00Z = 10:00 KL, 12:00Z = 20:00 KL, 13:00Z = 21:00 KL.
do $$
declare
  s uuid := '00000000-0000-4000-8000-000000000001';
  staff uuid := '00000000-0000-4000-8000-0000000000a1';
  manager uuid := '00000000-0000-4000-8000-0000000000a2';
  stranger uuid := '00000000-0000-4000-8000-0000000000a4';
  fp bytea := decode(repeat('ab',32),'hex');
  r jsonb; v bigint; t uuid; n integer; rejected boolean;
begin
  -- Only an active manager may change hours.
  r := private.staff_set_hours_at(staff,'09:00','21:00',null,'2031-01-06 02:00:00+00');
  if r->>'code' <> 'FORBIDDEN' then raise exception 'staff role changed hours: %', r; end if;
  r := private.staff_set_hours_at(stranger,'09:00','21:00',null,'2031-01-06 02:00:00+00');
  if r->>'code' <> 'FORBIDDEN' then raise exception 'stranger changed hours: %', r; end if;

  -- Malformed or inverted windows are rejected before any write.
  r := private.staff_set_hours_at(manager,'9:00','21:00',null,'2031-01-06 02:00:00+00');
  if r->>'code' <> 'VALIDATION_ERROR' then raise exception 'short time accepted'; end if;
  r := private.staff_set_hours_at(manager,'09:00','24:00',null,'2031-01-06 02:00:00+00');
  if r->>'code' <> 'VALIDATION_ERROR' then raise exception '24:00 accepted'; end if;
  r := private.staff_set_hours_at(manager,'17:00','14:00',null,'2031-01-06 02:00:00+00');
  if r->>'code' <> 'VALIDATION_ERROR' then raise exception 'inverted window accepted'; end if;
  r := private.staff_set_hours_at(manager,'14:00','14:00',null,'2031-01-06 02:00:00+00');
  if r->>'code' <> 'VALIDATION_ERROR' then raise exception 'empty window accepted'; end if;

  -- Stale expected version is refused (earlier test tickets expire first).
  r := private.staff_set_hours_at(manager,'09:00','21:00',0,'2031-01-06 02:00:00+00');
  if r->>'reason' is distinct from 'STALE_VERSION' then raise exception 'stale version accepted: %', r; end if;

  select version into v from public.stations where id=s;
  select count(*) into n from public.queue_events where action='set_hours';
  r := private.staff_set_hours_at(manager,'09:00','21:00',v,'2031-01-06 02:00:00+00');
  if r->>'code' <> 'OK' or not (r->>'changed')::boolean
     or r->'hours'->>'operatingStatus' <> 'open'
     or (r->'hours'->>'version')::bigint <> v+1
     or r->'hours'->'operatingHours'->'sunday'->0->>'close' <> '21:00' then
    raise exception 'manager hours change: %', r; end if;
  if (select count(*) from public.queue_events where action='set_hours') <> n+1 then
    raise exception 'hours change not audited'; end if;
  if (select metadata->'from'->>'close' from public.queue_events
      where action='set_hours' order by created_at desc limit 1) <> '17:00' then
    raise exception 'audit lacks previous window'; end if;

  r := private.staff_queue_snapshot_at(staff,'2031-01-06 02:00:00+00');
  if r->'queue'->'hours'->>'open' <> '09:00' or r->'queue'->'hours'->>'close' <> '21:00' then
    raise exception 'staff snapshot hours: %', r->'queue'->'hours'; end if;

  -- Same window again is an idempotent no-op.
  r := private.staff_set_hours_at(manager,'09:00','21:00',null,'2031-01-06 02:00:00+00');
  if (r->>'changed')::boolean or (r->'hours'->>'version')::bigint <> v+1 then
    raise exception 'unchanged hours bumped version'; end if;

  -- Open/close and issuance follow the stored window.
  if not public.station_is_open((select operating_hours from public.stations where id=s),'2031-01-06 01:00:00+00')
     or not public.station_is_open((select operating_hours from public.stations where id=s),'2031-01-06 12:59:59+00')
     or public.station_is_open((select operating_hours from public.stations where id=s),'2031-01-06 00:59:59+00')
     or public.station_is_open((select operating_hours from public.stations where id=s),'2031-01-06 13:00:00+00') then
    raise exception 'configured boundaries'; end if;
  r := private.issue_ticket_at(s,decode(repeat('0b01',16),'hex'),'hours-issue-key-0001',fp,
    gen_random_uuid(),decode(repeat('0b11',16),'hex'),'v1','2031-01-06 12:00:00+00');
  if r->>'code' <> 'OK' then raise exception '20:00 issue under 09-21 hours: %', r; end if;
  t := (r->'ticket'->>'id')::uuid;

  -- Hours cannot move while an unfinished ticket exists.
  r := private.staff_set_hours_at(manager,'08:00','20:00',null,'2031-01-06 12:30:00+00');
  if r->>'reason' is distinct from 'ACTIVE_TICKETS' then raise exception 'hours moved under active ticket: %', r; end if;
  if (select operating_hours->'monday'->0->>'close' from public.stations where id=s) <> '21:00' then
    raise exception 'refused change was written'; end if;

  -- Unfinished tickets expire at the configured close, not at 17:00.
  if private.expire_due_tickets_at(s,'2031-01-06 12:59:59+00') <> 0 then
    raise exception 'expired before configured close'; end if;
  if private.expire_due_tickets_at(s,'2031-01-06 13:00:00+00') <> 1 then
    raise exception 'not expired at configured close'; end if;
  if (select expired_at from public.tickets where id=t) <> '2031-01-06 13:00:00+00' then
    raise exception 'wrong expiration instant'; end if;
  r := private.issue_ticket_at(s,decode(repeat('0b02',16),'hex'),'hours-issue-key-0002',fp,
    gen_random_uuid(),decode(repeat('0b12',16),'hex'),'v1','2031-01-06 13:00:00+00');
  if r->>'code' <> 'STATION_CLOSED' then raise exception '21:00 issue allowed: %', r; end if;

  -- Table constraint rejects non-uniform or malformed hours written directly.
  rejected := false;
  begin
    update public.stations set operating_hours = jsonb_set(operating_hours,'{sunday,0,close}','"22:00"')
      where id=s;
  exception when check_violation then rejected := true; end;
  if not rejected then raise exception 'non-uniform hours accepted'; end if;

  -- Restore the competition default for any later assertions.
  r := private.staff_set_hours_at(manager,'14:00','17:00',null,'2031-01-06 14:00:00+00');
  if r->>'code' <> 'OK' then raise exception 'restore default: %', r; end if;
end $$;
