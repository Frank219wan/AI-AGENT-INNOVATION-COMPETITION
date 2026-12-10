-- Student backend correction: take database time only after station lock.
-- Local deterministic clock helpers remain owner-only; production RPCs never accept time.
create function private.lock_station_clock(p_station_id uuid)
returns timestamptz language plpgsql set search_path = ''
as $$
begin
  perform 1 from public.stations where id=p_station_id for no key update;
  if not found then return null; end if;
  return clock_timestamp();
end $$;
revoke all on function private.lock_station_clock(uuid)
  from public, anon, authenticated, service_role;

create or replace function public.issue_ticket_atomic(
  p_station_id uuid, p_browser_digest bytea, p_idempotency_key text,
  p_fingerprint bytea, p_ticket_id uuid, p_token_digest bytea, p_key_version text
) returns jsonb language plpgsql security definer set search_path = ''
as $$
declare v_now timestamptz;
begin
  v_now := private.lock_station_clock(p_station_id);
  if v_now is null then return jsonb_build_object('code','NOT_FOUND'); end if;
  return private.issue_ticket_at(p_station_id,p_browser_digest,p_idempotency_key,
    p_fingerprint,p_ticket_id,p_token_digest,p_key_version,v_now);
end $$;

-- Text hex parameters give PostgREST an unambiguous wire format for bytea.
create function public.issue_ticket_atomic_hex(
  p_station_id uuid, p_browser_digest_hex text, p_idempotency_key text,
  p_fingerprint_hex text, p_ticket_id uuid, p_token_digest_hex text,
  p_key_version text
) returns jsonb language plpgsql security definer set search_path = ''
as $$
begin
  if p_browser_digest_hex !~ '^[0-9a-f]{64}$'
     or p_fingerprint_hex !~ '^[0-9a-f]{64}$'
     or p_token_digest_hex !~ '^[0-9a-f]{64}$' then
    return jsonb_build_object('code','VALIDATION_ERROR');
  end if;
  return public.issue_ticket_atomic(p_station_id,decode(p_browser_digest_hex,'hex'),
    p_idempotency_key,decode(p_fingerprint_hex,'hex'),p_ticket_id,
    decode(p_token_digest_hex,'hex'),p_key_version);
end $$;
revoke all on function public.issue_ticket_atomic_hex(uuid,text,text,text,uuid,text,text)
  from public, anon, authenticated;
grant execute on function public.issue_ticket_atomic_hex(uuid,text,text,text,uuid,text,text)
  to service_role;

create or replace function public.expire_due_tickets(p_station_id uuid)
returns integer language plpgsql security definer set search_path = ''
as $$
declare v_now timestamptz;
begin
  v_now := private.lock_station_clock(p_station_id);
  if v_now is null then return 0; end if;
  return private.expire_due_tickets_at(p_station_id,v_now);
end $$;

create or replace function public.current_station_hours()
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare v_station public.stations%rowtype; v_status text; v_now timestamptz;
begin
  select id into v_station.id from public.stations limit 1;
  if not found then return null; end if;
  v_now := private.lock_station_clock(v_station.id);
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
  v_now timestamptz;
  v_date date;
  v_status text;
  v_called text;
  v_waiting integer;
  v_announcement text;
begin
  select id into v_station.id from public.stations limit 1;
  if not found then return null; end if;
  v_now := private.lock_station_clock(v_station.id);
  v_date := (v_now at time zone 'Asia/Kuala_Lumpur')::date;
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
declare v_ticket public.tickets%rowtype; v_station_id uuid; v_now timestamptz;
begin
  if p_digest_hex !~ '^[0-9a-f]{64}$' then return null; end if;
  select id into v_station_id from public.stations limit 1;
  if v_station_id is null then return null; end if;
  v_now := private.lock_station_clock(v_station_id);
  perform private.expire_due_tickets_at(v_station_id,v_now);
  select * into v_ticket from public.tickets where
    browser_credential_digest=decode(p_digest_hex,'hex')
    and status in ('waiting','called') limit 1;
  if not found then return null; end if;
  return public.project_ticket(v_ticket);
end $$;

create or replace function public.ticket_record_for_token(p_digest_hex text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare v_ticket public.tickets%rowtype; v_station_id uuid; v_now timestamptz;
begin
  if p_digest_hex !~ '^[0-9a-f]{64}$' then return null; end if;
  select id into v_station_id from public.stations limit 1;
  if v_station_id is null then return null; end if;
  v_now := private.lock_station_clock(v_station_id);
  perform private.expire_due_tickets_at(v_station_id,v_now);
  select * into v_ticket from public.tickets
    where token_digest=decode(p_digest_hex,'hex') limit 1;
  if not found then return null; end if;
  return jsonb_build_object('stationId',v_ticket.station_id,
    'keyVersion',v_ticket.token_key_version,
    'tokenDigest',encode(v_ticket.token_digest,'hex'),
    'ticket',public.project_ticket(v_ticket));
end $$;

-- Optimistic cancellation needs the version in every private ticket view.
create or replace function public.project_ticket(p_ticket public.tickets)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'id',p_ticket.id,'displayNumber',p_ticket.display_number,
    'status',p_ticket.status,'version',p_ticket.version,
    'peopleAhead',case when p_ticket.status='waiting' then
      (select count(*)::integer from public.tickets earlier
       where earlier.station_id=p_ticket.station_id
         and earlier.operating_date=p_ticket.operating_date
         and earlier.status='waiting'
         and earlier.sequence_number<p_ticket.sequence_number)
      else null end,
    'calledAt',case when p_ticket.called_at is null then null
      else public.utc_iso(p_ticket.called_at) end,
    'updatedAt',public.utc_iso(p_ticket.updated_at),
    'operatingDate',p_ticket.operating_date)
