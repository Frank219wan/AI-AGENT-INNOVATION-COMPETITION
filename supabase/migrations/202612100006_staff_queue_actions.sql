-- Staff queue operations (B3, B9): call next, recall, skip, complete, pause/resume issuance.
-- The HTTP route verifies the Supabase Auth user; every RPC re-checks active
-- staff_members membership inside the same transaction as the write.
-- Owner-only *_at variants accept an explicit clock for deterministic local tests;
-- service_role wrappers always use database time sampled after the station lock.

-- One row per accepted staff command. Failed commands store nothing and can be retried.
create table public.staff_action_idempotency (
  station_id uuid not null references public.stations(id),
  auth_user_id uuid not null references auth.users(id),
  idempotency_key text not null check (char_length(idempotency_key) between 16 and 128),
  action text not null check (action in ('call_next','recall','skip','complete')),
  request_ticket_id uuid,
  request_version bigint,
  result_ticket_id uuid not null references public.tickets(id),
  created_at timestamptz not null default now(),
  primary key (station_id, auth_user_id, idempotency_key)
);
alter table public.staff_action_idempotency enable row level security;
revoke all on public.staff_action_idempotency from public, anon, authenticated;
grant all on public.staff_action_idempotency to service_role;

-- Staff-only projection. Never includes token or browser credential digests.
create function private.project_staff_ticket(p_ticket public.tickets)
returns jsonb language sql stable set search_path = ''
as $$
  select jsonb_build_object(
    'id',p_ticket.id,'displayNumber',p_ticket.display_number,
    'status',p_ticket.status,'version',p_ticket.version,
    'createdAt',public.utc_iso(p_ticket.created_at),
    'calledAt',case when p_ticket.called_at is null then null
      else public.utc_iso(p_ticket.called_at) end,
    'skipEligibleAt',case when p_ticket.status='called'
      then public.utc_iso(p_ticket.called_at + interval '180 seconds') else null end,
    'completedAt',case when p_ticket.completed_at is null then null
      else public.utc_iso(p_ticket.completed_at) end,
    'updatedAt',public.utc_iso(p_ticket.updated_at),
    'operatingDate',p_ticket.operating_date)
$$;
revoke all on function private.project_staff_ticket(public.tickets)
  from public, anon, authenticated, service_role;

-- Returns the station and role for an active member, or null.
create function private.active_staff_membership(p_auth_user_id uuid)
returns table(station_id uuid, role text) language sql stable set search_path = ''
as $$
  select m.station_id, m.role from public.staff_members m
  where m.auth_user_id = p_auth_user_id and m.active
  limit 1
$$;
revoke all on function private.active_staff_membership(uuid)
  from public, anon, authenticated, service_role;

create function private.staff_queue_snapshot_at(p_auth_user_id uuid, p_as_of timestamptz)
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
revoke all on function private.staff_queue_snapshot_at(uuid,timestamptz)
  from public, anon, authenticated, service_role;

