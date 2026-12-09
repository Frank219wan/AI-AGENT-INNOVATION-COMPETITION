do $$
declare
  v_station uuid := '00000000-0000-4000-8000-000000000001';
  v_replay jsonb;
  v_result jsonb;
  v_original uuid;
  v_browser bytea;
  v_ticket_count integer;
  v_event_count integer;
  v_counter integer;
  v_agent_count integer;
  v_rate_count integer;
  v_rejected boolean;
  v_called_ticket uuid;
begin
  select count(*) into v_ticket_count from public.tickets;
  if v_ticket_count <> 71 then raise exception 'parallel ticket count %',v_ticket_count; end if;
  select count(*) into v_event_count from public.queue_events;
  if v_event_count <> 71 then raise exception 'parallel event count %',v_event_count; end if;
  select max(sequence_number) into v_counter from public.tickets;
  if v_counter <> 71 then raise exception 'parallel numbering %',v_counter; end if;
  if (select coalesce(sum(attempt_count),0) from public.rate_limit_buckets
      where scope='issue_browser' and subject_key=decode(lpad(to_hex(90000),64,'0'),'hex')) <> 1 then
    raise exception 'same-key replays consumed rate quota';
  end if;
  if right(public.current_queue_summary()->>'updatedAt',1) <> 'Z'
     or right(public.current_station_hours()->>'updatedAt',1) <> 'Z' then
    raise exception 'read projection is not UTC ISO';
  end if;
  if (timestamp with time zone '2026-12-08 15:59:59+00' at time zone 'Asia/Kuala_Lumpur')::date
     = (timestamp with time zone '2026-12-08 16:00:00+00' at time zone 'Asia/Kuala_Lumpur')::date then
    raise exception 'local-midnight rollover failed';
  end if;
  if not public.station_is_open(
    '{"wednesday":[{"open":"10:00","close":"18:00"}]}'::jsonb,
    '2026-12-09 02:00:00+00'::timestamptz) then
    raise exception 'opening boundary failed';
  end if;

  v_browser := decode(lpad(to_hex(1),64,'0'),'hex');
  select id into v_original from public.tickets where browser_credential_digest=v_browser;
  v_rejected := false;
  begin
    update public.tickets set status='completed',version=version+1,
      updated_at=clock_timestamp() where id=v_original;
  exception when others then v_rejected := true;
  end;
  if not v_rejected then raise exception 'invalid transition was accepted'; end if;
  v_replay := public.issue_ticket_atomic(v_station,v_browser,'parallel-issue-1',
    decode(repeat('ab',32),'hex'),gen_random_uuid(),decode(repeat('ee',32),'hex'),'v1');
  if v_replay->>'code' <> 'OK' or v_replay->>'replay' <> 'true'
     or (v_replay->>'ticketId')::uuid <> v_original
     or v_replay->>'tokenDigest' = repeat('ee',32) then
    raise exception 'idempotent replay failed: %',v_replay;
  end if;
  v_result := public.issue_ticket_atomic(v_station,v_browser,'parallel-issue-1',
    decode(repeat('ac',32),'hex'),gen_random_uuid(),decode(repeat('ed',32),'hex'),'v1');
  if v_result->>'code' <> 'CONFLICT' then
    raise exception 'same-owner changed payload disclosed replay: %',v_result;
  end if;
  if public.active_ticket_for_browser(encode(v_browser,'hex'))->>'id' <> v_original::text then
    raise exception 'same-browser recovery failed';
  end if;
  v_result := public.issue_ticket_atomic(v_station,v_browser,'new-key-for-browser-1',
    decode(repeat('ab',32),'hex'),gen_random_uuid(),decode(repeat('ef',32),'hex'),'v1');
  if v_result->>'reason' <> 'ACTIVE_TICKET' then raise exception 'active-ticket guard failed'; end if;
  v_result := public.issue_ticket_atomic(v_station,decode(lpad(to_hex(71),64,'0'),'hex'),
    'parallel-issue-1',decode(repeat('ab',32),'hex'),gen_random_uuid(),
    decode(lpad(to_hex(10071),64,'0'),'hex'),'v1');
  if v_result->>'code' <> 'OK' or v_result->>'replay' <> 'false'
     or (v_result->>'ticketId')::uuid = v_original then
    raise exception 'cross-browser key isolation failed: %',v_result;
  end if;

  update public.stations set issuance_paused=true,pause_reason='Synthetic pause' where id=v_station;
  v_result := public.issue_ticket_atomic(v_station,decode(lpad(to_hex(72),64,'0'),'hex'),
    'paused-attempt-72',decode(repeat('ab',32),'hex'),gen_random_uuid(),
    decode(lpad(to_hex(10072),64,'0'),'hex'),'v1');
  if v_result->>'code' <> 'ISSUANCE_PAUSED' then raise exception 'pause guard failed'; end if;
  update public.stations set issuance_paused=false,pause_reason=null,
    operating_hours='{"monday":[],"tuesday":[],"wednesday":[],"thursday":[],"friday":[],"saturday":[],"sunday":[]}'::jsonb
    where id=v_station;
  v_result := public.issue_ticket_atomic(v_station,decode(lpad(to_hex(72),64,'0'),'hex'),
    'closed-attempt-72',decode(repeat('ab',32),'hex'),gen_random_uuid(),
    decode(lpad(to_hex(10073),64,'0'),'hex'),'v1');
  if v_result->>'code' <> 'STATION_CLOSED' then raise exception 'closed guard failed'; end if;
  update public.stations set operating_hours=
    '{"monday":[{"open":"00:00","close":"23:59"}],"tuesday":[{"open":"00:00","close":"23:59"}],"wednesday":[{"open":"00:00","close":"23:59"}],"thursday":[{"open":"00:00","close":"23:59"}],"friday":[{"open":"00:00","close":"23:59"}],"saturday":[{"open":"00:00","close":"23:59"}],"sunday":[{"open":"00:00","close":"23:59"}]}'::jsonb
    where id=v_station;

  insert into public.tickets(id,station_id,operating_date,sequence_number,display_number,
    status,token_digest,token_key_version,browser_credential_digest)
  values(gen_random_uuid(),v_station,
    (clock_timestamp() at time zone 'Asia/Kuala_Lumpur')::date-1,1,'A001',
    'waiting',decode(lpad(to_hex(99901),64,'0'),'hex'),'v1',
    decode(lpad(to_hex(99902),64,'0'),'hex'));
  v_result := public.issue_ticket_atomic(v_station,decode(lpad(to_hex(73),64,'0'),'hex'),
    'prior-day-attempt',decode(repeat('ab',32),'hex'),gen_random_uuid(),
    decode(lpad(to_hex(10074),64,'0'),'hex'),'v1');
  if v_result->>'reason' <> 'PREVIOUS_DAY_QUEUE' then raise exception 'prior-day guard failed'; end if;
  update public.tickets set status='cancelled',version=version+1,updated_at=clock_timestamp()
    where token_digest=decode(lpad(to_hex(99901),64,'0'),'hex');
  v_result := public.issue_ticket_atomic(v_station,decode(lpad(to_hex(73),64,'0'),'hex'),
    'prior-day-attempt',decode(repeat('ab',32),'hex'),gen_random_uuid(),
    decode(lpad(to_hex(10074),64,'0'),'hex'),'v1');
  if v_result->>'code' <> 'OK' then raise exception 'prior-day drain failed'; end if;

  update public.daily_counters set next_sequence=1000 where station_id=v_station
    and operating_date=(clock_timestamp() at time zone 'Asia/Kuala_Lumpur')::date;
  v_result := public.issue_ticket_atomic(v_station,decode(lpad(to_hex(74),64,'0'),'hex'),
    'expand-number-1000',decode(repeat('ab',32),'hex'),gen_random_uuid(),
    decode(lpad(to_hex(10075),64,'0'),'hex'),'v1');
  if (select display_number from public.tickets where id=(v_result->>'ticketId')::uuid) <> 'A1000'
    then raise exception 'number expansion failed'; end if;

  -- A forced database exception must roll back ticket, counter and event together.
  select count(*) into v_ticket_count from public.tickets;
  select count(*) into v_event_count from public.queue_events;
  select next_sequence into v_counter from public.daily_counters
    where station_id=v_station and operating_date=(clock_timestamp() at time zone 'Asia/Kuala_Lumpur')::date;
  begin
    perform public.issue_ticket_atomic(v_station,decode(lpad(to_hex(75),64,'0'),'hex'),
      'rollback-attempt-75',decode(repeat('ab',32),'hex'),v_original,
      decode(lpad(to_hex(10076),64,'0'),'hex'),'v1');
    raise exception 'expected duplicate id failure';
  exception when unique_violation then null;
  end;
  if (select count(*) from public.tickets) <> v_ticket_count
     or (select count(*) from public.queue_events) <> v_event_count
     or (select next_sequence from public.daily_counters where station_id=v_station
       and operating_date=(clock_timestamp() at time zone 'Asia/Kuala_Lumpur')::date) <> v_counter
    then raise exception 'rollback consistency failed'; end if;

  v_called_ticket := gen_random_uuid();
  insert into public.tickets(id,station_id,operating_date,sequence_number,display_number,
    status,token_digest,token_key_version,browser_credential_digest,called_at)
  values(v_called_ticket,v_station,(clock_timestamp() at time zone 'Asia/Kuala_Lumpur')::date,
    2000,'A2000','called',decode(lpad(to_hex(99911),64,'0'),'hex'),'v1',
    decode(lpad(to_hex(99912),64,'0'),'hex'),clock_timestamp());
  v_rejected := false;
  begin
    update public.tickets set status='skipped',version=version+1,
      updated_at=clock_timestamp() where id=v_called_ticket;
  exception when others then v_rejected := true;
  end;
  if not v_rejected then raise exception 'early skip was accepted'; end if;
  delete from public.tickets where id=v_called_ticket;

  -- Agent fixed-minute limit: 10 accepted, 11th rejected.
  for v_agent_count in 1..11 loop
    v_result := public.charge_agent_request(v_station,decode(lpad(to_hex(99999),64,'0'),'hex'));
    if (v_agent_count<=10 and v_result->>'code'<>'OK')
      or (v_agent_count=11 and v_result->>'code'<>'RATE_LIMITED') then
      raise exception 'agent rate boundary %: %',v_agent_count,v_result;
    end if;
  end loop;

  -- Browser issuance: one issue, four active-ticket conflicts, sixth rate-limited.
  for v_rate_count in 1..6 loop
    v_result := public.issue_ticket_atomic(v_station,decode(lpad(to_hex(76),64,'0'),'hex'),
      'browser-limit-' || lpad(v_rate_count::text,3,'0'),
      decode(repeat('ab',32),'hex'),gen_random_uuid(),
      decode(lpad(to_hex(11000+v_rate_count),64,'0'),'hex'),'v1');
    if (v_rate_count=1 and v_result->>'code'<>'OK')
      or (v_rate_count between 2 and 5 and v_result->>'reason'<>'ACTIVE_TICKET')
      or (v_rate_count=6 and v_result->>'code'<>'RATE_LIMITED') then
      raise exception 'browser rate boundary %: %',v_rate_count,v_result;
    end if;
  end loop;
end $$;

-- Station limit in a fresh fixed-minute bucket; no separate station or process state.
delete from public.rate_limit_buckets where scope in ('issue_station','issue_browser');
do $$
declare
  v_station uuid := '00000000-0000-4000-8000-000000000001';
  v_result jsonb;
  v_n integer;
begin
  for v_n in 1..121 loop
    v_result := public.issue_ticket_atomic(v_station,
      decode(lpad(to_hex(20000+v_n),64,'0'),'hex'),
      'station-limit-' || lpad(v_n::text,4,'0'),decode(repeat('ab',32),'hex'),
      gen_random_uuid(),decode(lpad(to_hex(30000+v_n),64,'0'),'hex'),'v1');
    if (v_n<=120 and v_result->>'code'<>'OK')
       or (v_n=121 and v_result->>'code'<>'RATE_LIMITED') then
      raise exception 'station rate boundary %: %',v_n,v_result;
    end if;
  end loop;
end $$;
