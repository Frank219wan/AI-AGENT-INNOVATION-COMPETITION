-- Students only see an announcement published during the current
-- Asia/Kuala_Lumpur operating date. Like tickets, announcements do not carry
-- over to the next day, so a stale notice ("open until 17:00 tonight") never
-- reappears tomorrow. Publishing still replaces the previous announcement.
-- Only the announcement lookup changes; the rest is copied from migration 004.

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
      and (published_at at time zone 'Asia/Kuala_Lumpur')::date=v_date
    order by published_at desc nulls last limit 1;
  return jsonb_build_object(
    'stationId',v_station.id,'stationName',v_station.name,'operatingDate',v_date,
    'operatingStatus',v_status,'pauseReason',v_station.pause_reason,
    'currentlyCalled',v_called,'waitingCount',v_waiting,
    'announcement',v_announcement,'updatedAt',public.utc_iso(v_station.updated_at),
    'version',v_station.version);
end $$;
