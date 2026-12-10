-- Business Rules v1.1 corrective migration. Keep 001/002 immutable.
-- Fixed 14:00-17:00 Asia/Kuala_Lumpur hours and deterministic end-of-day expiry.
create schema if not exists private;
revoke all on schema private from public, anon, authenticated, service_role;

update public.stations
set operating_hours =
  '{"monday":[{"open":"14:00","close":"17:00"}],"tuesday":[{"open":"14:00","close":"17:00"}],"wednesday":[{"open":"14:00","close":"17:00"}],"thursday":[{"open":"14:00","close":"17:00"}],"friday":[{"open":"14:00","close":"17:00"}],"saturday":[{"open":"14:00","close":"17:00"}],"sunday":[{"open":"14:00","close":"17:00"}]}'::jsonb,
  version = version + 1,
  updated_at = clock_timestamp();
alter table public.stations add constraint stations_fixed_competition_hours check (
  operating_hours =
  '{"monday":[{"open":"14:00","close":"17:00"}],"tuesday":[{"open":"14:00","close":"17:00"}],"wednesday":[{"open":"14:00","close":"17:00"}],"thursday":[{"open":"14:00","close":"17:00"}],"friday":[{"open":"14:00","close":"17:00"}],"saturday":[{"open":"14:00","close":"17:00"}],"sunday":[{"open":"14:00","close":"17:00"}]}'::jsonb
);
alter table public.tickets drop constraint tickets_status_check;
alter table public.tickets add constraint tickets_status_check
  check (status in ('waiting','called','completed','skipped','cancelled','expired'));
alter table public.tickets add column expired_at timestamptz;
alter table public.tickets add constraint tickets_expired_has_time
  check (status <> 'expired' or expired_at is not null);

create or replace function public.station_is_open(p_hours jsonb, p_at timestamptz)
returns boolean language sql stable set search_path = ''
as $$
  select (p_at at time zone 'Asia/Kuala_Lumpur')::time >= time '14:00'
     and (p_at at time zone 'Asia/Kuala_Lumpur')::time < time '17:00'
$$;

create or replace function public.enforce_ticket_update()
returns trigger language plpgsql set search_path = ''
as $$
declare v_close timestamptz;
begin
  v_close := ((old.operating_date + time '17:00') at time zone 'Asia/Kuala_Lumpur');
  if new.id <> old.id or new.station_id <> old.station_id
     or new.operating_date <> old.operating_date
     or new.sequence_number <> old.sequence_number
     or new.display_number <> old.display_number
     or new.token_digest <> old.token_digest
     or new.token_key_version <> old.token_key_version
     or new.browser_credential_digest <> old.browser_credential_digest then
    raise exception 'immutable ticket identity';
  end if;
  if not (
    (old.status='waiting' and new.status in ('called','cancelled','expired'))
    or (old.status='called' and new.status in ('called','completed','skipped','expired'))
  ) then
    raise exception 'invalid ticket transition';
  end if;
  if new.status='expired' then
    if new.expired_at is distinct from v_close or new.updated_at < v_close then
      raise exception 'expiration must be effective at local closing';
    end if;
  elsif new.expired_at is distinct from old.expired_at then
    raise exception 'expiration time is immutable';
  end if;
  if new.status <> 'expired' and
     (new.updated_at >= v_close or clock_timestamp() >= v_close) then
    raise exception 'ticket action after closing';
  end if;
  if old.status='waiting' and new.status='called' then
    if new.called_at is null then raise exception 'initial call time required'; end if;
  elsif new.called_at is distinct from old.called_at then
    raise exception 'initial call time is immutable';
  end if;
  if old.status='called' and new.status='skipped'
     and clock_timestamp() < old.called_at + interval '180 seconds' then
    raise exception 'skip before no-show timeout';
  end if;
  if new.version <> old.version+1 then raise exception 'ticket version must increment'; end if;
  if new.updated_at < old.updated_at then raise exception 'ticket timestamp cannot go backwards'; end if;
  return new;
end $$;

