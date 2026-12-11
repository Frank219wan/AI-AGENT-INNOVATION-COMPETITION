-- Business Rules v1.2: staff-configurable daily operating hours.
-- v1.1 fixed every day to 14:00-17:00 Asia/Kuala_Lumpur. v1.2 keeps one
-- window that is the same on all seven days, but a manager may change it.
-- Every open/close check and end-of-day expiry now reads stations.operating_hours.
-- Changing hours is refused while unfinished (waiting/called) tickets exist,
-- so a ticket's closing time never moves after it was issued.

alter table public.stations drop constraint stations_fixed_competition_hours;

-- One HH:MM window, identical on all seven weekdays, open < close.
create function public.valid_daily_hours(p_hours jsonb)
returns boolean language sql immutable set search_path = ''
as $$
  select coalesce(
    jsonb_typeof(p_hours) = 'object'
    and (select count(*) from jsonb_object_keys(p_hours)) = 7
    and (select bool_and(p_hours -> d = p_hours -> 'monday')
         from unnest(array['monday','tuesday','wednesday','thursday',
           'friday','saturday','sunday']) d)
    and jsonb_typeof(p_hours -> 'monday') = 'array'
    and jsonb_array_length(p_hours -> 'monday') = 1
    and (select count(*) from jsonb_object_keys(p_hours -> 'monday' -> 0)) = 2
    and (p_hours -> 'monday' -> 0 ->> 'open') ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
    and (p_hours -> 'monday' -> 0 ->> 'close') ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
    and (p_hours -> 'monday' -> 0 ->> 'open') < (p_hours -> 'monday' -> 0 ->> 'close'),
    false)
$$;
alter table public.stations add constraint stations_daily_hours
  check (public.valid_daily_hours(operating_hours));

create function public.daily_hours_json(p_open text, p_close text)
returns jsonb language sql immutable set search_path = ''
as $$
  select jsonb_object_agg(d, jsonb_build_array(
    jsonb_build_object('open',p_open,'close',p_close)))
  from unnest(array['monday','tuesday','wednesday','thursday',
    'friday','saturday','sunday']) d
$$;

-- English weekday key, independent of lc_time.
create function public.weekday_key(p_day date)
returns text language sql immutable set search_path = ''
as $$
  select (array['sunday','monday','tuesday','wednesday','thursday',
    'friday','saturday'])[extract(dow from p_day)::integer + 1]
$$;

create or replace function public.station_is_open(p_hours jsonb, p_at timestamptz)
returns boolean language sql stable set search_path = ''
as $$
  select coalesce(
    (p_at at time zone 'Asia/Kuala_Lumpur')::time >=
      (p_hours -> public.weekday_key((p_at at time zone 'Asia/Kuala_Lumpur')::date)
        -> 0 ->> 'open')::time
    and (p_at at time zone 'Asia/Kuala_Lumpur')::time <
      (p_hours -> public.weekday_key((p_at at time zone 'Asia/Kuala_Lumpur')::date)
        -> 0 ->> 'close')::time,
    false)
$$;

-- Local closing instant of one operating date for one station.
-- A missing window means the station never opened that day (closes at 00:00).
create function public.station_close_at(p_station_id uuid, p_day date)
returns timestamptz language sql stable set search_path = ''
as $$
  select ((p_day + coalesce(
      (s.operating_hours -> public.weekday_key(p_day) -> 0 ->> 'close')::time,
      time '00:00')) at time zone 'Asia/Kuala_Lumpur')
  from public.stations s where s.id = p_station_id
$$;
revoke all on function public.station_close_at(uuid,date) from public, anon, authenticated;
grant execute on function public.station_close_at(uuid,date) to service_role;

-- The functions below are copied from 003/004/006 unchanged except that the
-- fixed `operating_date + time '17:00'` closing time now calls station_close_at.

create or replace function public.enforce_ticket_update()
returns trigger language plpgsql set search_path = ''
as $$
declare v_close timestamptz;
begin
  v_close := public.station_close_at(old.station_id,old.operating_date);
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

