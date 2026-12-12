-- Business Rules v1.3: manager-configurable no-show grace period.
-- v1.2 fixed the no-show timer at 180 seconds. A manager may now set it to any
-- whole number of seconds from 60 to 600 (default 180). The value lives on the
-- station row. Staff skip is refused until called_at + this period, and the
-- staff projection reports the same instant as skipEligibleAt.
-- Changing it is refused while a ticket is currently called, so the timer of a
-- ticket that is already on the counter never moves.

alter table public.stations
  add column no_show_timeout_seconds integer not null default 180
  constraint stations_no_show_timeout check (no_show_timeout_seconds between 60 and 600);

-- Ticket update guard (009); the skip check now reads the station grace period.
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
     and clock_timestamp() < old.called_at + make_interval(secs =>
       (select s.no_show_timeout_seconds from public.stations s where s.id=old.station_id)) then
    raise exception 'skip before no-show timeout';
  end if;
  if new.version <> old.version+1 then raise exception 'ticket version must increment'; end if;
  if new.updated_at < old.updated_at then raise exception 'ticket timestamp cannot go backwards'; end if;
  return new;
end $$;

-- Staff-only projection (006), now reading the station's grace period.
create or replace function private.project_staff_ticket(p_ticket public.tickets)
returns jsonb language sql stable set search_path = ''
as $$
  select jsonb_build_object(
    'id',p_ticket.id,'displayNumber',p_ticket.display_number,
    'status',p_ticket.status,'version',p_ticket.version,
    'createdAt',public.utc_iso(p_ticket.created_at),
    'calledAt',case when p_ticket.called_at is null then null
      else public.utc_iso(p_ticket.called_at) end,
    'skipEligibleAt',case when p_ticket.status='called'
      then public.utc_iso(p_ticket.called_at + make_interval(secs =>
        (select s.no_show_timeout_seconds from public.stations s
         where s.id=p_ticket.station_id))) else null end,
    'completedAt',case when p_ticket.completed_at is null then null
      else public.utc_iso(p_ticket.completed_at) end,
    'updatedAt',public.utc_iso(p_ticket.updated_at),
    'operatingDate',p_ticket.operating_date)
$$;
revoke all on function private.project_staff_ticket(public.tickets)
  from public, anon, authenticated, service_role;

-- Staff actions from 009; skip now waits the station's grace period.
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
      -- Keeps the initial called_at, so the no-show timer is not reset.
      update public.tickets set version=version+1,updated_at=p_as_of
        where id=v_ticket.id returning * into v_ticket;
      v_event := 'recall';
    elsif p_action = 'complete' then
      update public.tickets set status='completed',completed_at=p_as_of,
        version=version+1,updated_at=p_as_of
        where id=v_ticket.id returning * into v_ticket;
      v_event := 'complete';
    else
      if p_as_of < v_ticket.called_at + make_interval(secs => v_station.no_show_timeout_seconds) then
        return jsonb_build_object('code','CONFLICT','reason','NO_SHOW_TIMER',
          'skipEligibleAt',public.utc_iso(v_ticket.called_at + make_interval(secs => v_station.no_show_timeout_seconds)));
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

-- Staff snapshot from 009, plus the station's noShowTimeoutSeconds.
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
    'noShowTimeoutSeconds',v_station.no_show_timeout_seconds,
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


-- Manager-only grace-period change. Declarative: the same value is a no-op.
-- Refused while a ticket is called. Bumps station version (Realtime mirror 007).
create function private.staff_set_no_show_timeout_at(
  p_auth_user_id uuid, p_seconds integer,
  p_expected_version bigint, p_as_of timestamptz
) returns jsonb language plpgsql set search_path = ''
as $$
declare
  v_member record;
  v_station public.stations%rowtype;
  v_old integer;
  v_changed boolean;
begin
  if p_seconds is null or p_seconds not between 60 and 600
     or (p_expected_version is not null and p_expected_version < 0) then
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
  v_old := v_station.no_show_timeout_seconds;
  v_changed := v_old <> p_seconds;
  if v_changed then
    if exists (select 1 from public.tickets where station_id=v_station.id
               and status='called') then
      return jsonb_build_object('code','CONFLICT','reason','SERVING_TICKET');
    end if;
    update public.stations set no_show_timeout_seconds=p_seconds,
      version=version+1,updated_at=p_as_of
      where id=v_station.id returning * into v_station;
    insert into public.queue_events
      (station_id,actor_type,actor_id,action,metadata,created_at)
      values (v_station.id,'staff',p_auth_user_id,'set_no_show_timeout',
        jsonb_build_object('from',v_old,'to',p_seconds),p_as_of);
  end if;
  return jsonb_build_object('code','OK','changed',v_changed,'setting',jsonb_build_object(
    'stationId',v_station.id,
    'noShowTimeoutSeconds',v_station.no_show_timeout_seconds,
    'version',v_station.version,
    'updatedAt',public.utc_iso(v_station.updated_at)));
end $$;
revoke all on function private.staff_set_no_show_timeout_at(uuid,integer,bigint,timestamptz)
  from public, anon, authenticated, service_role;

create function public.staff_set_no_show_timeout(
  p_auth_user_id uuid, p_seconds integer, p_expected_version bigint
) returns jsonb language plpgsql security definer set search_path = ''
as $$
declare v_now timestamptz;
begin
  v_now := private.staff_station_clock(p_auth_user_id);
  if v_now is null then return jsonb_build_object('code','FORBIDDEN'); end if;
  return private.staff_set_no_show_timeout_at(p_auth_user_id,p_seconds,
    p_expected_version,v_now);
end $$;
revoke all on function public.staff_set_no_show_timeout(uuid,integer,bigint)
  from public, anon, authenticated;
grant execute on function public.staff_set_no_show_timeout(uuid,integer,bigint)
  to service_role;