-- This owner-only function accepts an explicit clock for deterministic local tests.
-- It is inaccessible to service_role; public wrappers always pass database time.
create function private.expire_due_tickets_at(p_station_id uuid,p_as_of timestamptz)
returns integer language plpgsql set search_path = ''
as $$
declare
  v_ticket public.tickets%rowtype;
  v_count integer := 0;
  v_close timestamptz;
begin
  perform 1 from public.stations where id=p_station_id for no key update;
  if not found then return 0; end if;
  for v_ticket in
    select * from public.tickets where station_id=p_station_id
      and status in ('waiting','called')
      and p_as_of >= ((operating_date + time '17:00') at time zone 'Asia/Kuala_Lumpur')
    order by operating_date,sequence_number,id for update
  loop
    v_close := ((v_ticket.operating_date + time '17:00') at time zone 'Asia/Kuala_Lumpur');
    update public.tickets set status='expired',expired_at=v_close,
      version=version+1,updated_at=p_as_of where id=v_ticket.id;
    insert into public.queue_events
      (station_id,ticket_id,actor_type,action,from_status,to_status,metadata,created_at)
    values (p_station_id,v_ticket.id,'system','expire',v_ticket.status,'expired',
      jsonb_build_object('effectiveAt',public.utc_iso(v_close)),p_as_of);
    v_count := v_count + 1;
  end loop;
  if v_count > 0 then
    update public.stations set version=version+v_count,updated_at=p_as_of
      where id=p_station_id;
  end if;
  return v_count;
end $$;
revoke all on function private.expire_due_tickets_at(uuid,timestamptz)
  from public, anon, authenticated, service_role;

create function public.expire_due_tickets(p_station_id uuid)
returns integer language plpgsql security definer set search_path = ''
as $$
begin
  return private.expire_due_tickets_at(p_station_id,clock_timestamp());
end $$;
revoke all on function public.expire_due_tickets(uuid) from public, anon, authenticated;
grant execute on function public.expire_due_tickets(uuid) to service_role;

-- Internal clock-parametrized issuance is callable only by the database owner.
-- The public RPC below preserves the original signature and uses database time.
create function private.issue_ticket_at(
  p_station_id uuid, p_browser_digest bytea, p_idempotency_key text,
  p_fingerprint bytea, p_ticket_id uuid, p_token_digest bytea, p_key_version text,
  p_as_of timestamptz
) returns jsonb language plpgsql set search_path = ''
as $$
declare
  v_minute timestamptz;
  v_retry_after integer;
  v_local timestamp;
  v_day date;
  v_station public.stations%rowtype;
  v_claim public.issue_idempotency%rowtype;
  v_ticket public.tickets%rowtype;
  v_seq integer;
  v_browser_count integer;
  v_station_count integer;