create or replace function private.expire_due_tickets_at(p_station_id uuid,p_as_of timestamptz)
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
      and p_as_of >= public.station_close_at(station_id,operating_date)
    order by operating_date,sequence_number,id for update
  loop
    v_close := public.station_close_at(v_ticket.station_id,v_ticket.operating_date);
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

create or replace function private.cancel_waiting_ticket_at(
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
  v_close := public.station_close_at(v_ticket.station_id,v_ticket.operating_date);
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

create or replace function private.staff_queue_action_at(
  p_auth_user_id uuid, p_action text, p_ticket_id uuid,
  p_expected_version bigint, p_idempotency_key text, p_as_of timestamptz
) returns jsonb language plpgsql set search_path = ''
as $$
declare
  v_member record;
  v_station public.stations%rowtype;
  v_claim public.staff_action_idempotency%rowtype;
  v_ticket public.tickets%rowtype;
  v_from text;
  v_day date := (p_as_of at time zone 'Asia/Kuala_Lumpur')::date;
  v_close timestamptz;
  v_event text;
begin
  if p_action is null or p_action not in ('call_next','recall','skip','complete')
     or p_idempotency_key is null
     or char_length(p_idempotency_key) not between 16 and 128
     or (p_action = 'call_next' and (p_ticket_id is not null or p_expected_version is not null))
     or (p_action <> 'call_next' and (p_ticket_id is null or p_expected_version is null
       or p_expected_version < 0)) then
    return jsonb_build_object('code','VALIDATION_ERROR');
  end if;
  select * into v_member from private.active_staff_membership(p_auth_user_id);
  if v_member.station_id is null then return jsonb_build_object('code','FORBIDDEN'); end if;
  -- Locks the station row: all staff and student writes are serialized here.
  perform private.expire_due_tickets_at(v_member.station_id,p_as_of);
  select * into v_station from public.stations where id=v_member.station_id;

  select * into v_claim from public.staff_action_idempotency
    where station_id=v_station.id and auth_user_id=p_auth_user_id
      and idempotency_key=p_idempotency_key;
  if found then
    if v_claim.action <> p_action
       or v_claim.request_ticket_id is distinct from p_ticket_id
       or v_claim.request_version is distinct from p_expected_version then
      return jsonb_build_object('code','CONFLICT','reason','IDEMPOTENCY_MISMATCH');
    end if;
    select * into v_ticket from public.tickets where id=v_claim.result_ticket_id;
    return jsonb_build_object('code','OK','replay',true,
      'ticket',private.project_staff_ticket(v_ticket),'queueVersion',v_station.version);
  end if;

  if p_action = 'call_next' then
    if not public.station_is_open(v_station.operating_hours,p_as_of) then
      return jsonb_build_object('code','STATION_CLOSED');
    end if;
    if exists(select 1 from public.tickets where station_id=v_station.id and status='called') then
      return jsonb_build_object('code','CONFLICT','reason','CALLED_TICKET_EXISTS');
    end if;
    select * into v_ticket from public.tickets
      where station_id=v_station.id and operating_date=v_day and status='waiting'
      order by sequence_number limit 1 for update;
    if not found then
      return jsonb_build_object('code','CONFLICT','reason','QUEUE_EMPTY');
    end if;
    v_from := 'waiting';
    update public.tickets set status='called',called_at=p_as_of,
      version=version+1,updated_at=p_as_of
      where id=v_ticket.id returning * into v_ticket;
    v_event := 'call';
  else
    select * into v_ticket from public.tickets
      where id=p_ticket_id and station_id=v_station.id for update;
    if not found then return jsonb_build_object('code','NOT_FOUND'); end if;
    if v_ticket.status <> 'called' then
      return jsonb_build_object('code','CONFLICT','reason',
        case when v_ticket.status='expired' then 'TICKET_EXPIRED' else 'NOT_CALLED' end);
    end if;
    if v_ticket.version <> p_expected_version then
      return jsonb_build_object('code','CONFLICT','reason','STALE_VERSION');
    end if;
    v_close := public.station_close_at(v_ticket.station_id,v_ticket.operating_date);
    if p_as_of >= v_close then return jsonb_build_object('code','STATION_CLOSED'); end if;
    v_from := 'called';
    if p_action = 'recall' then
      -- Keeps the initial called_at, so the 180-second no-show timer is not reset.
      update public.tickets set version=version+1,updated_at=p_as_of
        where id=v_ticket.id returning * into v_ticket;
      v_event := 'recall';
    elsif p_action = 'complete' then
      update public.tickets set status='completed',completed_at=p_as_of,
        version=version+1,updated_at=p_as_of
        where id=v_ticket.id returning * into v_ticket;
      v_event := 'complete';
    else
      if p_as_of < v_ticket.called_at + interval '180 seconds' then
        return jsonb_build_object('code','CONFLICT','reason','NO_SHOW_TIMER',
          'skipEligibleAt',public.utc_iso(v_ticket.called_at + interval '180 seconds'));
      end if;
      update public.tickets set status='skipped',version=version+1,updated_at=p_as_of
        where id=v_ticket.id returning * into v_ticket;
      v_event := 'skip';
    end if;
  end if;

  insert into public.staff_action_idempotency
    (station_id,auth_user_id,idempotency_key,action,request_ticket_id,request_version,
     result_ticket_id,created_at)
    values (v_station.id,p_auth_user_id,p_idempotency_key,p_action,p_ticket_id,
     p_expected_version,v_ticket.id,p_as_of);
  insert into public.queue_events
    (station_id,ticket_id,actor_type,actor_id,action,from_status,to_status,created_at)
    values (v_station.id,v_ticket.id,'staff',p_auth_user_id,v_event,v_from,
     v_ticket.status,p_as_of);
  update public.stations set version=version+1,updated_at=p_as_of
    where id=v_station.id returning * into v_station;
  return jsonb_build_object('code','OK','replay',false,
    'ticket',private.project_staff_ticket(v_ticket),'queueVersion',v_station.version);
end $$;

-- Staff snapshot from 006, plus the operating date's {open,close} window as 'hours'.
create or replace function private.staff_queue_snapshot_at(p_auth_user_id uuid, p_as_of timestamptz)
returns jsonb language plpgsql set search_path = ''
as $$
declare
  v_member record;
  v_station public.stations%rowtype;
  v_day date := (p_as_of at time zone 'Asia/Kuala_Lumpur')::date;
  v_current public.tickets%rowtype;
begin
  select * into v_member from private.active_staff_membership(p_auth_user_id);
  if v_member.station_id is null then return jsonb_build_object('code','FORBIDDEN'); end if;
  perform private.expire_due_tickets_at(v_member.station_id,p_as_of);
  select * into v_station from public.stations where id=v_member.station_id;
  select * into v_current from public.tickets
    where station_id=v_station.id and status='called' limit 1;
  return jsonb_build_object('code','OK','role',v_member.role,'queue',jsonb_build_object(
    'stationId',v_station.id,'stationName',v_station.name,'operatingDate',v_day,
    'operatingStatus',case when v_station.issuance_paused then 'paused'
      when public.station_is_open(v_station.operating_hours,p_as_of) then 'open'
      else 'closed' end,
    'pauseReason',v_station.pause_reason,
    'hours',v_station.operating_hours -> public.weekday_key(v_day) -> 0,
    'version',v_station.version,'updatedAt',public.utc_iso(v_station.updated_at),
    'asOf',public.utc_iso(p_as_of),
    'current',case when v_current.id is null then null
      else private.project_staff_ticket(v_current) end,
    'waitingCount',(select count(*)::integer from public.tickets
      where station_id=v_station.id and operating_date=v_day and status='waiting'),
    'waiting',coalesce((select jsonb_agg(private.project_staff_ticket(t)
        order by t.sequence_number)
      from (select * from public.tickets where station_id=v_station.id
        and operating_date=v_day and status='waiting'
        order by sequence_number limit 200) t),'[]'::jsonb),
    'recent',coalesce((select jsonb_agg(private.project_staff_ticket(t)
        order by t.updated_at desc, t.sequence_number desc)
      from (select * from public.tickets where station_id=v_station.id
        and operating_date=v_day
        and status in ('completed','skipped','cancelled','expired')
        order by updated_at desc, sequence_number desc limit 20) t),'[]'::jsonb),
    'counts',(select jsonb_build_object(
        'completed',count(*) filter (where status='completed'),
        'skipped',count(*) filter (where status='skipped'),
        'cancelled',count(*) filter (where status='cancelled'),
        'expired',count(*) filter (where status='expired'))
      from public.tickets where station_id=v_station.id and operating_date=v_day)));
end $$;


-- Manager-only hours change (B10). Refused while unfinished tickets exist so
-- an issued ticket never gets a different closing time. Bumps station version,
-- which the Realtime mirror (migration 007) pushes to student and staff pages.
create function private.staff_set_hours_at(
  p_auth_user_id uuid, p_open_time text, p_close_time text,
  p_expected_version bigint, p_as_of timestamptz
) returns jsonb language plpgsql set search_path = ''
as $$
declare
  v_member record;
  v_station public.stations%rowtype;
  v_hours jsonb;
  v_old jsonb;
  v_changed boolean;
begin
  if p_open_time is null or p_close_time is null
     or (p_expected_version is not null and p_expected_version < 0) then
    return jsonb_build_object('code','VALIDATION_ERROR');
  end if;
  v_hours := public.daily_hours_json(p_open_time,p_close_time);
  if not public.valid_daily_hours(v_hours) then
    return jsonb_build_object('code','VALIDATION_ERROR');
  end if;
  select * into v_member from private.active_staff_membership(p_auth_user_id);
  if v_member.station_id is null or v_member.role <> 'manager' then
    return jsonb_build_object('code','FORBIDDEN');
  end if;
  perform private.expire_due_tickets_at(v_member.station_id,p_as_of);
  select * into v_station from public.stations where id=v_member.station_id for no key update;
  if p_expected_version is not null and v_station.version <> p_expected_version then
    return jsonb_build_object('code','CONFLICT','reason','STALE_VERSION');
  end if;
  v_old := v_station.operating_hours;
  v_changed := v_old is distinct from v_hours;
  if v_changed then
    if exists (select 1 from public.tickets where station_id=v_station.id
               and status in ('waiting','called')) then
      return jsonb_build_object('code','CONFLICT','reason','ACTIVE_TICKETS');
    end if;
    update public.stations set operating_hours=v_hours,
      version=version+1,updated_at=p_as_of
      where id=v_station.id returning * into v_station;
    insert into public.queue_events
      (station_id,actor_type,actor_id,action,metadata,created_at)
      values (v_station.id,'staff',p_auth_user_id,'set_hours',
        jsonb_build_object('from',v_old -> 'monday' -> 0,'to',v_hours -> 'monday' -> 0),
        p_as_of);
  end if;
  return jsonb_build_object('code','OK','changed',v_changed,'hours',jsonb_build_object(
    'stationId',v_station.id,'name',v_station.name,
    'timezone','Asia/Kuala_Lumpur','operatingHours',v_station.operating_hours,
    'operatingStatus',case when v_station.issuance_paused then 'paused'
      when public.station_is_open(v_station.operating_hours,p_as_of) then 'open'
      else 'closed' end,
    'pauseReason',v_station.pause_reason,'version',v_station.version,
    'updatedAt',public.utc_iso(v_station.updated_at)));
end $$;
revoke all on function private.staff_set_hours_at(uuid,text,text,bigint,timestamptz)
  from public, anon, authenticated, service_role;

create function public.staff_set_hours(
  p_auth_user_id uuid, p_open_time text, p_close_time text, p_expected_version bigint
) returns jsonb language plpgsql security definer set search_path = ''
as $$
declare v_now timestamptz;
begin
  v_now := private.staff_station_clock(p_auth_user_id);
  if v_now is null then return jsonb_build_object('code','FORBIDDEN'); end if;
  return private.staff_set_hours_at(p_auth_user_id,p_open_time,p_close_time,
    p_expected_version,v_now);
end $$;
revoke all on function public.staff_set_hours(uuid,text,text,bigint)
  from public, anon, authenticated;
grant execute on function public.staff_set_hours(uuid,text,text,bigint)
  to service_role;
