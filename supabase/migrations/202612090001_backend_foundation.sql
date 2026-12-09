-- ParcelFlow competition prototype. Review token/replay design with M1 and M2
-- before connecting the issuance RPC to a public HTTP route.
create table public.stations (
  id uuid primary key,
  name text not null check (char_length(name) between 1 and 120),
  operating_hours jsonb not null,
  issuance_paused boolean not null default false,
  pause_reason text,
  version bigint not null default 0 check (version >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint pause_reason_required check (not issuance_paused or nullif(btrim(pause_reason), '') is not null)
);
create unique index stations_single_competition_station on public.stations ((true));

create table public.daily_counters (
  station_id uuid not null references public.stations(id),
  operating_date date not null,
  next_sequence integer not null default 1 check (next_sequence > 0),
  primary key (station_id, operating_date)
);

create table public.tickets (
  id uuid primary key,
  station_id uuid not null references public.stations(id),
  operating_date date not null,
  sequence_number integer not null check (sequence_number > 0),
  display_number text not null check (display_number ~ '^A[0-9]{3,}$'),
  status text not null default 'waiting'
    check (status in ('waiting', 'called', 'completed', 'skipped', 'cancelled')),
  token_digest bytea not null check (octet_length(token_digest) = 32),
  token_key_version text not null check (token_key_version ~ '^v[1-9][0-9]*$'),
  browser_credential_digest bytea not null check (octet_length(browser_credential_digest) = 32),
  version bigint not null default 0 check (version >= 0),
  created_at timestamptz not null default now(),
  called_at timestamptz,
  completed_at timestamptz,
  updated_at timestamptz not null default now(),
  unique (station_id, operating_date, sequence_number),
  unique (token_digest),
  constraint called_has_initial_time check (status <> 'called' or called_at is not null)
);
create unique index tickets_one_active_per_browser
  on public.tickets (station_id, browser_credential_digest)
  where status in ('waiting', 'called');
create unique index tickets_one_called_per_station
  on public.tickets (station_id) where status = 'called';
create index tickets_waiting_order
  on public.tickets (station_id, operating_date, sequence_number)
  where status = 'waiting';
create index tickets_active_prior_day
  on public.tickets (station_id, operating_date)
  where status in ('waiting', 'called');

create function public.enforce_ticket_update()
returns trigger language plpgsql set search_path = ''
as $$
begin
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
    (old.status='waiting' and new.status in ('called','cancelled'))
    or (old.status='called' and new.status in ('called','completed','skipped'))
  ) then
    raise exception 'invalid ticket transition';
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
revoke all on function public.enforce_ticket_update() from public, anon, authenticated;
create trigger tickets_enforce_transition before update on public.tickets
for each row execute function public.enforce_ticket_update();