begin
  if octet_length(p_browser_digest) <> 32 or octet_length(p_fingerprint) <> 32
     or octet_length(p_token_digest) <> 32
     or char_length(p_idempotency_key) not between 16 and 128
     or p_key_version !~ '^v[1-9][0-9]*$' then
    return jsonb_build_object('code','VALIDATION_ERROR');
  end if;
  -- Lock the station and resolve all due expirations before replay or issue.
  perform private.expire_due_tickets_at(p_station_id,p_as_of);
  select * into v_station from public.stations where id=p_station_id;
  if not found then return jsonb_build_object('code','NOT_FOUND'); end if;

  insert into public.issue_idempotency
    (station_id,browser_credential_digest,idempotency_key,request_fingerprint)
  values (p_station_id,p_browser_digest,p_idempotency_key,p_fingerprint)
  on conflict do nothing;
  if not found then
    select * into v_claim from public.issue_idempotency
    where station_id=p_station_id and browser_credential_digest=p_browser_digest
      and idempotency_key=p_idempotency_key;
    if v_claim.request_fingerprint is distinct from p_fingerprint then
      return jsonb_build_object('code','CONFLICT');
    end if;
    select * into v_ticket from public.tickets where id=v_claim.ticket_id;
    if not found then return jsonb_build_object('code','INTERNAL_ERROR'); end if;
    return jsonb_build_object('code','OK','replay',true,'ticketId',v_ticket.id,
      'tokenDigest',encode(v_ticket.token_digest,'hex'),'keyVersion',v_ticket.token_key_version,
      'status',v_ticket.status);
  end if;

  v_minute := date_trunc('minute',p_as_of);
  v_retry_after := greatest(1,ceil(extract(epoch from v_minute+interval '1 minute'-p_as_of))::integer);
  v_station_count := public.charge_rate_bucket(
    'issue_station',p_station_id,decode(repeat('00',32),'hex'),120,v_minute);
  v_browser_count := public.charge_rate_bucket(
    'issue_browser',p_station_id,p_browser_digest,5,v_minute);
  if v_station_count > 120 or v_browser_count > 5 then
    delete from public.issue_idempotency where station_id=p_station_id
      and browser_credential_digest=p_browser_digest and idempotency_key=p_idempotency_key;
    return jsonb_build_object('code','RATE_LIMITED','retryAfter',v_retry_after);
  end if;

  v_local := p_as_of at time zone 'Asia/Kuala_Lumpur';
  v_day := v_local::date;
  if v_station.issuance_paused then
    delete from public.issue_idempotency where station_id=p_station_id
      and browser_credential_digest=p_browser_digest and idempotency_key=p_idempotency_key;
    return jsonb_build_object('code','ISSUANCE_PAUSED');
  end if;
  if not public.station_is_open(v_station.operating_hours,p_as_of) then
    delete from public.issue_idempotency where station_id=p_station_id
      and browser_credential_digest=p_browser_digest and idempotency_key=p_idempotency_key;
    return jsonb_build_object('code','STATION_CLOSED');
  end if;
  if exists(select 1 from public.tickets where station_id=p_station_id
      and browser_credential_digest=p_browser_digest and status in ('waiting','called')) then
    delete from public.issue_idempotency where station_id=p_station_id
      and browser_credential_digest=p_browser_digest and idempotency_key=p_idempotency_key;
    return jsonb_build_object('code','CONFLICT','reason','ACTIVE_TICKET');
  end if;

  insert into public.daily_counters(station_id,operating_date,next_sequence)
    values (p_station_id,v_day,1) on conflict do nothing;
  select next_sequence into v_seq from public.daily_counters
    where station_id=p_station_id and operating_date=v_day for update;
  update public.daily_counters set next_sequence=v_seq+1
    where station_id=p_station_id and operating_date=v_day;
  insert into public.tickets(id,station_id,operating_date,sequence_number,display_number,
    status,token_digest,token_key_version,browser_credential_digest,created_at,updated_at)
  values (p_ticket_id,p_station_id,v_day,v_seq,
    'A' || repeat('0',greatest(0,3-length(v_seq::text))) || v_seq::text,
    'waiting',p_token_digest,p_key_version,p_browser_digest,p_as_of,p_as_of);
  update public.issue_idempotency set ticket_id=p_ticket_id
    where station_id=p_station_id and browser_credential_digest=p_browser_digest
      and idempotency_key=p_idempotency_key;
  insert into public.queue_events(station_id,ticket_id,actor_type,action,to_status,created_at)
    values (p_station_id,p_ticket_id,'browser','issue','waiting',p_as_of);
  update public.stations set version=version+1,updated_at=p_as_of where id=p_station_id;
  return jsonb_build_object('code','OK','replay',false,'ticketId',p_ticket_id,
    'tokenDigest',encode(p_token_digest,'hex'),'keyVersion',p_key_version,'status','waiting');
end $$;
revoke all on function private.issue_ticket_at(uuid,bytea,text,bytea,uuid,bytea,text,timestamptz)
  from public, anon, authenticated, service_role;

