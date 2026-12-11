-- Deterministic Business Rules v1.1 assertions in disposable PostgreSQL.
do $$
declare
  s uuid := '00000000-0000-4000-8000-000000000001';
  b bytea := decode(lpad(to_hex(1),64,'0'),'hex');
  fp bytea := decode(repeat('ab',32),'hex');
  r jsonb; t uuid; n integer; before_events integer; before_tickets integer;
  before_counter integer; rejected boolean;
begin
  if (select count(*) from public.tickets) <> 71 then raise exception 'concurrent ticket count'; end if;
  if (select count(*) from public.queue_events) <> 71 then raise exception 'concurrent event count'; end if;
  if (select max(sequence_number) from public.tickets) <> 71 then raise exception 'concurrent sequence'; end if;
  if (select coalesce(sum(attempt_count),0) from public.rate_limit_buckets
      where scope='issue_browser' and subject_key=decode(lpad(to_hex(90000),64,'0'),'hex')) <> 1 then
    raise exception 'replay consumed quota'; end if;
  if not public.station_is_open((select operating_hours from public.stations where id=s),'2030-12-09 06:00:00+00')
     or not public.station_is_open((select operating_hours from public.stations where id=s),'2030-12-09 08:59:59+00')
     or public.station_is_open((select operating_hours from public.stations where id=s),'2030-12-09 05:59:59+00')
     or public.station_is_open((select operating_hours from public.stations where id=s),'2030-12-09 09:00:00+00') then
    raise exception 'default 14:00-17:00 operating boundaries'; end if;
  r := private.issue_ticket_at(s,decode(repeat('a1',32),'hex'),'closed-before-open-0001',fp,gen_random_uuid(),decode(repeat('b1',32),'hex'),'v1','2030-12-09 05:59:59+00');
  if r->>'code'<>'STATION_CLOSED' then raise exception '13:59:59 accepted: %',r; end if;
  r := private.issue_ticket_at(s,decode(repeat('a2',32),'hex'),'last-open-second-0001',fp,gen_random_uuid(),decode(repeat('b2',32),'hex'),'v1','2030-12-09 08:59:59+00');
  if r->>'code'<>'OK' then raise exception '16:59:59 rejected: %',r; end if;
  r := private.issue_ticket_at(s,decode(repeat('a3',32),'hex'),'closed-at-closing-0001',fp,gen_random_uuid(),decode(repeat('b3',32),'hex'),'v1','2030-12-09 09:00:00+00');
  if r->>'code'<>'STATION_CLOSED' then raise exception '17:00 accepted: %',r; end if;
  if (select count(*) from public.tickets where status='expired') <> 72 then
    raise exception 'unfinished tickets did not expire'; end if;
  if (select count(*) from public.queue_events where action='expire') <> 72 then
    raise exception 'expiry events mismatch'; end if;
  if private.expire_due_tickets_at(s,'2030-12-09 09:00:00+00') <> 0 then
    raise exception 'expiry not idempotent'; end if;
  if public.active_ticket_for_browser(encode(b,'hex')) is not null then
    raise exception 'expired ticket recovered as active'; end if;
  select id into t from public.tickets where browser_credential_digest=b;
  if public.ticket_record_for_token(encode((select token_digest from public.tickets where id=t),'hex'))->'ticket'->>'status'<>'expired' then
    raise exception 'expired historical ticket hidden'; end if;
  r := private.issue_ticket_at(s,b,'parallel-issue-1',fp,gen_random_uuid(),decode(repeat('ee',32),'hex'),'v1','2030-12-09 09:00:01+00');
  if r->>'code'<>'OK' or r->>'replay'<>'true' or r->>'status'<>'expired' or (r->>'ticketId')::uuid<>t then
    raise exception 'historical replay failed: %',r; end if;
  r := private.issue_ticket_at(s,b,'parallel-issue-1',decode(repeat('ac',32),'hex'),gen_random_uuid(),decode(repeat('ef',32),'hex'),'v1','2030-12-09 09:00:01+00');
  if r->>'code'<>'CONFLICT' then raise exception 'replay payload ownership failed'; end if;
  rejected := false;
  begin
    update public.tickets set status='called',called_at='2030-12-09 09:00:01+00',version=version+1,updated_at='2030-12-09 09:00:01+00' where id=t;
  exception when others then rejected:=true; end;
  if not rejected then raise exception 'expired ticket restored'; end if;
  r := private.issue_ticket_at(s,b,'next-day-ticket-0001',fp,gen_random_uuid(),decode(repeat('bf',32),'hex'),'v1','2030-12-10 06:00:00+00');
  if r->>'code'<>'OK' or (select display_number from public.tickets where id=(r->>'ticketId')::uuid)<>'A001' then
    raise exception 'next-day A001 or prior-day guard: %',r; end if;
  if (select operating_date from public.tickets where id=t) <> date '2030-12-09' then
    raise exception 'history was changed'; end if;
  -- Completion before closing stays terminal when the close operation runs.
  r := private.issue_ticket_at(s,decode(repeat('c1',32),'hex'),'completed-ticket-0001',fp,gen_random_uuid(),decode(repeat('d1',32),'hex'),'v1','2030-12-11 06:00:00+00');
  t := (r->>'ticketId')::uuid;
  update public.tickets set status='called',called_at='2030-12-11 06:00:01+00',version=version+1,updated_at='2030-12-11 06:00:01+00' where id=t;
  update public.tickets set status='completed',completed_at='2030-12-11 06:00:02+00',version=version+1,updated_at='2030-12-11 06:00:02+00' where id=t;
  insert into public.tickets(id,station_id,operating_date,sequence_number,display_number,
    status,token_digest,token_key_version,browser_credential_digest,created_at,updated_at)
  values
    (gen_random_uuid(),s,date '2030-12-11',2001,'A2001','cancelled',
     decode(repeat('c2',32),'hex'),'v1',decode(repeat('c3',32),'hex'),
     '2030-12-11 06:00:00+00','2030-12-11 06:00:01+00'),
    (gen_random_uuid(),s,date '2030-12-11',2002,'A2002','skipped',
     decode(repeat('c4',32),'hex'),'v1',decode(repeat('c5',32),'hex'),
     '2030-12-11 06:00:00+00','2030-12-11 06:00:01+00');
  before_events := (select count(*) from public.queue_events where ticket_id=t and action='expire');
  perform private.expire_due_tickets_at(s,'2030-12-11 09:00:00+00');
  if (select status from public.tickets where id=t)<>'completed'
     or (select count(*) from public.queue_events where ticket_id=t and action='expire')<>before_events then
    raise exception 'completed ticket expired'; end if;
  if (select count(*) from public.tickets where operating_date=date '2030-12-11'
      and status in ('completed','cancelled','skipped'))<>3 then
    raise exception 'terminal history expired'; end if;
  if (select count(*) from public.tickets where operating_date=date '2030-12-10' and status='expired')<>1 then
    raise exception 'previous day ticket did not expire'; end if;
  if (select count(*) from public.tickets where status in ('waiting','called'))<>0 then
    raise exception 'stale active tickets remain'; end if;
  if (public.current_queue_summary()->>'waitingCount')::integer<>0
     or public.current_queue_summary()->>'currentlyCalled' is not null then
    raise exception 'queue summary includes stale tickets'; end if;
  if right(public.current_queue_summary()->>'updatedAt',1)<>'Z'
     or right(public.current_station_hours()->>'updatedAt',1)<>'Z' then
    raise exception 'UTC projection format'; end if;
  -- One new issue followed by four active-ticket conflicts consumes the browser quota.
  for n in 1..6 loop
    r := private.issue_ticket_at(s,decode(repeat('d2',32),'hex'),
      'browser-rate-' || lpad(n::text,4,'0'),fp,gen_random_uuid(),
      decode(lpad(to_hex(50000+n),64,'0'),'hex'),'v1','2030-12-13 06:00:00+00');
    if (n=1 and r->>'code'<>'OK') or
       (n between 2 and 5 and r->>'reason'<>'ACTIVE_TICKET') or
       (n=6 and r->>'code'<>'RATE_LIMITED') then
      raise exception 'browser rate boundary %: %',n,r; end if;
  end loop;
  for n in 1..11 loop
    r := public.charge_agent_request(s,decode(repeat('e2',32),'hex'));
    if (n<=10 and r->>'code'<>'OK') or (n=11 and r->>'code'<>'RATE_LIMITED') then
      raise exception 'agent rate boundary %: %',n,r; end if;
  end loop;
  -- A duplicate ticket UUID aborts all writes in the failed issuance savepoint.
  select count(*) into before_tickets from public.tickets;
  select count(*) into before_events from public.queue_events;
  select next_sequence into before_counter from public.daily_counters
    where station_id=s and operating_date=date '2030-12-13';
  rejected:=false;
  begin
    perform private.issue_ticket_at(s,decode(repeat('f2',32),'hex'),
      'rollback-ticket-0001',fp,t,decode(repeat('f3',32),'hex'),'v1','2030-12-13 06:00:00+00');
  exception when unique_violation then rejected:=true; end;
  if not rejected or (select count(*) from public.tickets)<>before_tickets
     or (select count(*) from public.queue_events)<>before_events
     or (select next_sequence from public.daily_counters where station_id=s
         and operating_date=date '2030-12-13')<>before_counter then
    raise exception 'failed issue was not rolled back'; end if;
end $$;

-- 120 requests/minute/station; all browser identities are independent.
delete from public.rate_limit_buckets where scope in ('issue_station','issue_browser');
do $$
declare s uuid := '00000000-0000-4000-8000-000000000001';
  r jsonb; n integer;
begin
  for n in 1..121 loop
    r := private.issue_ticket_at(s,decode(lpad(to_hex(20000+n),64,'0'),'hex'),
      'station-rate-' || lpad(n::text,4,'0'),decode(repeat('ab',32),'hex'),
      gen_random_uuid(),decode(lpad(to_hex(30000+n),64,'0'),'hex'),'v1',
      '2030-12-14 06:00:00+00');
    if (n<=120 and r->>'code'<>'OK') or
       (n=121 and r->>'code'<>'RATE_LIMITED') then
      raise exception 'station rate boundary %: %',n,r; end if;
  end loop;
end $$;