$$;

-- The claim and ticket/event update share one transaction. A retried key returns
-- the original cancelled result even if the response was interrupted.
create table public.ticket_cancel_idempotency (
  ticket_id uuid not null references public.tickets(id),
  idempotency_key text not null check (char_length(idempotency_key) between 16 and 128),
  request_version bigint not null check (request_version >= 0),
  result_version bigint not null check (result_version = request_version + 1),
  created_at timestamptz not null default now(),
  primary key (ticket_id,idempotency_key)
);
alter table public.ticket_cancel_idempotency enable row level security;
revoke all on public.ticket_cancel_idempotency from public, anon, authenticated;
grant all on public.ticket_cancel_idempotency to service_role;

-- Internal explicit-time variant exists only for deterministic owner-run tests.
create function private.cancel_waiting_ticket_at(
  p_station_id uuid,p_token_digest bytea,p_idempotency_key text,
  p_expected_version bigint,p_as_of timestamptz
) returns jsonb language plpgsql set search_path = ''
as $$
declare
  v_ticket public.tickets%rowtype;
  v_claim public.ticket_cancel_idempotency%rowtype;
  v_close timestamptz;
begin
  if octet_length(p_token_digest) <> 32
     or char_length(p_idempotency_key) not between 16 and 128
     or p_expected_version < 0 then
    return jsonb_build_object('code','VALIDATION_ERROR');
  end if;
  perform private.expire_due_tickets_at(p_station_id,p_as_of);
  select * into v_ticket from public.tickets
    where station_id=p_station_id and token_digest=p_token_digest for update;
  if not found then return jsonb_build_object('code','NOT_FOUND'); end if;
  select * into v_claim from public.ticket_cancel_idempotency
    where ticket_id=v_ticket.id and idempotency_key=p_idempotency_key;
  if found then
    if v_claim.request_version <> p_expected_version then
      return jsonb_build_object('code','CONFLICT');
    end if;
    return jsonb_build_object('code','OK','replay',true,
      'ticket',public.project_ticket(v_ticket));
  end if;
  v_close := ((v_ticket.operating_date + time '17:00') at time zone 'Asia/Kuala_Lumpur');
  if v_ticket.status <> 'waiting' or p_as_of >= v_close then
    return jsonb_build_object('code','CONFLICT','reason','NOT_WAITING');
  end if;
  if v_ticket.version <> p_expected_version then
    return jsonb_build_object('code','CONFLICT','reason','STALE_VERSION');
  end if;
  update public.tickets set status='cancelled',version=version+1,updated_at=p_as_of
    where id=v_ticket.id returning * into v_ticket;
  insert into public.ticket_cancel_idempotency
    (ticket_id,idempotency_key,request_version,result_version)
    values (v_ticket.id,p_idempotency_key,p_expected_version,v_ticket.version);
  insert into public.queue_events
    (station_id,ticket_id,actor_type,action,from_status,to_status,created_at)
    values (p_station_id,v_ticket.id,'browser','cancel','waiting','cancelled',p_as_of);
  update public.stations set version=version+1,updated_at=p_as_of where id=p_station_id;
  return jsonb_build_object('code','OK','replay',false,
    'ticket',public.project_ticket(v_ticket));
end $$;
revoke all on function private.cancel_waiting_ticket_at(uuid,bytea,text,bigint,timestamptz)
  from public, anon, authenticated, service_role;

create function public.cancel_waiting_ticket_hex(
  p_station_id uuid,p_token_digest_hex text,p_idempotency_key text,
  p_expected_version bigint
) returns jsonb language plpgsql security definer set search_path = ''
as $$
declare v_now timestamptz;
begin
  if p_token_digest_hex !~ '^[0-9a-f]{64}$' then
    return jsonb_build_object('code','VALIDATION_ERROR');
  end if;
  v_now := private.lock_station_clock(p_station_id);
  if v_now is null then return jsonb_build_object('code','NOT_FOUND'); end if;
  return private.cancel_waiting_ticket_at(p_station_id,decode(p_token_digest_hex,'hex'),
    p_idempotency_key,p_expected_version,v_now);
end $$;
revoke all on function public.cancel_waiting_ticket_hex(uuid,text,text,bigint)
  from public, anon, authenticated;
grant execute on function public.cancel_waiting_ticket_hex(uuid,text,text,bigint)
  to service_role;