create or replace function public.issue_ticket_atomic(
  p_station_id uuid, p_browser_digest bytea, p_idempotency_key text,
  p_fingerprint bytea, p_ticket_id uuid, p_token_digest bytea, p_key_version text
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
begin
  return private.issue_ticket_at(p_station_id,p_browser_digest,p_idempotency_key,
    p_fingerprint,p_ticket_id,p_token_digest,p_key_version,clock_timestamp());
end $$;

create or replace function public.current_station_hours()
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare v_station public.stations%rowtype; v_status text; v_now timestamptz := clock_timestamp();
begin
  select * into v_station from public.stations limit 1;
  if not found then return null; end if;
  perform private.expire_due_tickets_at(v_station.id,v_now);
  select * into v_station from public.stations where id=v_station.id;
  v_status := case when v_station.issuance_paused then 'paused'
    when public.station_is_open(v_station.operating_hours,v_now) then 'open'
    else 'closed' end;
  return jsonb_build_object(
    'stationId',v_station.id,'name',v_station.name,
    'timezone','Asia/Kuala_Lumpur','operatingHours',v_station.operating_hours,
    'operatingStatus',v_status,'pauseReason',v_station.pause_reason,
    'version',v_station.version,'updatedAt',public.utc_iso(v_station.updated_at));
end $$;

create or replace function public.current_queue_summary()
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_station public.stations%rowtype;
  v_now timestamptz := clock_timestamp();
  v_date date := (v_now at time zone 'Asia/Kuala_Lumpur')::date;
  v_status text;
  v_called text;
  v_waiting integer;
  v_announcement text;
begin
  select * into v_station from public.stations limit 1;
  if not found then return null; end if;
  perform private.expire_due_tickets_at(v_station.id,v_now);
  select * into v_station from public.stations where id=v_station.id;
  v_status := case when v_station.issuance_paused then 'paused'
    when public.station_is_open(v_station.operating_hours,v_now) then 'open'
    else 'closed' end;
  select display_number into v_called from public.tickets
    where station_id=v_station.id and status='called' limit 1;
  select count(*)::integer into v_waiting from public.tickets
    where station_id=v_station.id and operating_date=v_date and status='waiting';
  select text into v_announcement from public.announcements
    where station_id=v_station.id and status='published'
    order by published_at desc nulls last limit 1;
  return jsonb_build_object(
    'stationId',v_station.id,'stationName',v_station.name,'operatingDate',v_date,
    'operatingStatus',v_status,'pauseReason',v_station.pause_reason,
    'currentlyCalled',v_called,'waitingCount',v_waiting,
    'announcement',v_announcement,'updatedAt',public.utc_iso(v_station.updated_at),
    'version',v_station.version);
end $$;

create or replace function public.active_ticket_for_browser(p_digest_hex text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare v_ticket public.tickets%rowtype; v_station_id uuid;
begin
  if p_digest_hex !~ '^[0-9a-f]{64}$' then return null; end if;
  select id into v_station_id from public.stations limit 1;
  if v_station_id is null then return null; end if;
  perform private.expire_due_tickets_at(v_station_id,clock_timestamp());
  select * into v_ticket from public.tickets where
    browser_credential_digest=decode(p_digest_hex,'hex')
    and status in ('waiting','called') limit 1;
  if not found then return null; end if;
  return public.project_ticket(v_ticket);
end $$;

create or replace function public.ticket_record_for_token(p_digest_hex text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare v_ticket public.tickets%rowtype; v_station_id uuid;
begin
  if p_digest_hex !~ '^[0-9a-f]{64}$' then return null; end if;
  select id into v_station_id from public.stations limit 1;
  if v_station_id is null then return null; end if;
  perform private.expire_due_tickets_at(v_station_id,clock_timestamp());
  select * into v_ticket from public.tickets
    where token_digest=decode(p_digest_hex,'hex') limit 1;
  if not found then return null; end if;
  return jsonb_build_object('stationId',v_ticket.station_id,
    'keyVersion',v_ticket.token_key_version,
    'tokenDigest',encode(v_ticket.token_digest,'hex'),
    'ticket',public.project_ticket(v_ticket));
end $$;
-- The helper alone cannot enforce effective expiration, so clients use boundary RPCs.
revoke execute on function public.project_ticket(public.tickets) from service_role;