create function private.staff_queue_action_at(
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
    v_close := ((v_ticket.operating_date + time '17:00') at time zone 'Asia/Kuala_Lumpur');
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
revoke all on function private.staff_queue_action_at(uuid,text,uuid,bigint,text,timestamptz)
  from public, anon, authenticated, service_role;

-- Pause blocks remote issuance only; staff can still progress existing tickets.
-- The request is declarative, so repeating it is a no-op rather than a second write.
create function private.staff_set_issuance_at(
  p_auth_user_id uuid, p_paused boolean, p_reason text,
  p_expected_version bigint, p_as_of timestamptz
) returns jsonb language plpgsql set search_path = ''
as $$
declare
  v_member record;
  v_station public.stations%rowtype;
  v_reason text := nullif(btrim(coalesce(p_reason,'')),'');
  v_changed boolean;
begin
  if p_paused is null or (p_paused and (v_reason is null or char_length(v_reason) > 200))
     or (p_expected_version is not null and p_expected_version < 0) then
    return jsonb_build_object('code','VALIDATION_ERROR');
  end if;
  if not p_paused then v_reason := null; end if;
  select * into v_member from private.active_staff_membership(p_auth_user_id);
  if v_member.station_id is null then return jsonb_build_object('code','FORBIDDEN'); end if;
  select * into v_station from public.stations where id=v_member.station_id for no key update;
  if p_expected_version is not null and v_station.version <> p_expected_version then
    return jsonb_build_object('code','CONFLICT','reason','STALE_VERSION');
  end if;
  v_changed := v_station.issuance_paused <> p_paused
    or v_station.pause_reason is distinct from v_reason;
  if v_changed then
    update public.stations set issuance_paused=p_paused,pause_reason=v_reason,
      version=version+1,updated_at=p_as_of
      where id=v_station.id returning * into v_station;
    insert into public.queue_events
      (station_id,actor_type,actor_id,action,metadata,created_at)
      values (v_station.id,'staff',p_auth_user_id,
        case when p_paused then 'pause_issuance' else 'resume_issuance' end,
        jsonb_build_object('reason',v_reason),p_as_of);
  end if;
  return jsonb_build_object('code','OK','changed',v_changed,'status',jsonb_build_object(
    'stationId',v_station.id,
    'operatingStatus',case when v_station.issuance_paused then 'paused'
      when public.station_is_open(v_station.operating_hours,p_as_of) then 'open'
      else 'closed' end,
    'issuancePaused',v_station.issuance_paused,
    'pauseReason',v_station.pause_reason,'version',v_station.version,
    'updatedAt',public.utc_iso(v_station.updated_at)));
end $$;
revoke all on function private.staff_set_issuance_at(uuid,boolean,text,bigint,timestamptz)
  from public, anon, authenticated, service_role;

-- Locks the member's station and samples database time after the lock.
create function private.staff_station_clock(p_auth_user_id uuid)
returns timestamptz language plpgsql set search_path = ''
as $$
declare v_station_id uuid;
begin
  select station_id into v_station_id from private.active_staff_membership(p_auth_user_id);
  if v_station_id is null then return null; end if;
  return private.lock_station_clock(v_station_id);
end $$;
revoke all on function private.staff_station_clock(uuid)
  from public, anon, authenticated, service_role;

-- service_role wrappers. PostgREST matches these parameter names exactly;
-- src/modules/queue/rpc-signatures.ts and its tests lock them.
create function public.staff_queue_snapshot(p_auth_user_id uuid)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare v_now timestamptz;
begin
  v_now := private.staff_station_clock(p_auth_user_id);
  if v_now is null then return jsonb_build_object('code','FORBIDDEN'); end if;
  return private.staff_queue_snapshot_at(p_auth_user_id,v_now);
end $$;
revoke all on function public.staff_queue_snapshot(uuid) from public, anon, authenticated;
grant execute on function public.staff_queue_snapshot(uuid) to service_role;

create function public.staff_queue_action(
  p_auth_user_id uuid, p_action text, p_ticket_id uuid,
  p_expected_version bigint, p_idempotency_key text
) returns jsonb language plpgsql security definer set search_path = ''
as $$
declare v_now timestamptz;
begin
  v_now := private.staff_station_clock(p_auth_user_id);
  if v_now is null then return jsonb_build_object('code','FORBIDDEN'); end if;
  return private.staff_queue_action_at(p_auth_user_id,p_action,p_ticket_id,
    p_expected_version,p_idempotency_key,v_now);
end $$;
revoke all on function public.staff_queue_action(uuid,text,uuid,bigint,text)
  from public, anon, authenticated;
grant execute on function public.staff_queue_action(uuid,text,uuid,bigint,text)
  to service_role;

create function public.staff_set_issuance(
  p_auth_user_id uuid, p_paused boolean, p_reason text, p_expected_version bigint
) returns jsonb language plpgsql security definer set search_path = ''
as $$
declare v_now timestamptz;
begin
  v_now := private.staff_station_clock(p_auth_user_id);
  if v_now is null then return jsonb_build_object('code','FORBIDDEN'); end if;
  return private.staff_set_issuance_at(p_auth_user_id,p_paused,p_reason,
    p_expected_version,v_now);
end $$;
revoke all on function public.staff_set_issuance(uuid,boolean,text,bigint)
  from public, anon, authenticated;
grant execute on function public.staff_set_issuance(uuid,boolean,text,bigint)
  to service_role;
