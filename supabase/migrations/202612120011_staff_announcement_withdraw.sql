-- Staff console: read the live announcement and withdraw it without publishing
-- a replacement. Withdrawal is a direct staff action confirmed in the console;
-- agents have no tool for it. Editing is a new publication (approval required).

-- Current published announcement for the caller's station, with whether
-- students can see it today (migration 010 shows only same-KL-day notices).
create function private.staff_current_announcement_at(p_auth_user_id uuid, p_as_of timestamptz)
returns jsonb language plpgsql set search_path = ''
as $$
declare
  v_member record;
  v_station public.stations%rowtype;
  v_announcement public.announcements%rowtype;
begin
  select * into v_member from private.active_staff_membership(p_auth_user_id);
  if v_member.station_id is null then return jsonb_build_object('code','FORBIDDEN'); end if;
  select * into v_station from public.stations where id=v_member.station_id;
  select * into v_announcement from public.announcements
    where station_id=v_station.id and status='published'
    order by published_at desc nulls last limit 1;
  if not found then
    return jsonb_build_object('code','OK','announcement',null,'queueVersion',v_station.version);
  end if;
  return jsonb_build_object('code','OK','announcement',jsonb_build_object(
      'id',v_announcement.id,'text',v_announcement.text,'status',v_announcement.status,
      'publishedAt',public.utc_iso(v_announcement.published_at),
      'visibleToStudents',
        (v_announcement.published_at at time zone 'Asia/Kuala_Lumpur')::date
          = (p_as_of at time zone 'Asia/Kuala_Lumpur')::date),
    'queueVersion',v_station.version);
end $$;
revoke all on function private.staff_current_announcement_at(uuid,timestamptz)
  from public, anon, authenticated, service_role;

create function private.staff_withdraw_announcement_at(
  p_auth_user_id uuid, p_announcement_id uuid, p_as_of timestamptz
) returns jsonb language plpgsql set search_path = ''
as $$
declare
  v_member record;
  v_station public.stations%rowtype;
  v_announcement public.announcements%rowtype;
begin
  if p_announcement_id is null then return jsonb_build_object('code','VALIDATION_ERROR'); end if;
  select * into v_member from private.active_staff_membership(p_auth_user_id);
  if v_member.station_id is null then return jsonb_build_object('code','FORBIDDEN'); end if;
  select * into v_station from public.stations where id=v_member.station_id for no key update;
  select * into v_announcement from public.announcements
    where id=p_announcement_id and station_id=v_station.id for update;
  if not found then return jsonb_build_object('code','NOT_FOUND'); end if;
  -- Idempotent: a retried withdrawal of the same announcement succeeds unchanged.
  if v_announcement.status = 'withdrawn' then
    return jsonb_build_object('code','OK','changed',false,'queueVersion',v_station.version);
  end if;
  if v_announcement.status <> 'published' then
    return jsonb_build_object('code','NOT_FOUND');
  end if;
  update public.announcements set status='withdrawn',version=version+1,updated_at=p_as_of
    where id=v_announcement.id;
  insert into public.queue_events(station_id,actor_type,actor_id,action,metadata,created_at)
  values (v_station.id,'staff',p_auth_user_id,'withdraw_announcement',
    jsonb_build_object('announcementId',v_announcement.id),p_as_of);
  -- Bumping the station version pushes a Realtime hint so student pages refresh.
  update public.stations set version=version+1,updated_at=p_as_of
    where id=v_station.id returning * into v_station;
  return jsonb_build_object('code','OK','changed',true,'queueVersion',v_station.version);
end $$;
revoke all on function private.staff_withdraw_announcement_at(uuid,uuid,timestamptz)
  from public, anon, authenticated, service_role;

-- service_role wrappers; parameter names are locked in rpc-signatures.ts.
create function public.staff_current_announcement(p_auth_user_id uuid)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare v_now timestamptz;
begin
  v_now := private.staff_station_clock(p_auth_user_id);
  if v_now is null then return jsonb_build_object('code','FORBIDDEN'); end if;
  return private.staff_current_announcement_at(p_auth_user_id,v_now);
end $$;
revoke all on function public.staff_current_announcement(uuid)
  from public, anon, authenticated;
grant execute on function public.staff_current_announcement(uuid) to service_role;

create function public.staff_withdraw_announcement(p_auth_user_id uuid, p_announcement_id uuid)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare v_now timestamptz;
begin
  v_now := private.staff_station_clock(p_auth_user_id);
  if v_now is null then return jsonb_build_object('code','FORBIDDEN'); end if;
  return private.staff_withdraw_announcement_at(p_auth_user_id,p_announcement_id,v_now);
end $$;
revoke all on function public.staff_withdraw_announcement(uuid,uuid)
  from public, anon, authenticated;
grant execute on function public.staff_withdraw_announcement(uuid,uuid) to service_role;