create table public.staff_members (
  auth_user_id uuid primary key references auth.users(id),
  station_id uuid not null references public.stations(id),
  role text not null check (role in ('staff', 'manager')),
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create index staff_members_station_active on public.staff_members (station_id, active);

create table public.queue_events (
  id uuid primary key default gen_random_uuid(),
  station_id uuid not null references public.stations(id),
  ticket_id uuid references public.tickets(id),
  actor_type text not null check (actor_type in ('browser', 'staff', 'agent', 'system')),
  actor_id uuid,
  action text not null,
  from_status text,
  to_status text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index queue_events_station_time on public.queue_events (station_id, created_at desc);
create index queue_events_ticket_time on public.queue_events (ticket_id, created_at desc);

create table public.announcements (
  id uuid primary key default gen_random_uuid(),
  station_id uuid not null references public.stations(id),
  text text not null check (char_length(text) between 1 and 2000),
  status text not null check (status in ('draft', 'published', 'withdrawn')),
  author_id uuid references auth.users(id),
  approver_id uuid references auth.users(id),
  version bigint not null default 0 check (version >= 0),
  created_at timestamptz not null default now(),
  published_at timestamptz,
  updated_at timestamptz not null default now()
);
create index announcements_station_published
  on public.announcements (station_id, published_at desc)
  where status = 'published';

create table public.agent_approvals (
  id uuid primary key default gen_random_uuid(),
  station_id uuid not null references public.stations(id),
  actor_type text not null check (actor_type in ('browser', 'staff')),
  actor_digest bytea,
  auth_user_id uuid references auth.users(id),
  action text not null,
  parameters_digest bytea not null check (octet_length(parameters_digest) = 32),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  consumed_at timestamptz,
  constraint actor_binding check (
    (actor_type = 'browser' and octet_length(actor_digest) = 32 and auth_user_id is null)
    or (actor_type = 'staff' and actor_digest is null and auth_user_id is not null)
  ),
  constraint approval_ttl check (expires_at > created_at and expires_at <= created_at + interval '120 seconds')
);
create index agent_approvals_unconsumed on public.agent_approvals (station_id, expires_at)
  where consumed_at is null;

create table public.issue_idempotency (
  station_id uuid not null references public.stations(id),
  browser_credential_digest bytea not null check (octet_length(browser_credential_digest) = 32),
  idempotency_key text not null check (char_length(idempotency_key) between 16 and 128),
  request_fingerprint bytea not null check (octet_length(request_fingerprint) = 32),
  ticket_id uuid unique references public.tickets(id),
  created_at timestamptz not null default now(),
  primary key (station_id, browser_credential_digest, idempotency_key)
);
create index issue_idempotency_ticket on public.issue_idempotency (ticket_id);

create table public.rate_limit_buckets (
  scope text not null check (scope in ('issue_browser', 'issue_station', 'agent_browser')),
  station_id uuid not null references public.stations(id),
  subject_key bytea not null check (octet_length(subject_key) = 32),
  minute_start timestamptz not null,
  attempt_count integer not null check (attempt_count >= 0),
  primary key (scope, station_id, subject_key, minute_start)
);
create index rate_limit_buckets_cleanup on public.rate_limit_buckets (minute_start);

-- The HTTP service owns all access. No anonymous/authenticated base-table policy.
do $$
declare name text;
begin
  foreach name in array array[
    'stations','daily_counters','tickets','staff_members','queue_events',
    'announcements','agent_approvals','issue_idempotency','rate_limit_buckets'
  ] loop
    execute format('alter table public.%I enable row level security', name);
    execute format('revoke all on public.%I from public, anon, authenticated', name);
    execute format('grant all on public.%I to service_role', name);
  end loop;
end $$;

-- Internal function. Only the server's service role may call it.
create function public.charge_rate_bucket(
  p_scope text, p_station_id uuid, p_subject bytea, p_limit integer, p_minute timestamptz
) returns integer
language plpgsql security definer set search_path = ''
as $$
declare v_count integer;
begin
  if p_scope not in ('issue_browser', 'issue_station', 'agent_browser')
     or p_limit < 1 or octet_length(p_subject) <> 32 then
    raise exception 'invalid rate bucket input';
  end if;
  insert into public.rate_limit_buckets(scope,station_id,subject_key,minute_start,attempt_count)
  values (p_scope,p_station_id,p_subject,p_minute,1)
  on conflict (scope,station_id,subject_key,minute_start)
  do update set attempt_count = least(public.rate_limit_buckets.attempt_count + 1, p_limit + 1)
  returning attempt_count into v_count;
  return v_count;
end $$;
revoke all on function public.charge_rate_bucket(text,uuid,bytea,integer,timestamptz) from public, anon, authenticated;
grant execute on function public.charge_rate_bucket(text,uuid,bytea,integer,timestamptz) to service_role;

create function public.issue_ticket_atomic(
  p_station_id uuid, p_browser_digest bytea, p_idempotency_key text,
  p_fingerprint bytea, p_ticket_id uuid, p_token_digest bytea, p_key_version text
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_now timestamptz;
  v_minute timestamptz;
  v_retry_after integer;
  v_local timestamp;
  v_day date;
  v_clock text;
  v_weekday text;
  v_previous_weekday text;
  v_hours jsonb;
  v_previous_hours jsonb;
  v_interval jsonb;
  v_is_open boolean := false;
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
  select * into v_station from public.stations where id = p_station_id;
  if not found then return jsonb_build_object('code','NOT_FOUND'); end if;

  -- Unique claim insertion serializes concurrent same-owner/same-key requests.
  insert into public.issue_idempotency
    (station_id,browser_credential_digest,idempotency_key,request_fingerprint)
  values (p_station_id,p_browser_digest,p_idempotency_key,p_fingerprint)
  on conflict do nothing;
  if not found then
    select * into v_claim from public.issue_idempotency
    where station_id = p_station_id and browser_credential_digest = p_browser_digest
      and idempotency_key = p_idempotency_key;
    if v_claim.request_fingerprint is distinct from p_fingerprint then
      return jsonb_build_object('code','CONFLICT');
    end if;
    select * into v_ticket from public.tickets where id = v_claim.ticket_id;
    if not found then return jsonb_build_object('code','INTERNAL_ERROR'); end if;
    return jsonb_build_object('code','OK','replay',true,'ticketId',v_ticket.id,
      'tokenDigest',encode(v_ticket.token_digest,'hex'),'keyVersion',v_ticket.token_key_version);
  end if;

  -- Linearize each new attempt at the station lock, then sample database time.
  -- NO KEY UPDATE coexists with FK KEY SHARE locks held by other issuers.
  select * into v_station from public.stations where id = p_station_id for no key update;
  v_now := clock_timestamp();
  v_minute := date_trunc('minute', v_now);
  v_retry_after := greatest(1,ceil(extract(epoch from v_minute + interval '1 minute' - v_now))::integer);
  -- Fixed lock ordering: station bucket, then browser bucket.
  v_station_count := public.charge_rate_bucket(
    'issue_station',p_station_id,decode(repeat('00',32),'hex'),120,v_minute);
  v_browser_count := public.charge_rate_bucket(
    'issue_browser',p_station_id,p_browser_digest,5,v_minute);
  if v_station_count > 120 or v_browser_count > 5 then
    delete from public.issue_idempotency
      where station_id=p_station_id and browser_credential_digest=p_browser_digest
        and idempotency_key=p_idempotency_key;
    return jsonb_build_object('code','RATE_LIMITED','retryAfter',v_retry_after);
  end if;

  -- The station lock serializes policy checks, numbering, insert and event append.
  v_local := v_now at time zone 'Asia/Kuala_Lumpur';
  v_day := v_local::date;
  v_clock := to_char(v_local, 'HH24:MI');
  v_weekday := lower(trim(to_char(v_local, 'Day')));
  v_previous_weekday := lower(trim(to_char(v_local - interval '1 day', 'Day')));
  v_hours := v_station.operating_hours -> v_weekday;
  v_previous_hours := v_station.operating_hours -> v_previous_weekday;
  if jsonb_typeof(v_hours) = 'array' then
    for v_interval in select value from jsonb_array_elements(v_hours) loop
      if (v_interval->>'open') < (v_interval->>'close')
         and v_clock >= (v_interval->>'open') and v_clock < (v_interval->>'close')
         or (v_interval->>'open') > (v_interval->>'close')
         and v_clock >= (v_interval->>'open') then
        v_is_open := true;
      end if;
    end loop;
  end if;
  if jsonb_typeof(v_previous_hours) = 'array' then
    for v_interval in select value from jsonb_array_elements(v_previous_hours) loop
      if (v_interval->>'open') > (v_interval->>'close')
         and v_clock < (v_interval->>'close') then
        v_is_open := true;
      end if;
    end loop;
  end if;
  if v_station.issuance_paused then
    delete from public.issue_idempotency where station_id=p_station_id
      and browser_credential_digest=p_browser_digest and idempotency_key=p_idempotency_key;
    return jsonb_build_object('code','ISSUANCE_PAUSED');
  end if;
  if not v_is_open then
    delete from public.issue_idempotency where station_id=p_station_id
      and browser_credential_digest=p_browser_digest and idempotency_key=p_idempotency_key;
    return jsonb_build_object('code','STATION_CLOSED');
  end if;
  if exists (select 1 from public.tickets where station_id=p_station_id
      and operating_date <> v_day and status in ('waiting','called')) then
    delete from public.issue_idempotency where station_id=p_station_id
      and browser_credential_digest=p_browser_digest and idempotency_key=p_idempotency_key;
    return jsonb_build_object('code','CONFLICT','reason','PREVIOUS_DAY_QUEUE');
  end if;
  if exists (select 1 from public.tickets where station_id=p_station_id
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
    'waiting',p_token_digest,p_key_version,p_browser_digest,v_now,v_now);
  update public.issue_idempotency set ticket_id=p_ticket_id
    where station_id=p_station_id and browser_credential_digest=p_browser_digest
      and idempotency_key=p_idempotency_key;
  insert into public.queue_events(station_id,ticket_id,actor_type,action,to_status,created_at)
    values (p_station_id,p_ticket_id,'browser','issue','waiting',v_now);
  update public.stations set version=version+1,updated_at=v_now where id=p_station_id;
  return jsonb_build_object('code','OK','replay',false,'ticketId',p_ticket_id,
    'tokenDigest',encode(p_token_digest,'hex'),'keyVersion',p_key_version);
end $$;
revoke all on function public.issue_ticket_atomic(uuid,bytea,text,bytea,uuid,bytea,text)
  from public, anon, authenticated;
grant execute on function public.issue_ticket_atomic(uuid,bytea,text,bytea,uuid,bytea,text)
  to service_role;
