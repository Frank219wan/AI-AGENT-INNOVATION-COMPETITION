-- Server-only read models. Public HTTP adapters return only their documented projections.
create function public.utc_iso(p_value timestamptz)
returns text language sql stable set search_path = ''
as $$
  select to_char(p_value at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
$$;
revoke all on function public.utc_iso(timestamptz) from public, anon, authenticated;
grant execute on function public.utc_iso(timestamptz) to service_role;

create function public.station_is_open(p_hours jsonb, p_at timestamptz)
returns boolean language plpgsql stable set search_path = ''
as $$
declare
  v_local timestamp := p_at at time zone 'Asia/Kuala_Lumpur';
  v_clock text;
  v_today text;
  v_yesterday text;
  v_interval jsonb;
begin
  v_clock := to_char(v_local,'HH24:MI');
  v_today := lower(trim(to_char(v_local,'Day')));
  v_yesterday := lower(trim(to_char(v_local - interval '1 day','Day')));
  if jsonb_typeof(p_hours -> v_today) = 'array' then
    for v_interval in select value from jsonb_array_elements(p_hours -> v_today) loop
      if ((v_interval->>'open') < (v_interval->>'close')
           and v_clock >= (v_interval->>'open') and v_clock < (v_interval->>'close'))
         or ((v_interval->>'open') > (v_interval->>'close')
           and v_clock >= (v_interval->>'open')) then
        return true;
      end if;
    end loop;
  end if;
  if jsonb_typeof(p_hours -> v_yesterday) = 'array' then
    for v_interval in select value from jsonb_array_elements(p_hours -> v_yesterday) loop
      if (v_interval->>'open') > (v_interval->>'close')
         and v_clock < (v_interval->>'close') then
        return true;
      end if;
    end loop;
  end if;
  return false;
end $$;
revoke all on function public.station_is_open(jsonb,timestamptz) from public, anon, authenticated;
grant execute on function public.station_is_open(jsonb,timestamptz) to service_role;

create function public.current_station_hours()
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare v_station public.stations%rowtype; v_status text;
begin
  select * into v_station from public.stations limit 1;
  if not found then return null; end if;
  v_status := case when v_station.issuance_paused then 'paused'
    when public.station_is_open(v_station.operating_hours,clock_timestamp()) then 'open'
    else 'closed' end;
  return jsonb_build_object(
    'stationId',v_station.id,'name',v_station.name,
    'timezone','Asia/Kuala_Lumpur','operatingHours',v_station.operating_hours,
    'operatingStatus',v_status,'pauseReason',v_station.pause_reason,
    'version',v_station.version,'updatedAt',public.utc_iso(v_station.updated_at));
end $$;
revoke all on function public.current_station_hours() from public, anon, authenticated;
grant execute on function public.current_station_hours() to service_role;

create function public.current_queue_summary()
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_station public.stations%rowtype;
  v_date date := (clock_timestamp() at time zone 'Asia/Kuala_Lumpur')::date;
  v_status text;
  v_called text;
  v_waiting integer;
  v_announcement text;
begin
  select * into v_station from public.stations limit 1;
  if not found then return null; end if;
  v_status := case when v_station.issuance_paused then 'paused'
    when public.station_is_open(v_station.operating_hours,clock_timestamp()) then 'open'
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
revoke all on function public.current_queue_summary() from public, anon, authenticated;
grant execute on function public.current_queue_summary() to service_role;

create function public.project_ticket(p_ticket public.tickets)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'id',p_ticket.id,'displayNumber',p_ticket.display_number,
    'status',p_ticket.status,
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
revoke all on function public.project_ticket(public.tickets) from public, anon, authenticated;
grant execute on function public.project_ticket(public.tickets) to service_role;

create function public.active_ticket_for_browser(p_digest_hex text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare v_ticket public.tickets%rowtype;
begin
  if p_digest_hex !~ '^[0-9a-f]{64}$' then return null; end if;
  select * into v_ticket from public.tickets where
    browser_credential_digest=decode(p_digest_hex,'hex')
    and status in ('waiting','called') limit 1;
  if not found then return null; end if;
  return public.project_ticket(v_ticket);
end $$;
revoke all on function public.active_ticket_for_browser(text) from public, anon, authenticated;
grant execute on function public.active_ticket_for_browser(text) to service_role;

create function public.ticket_record_for_token(p_digest_hex text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare v_ticket public.tickets%rowtype;
begin
  if p_digest_hex !~ '^[0-9a-f]{64}$' then return null; end if;
  select * into v_ticket from public.tickets
    where token_digest=decode(p_digest_hex,'hex') limit 1;
  if not found then return null; end if;
  return jsonb_build_object('stationId',v_ticket.station_id,
    'keyVersion',v_ticket.token_key_version,
    'tokenDigest',encode(v_ticket.token_digest,'hex'),
    'ticket',public.project_ticket(v_ticket));
end $$;
revoke all on function public.ticket_record_for_token(text) from public, anon, authenticated;
grant execute on function public.ticket_record_for_token(text) to service_role;

create function public.charge_agent_request(p_station_id uuid,p_browser_digest bytea)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare v_now timestamptz := clock_timestamp(); v_count integer; v_minute timestamptz;
begin
  if octet_length(p_browser_digest) <> 32 then
    return jsonb_build_object('code','VALIDATION_ERROR');
  end if;
  if not exists(select 1 from public.stations where id=p_station_id) then
    return jsonb_build_object('code','NOT_FOUND');
  end if;
  v_minute := date_trunc('minute',v_now);
  v_count := public.charge_rate_bucket('agent_browser',p_station_id,p_browser_digest,10,v_minute);
  if v_count > 10 then
    return jsonb_build_object('code','RATE_LIMITED','retryAfter',
      greatest(1,ceil(extract(epoch from v_minute+interval '1 minute'-v_now))::integer));
  end if;
  return jsonb_build_object('code','OK');
end $$;
revoke all on function public.charge_agent_request(uuid,bytea) from public, anon, authenticated;
grant execute on function public.charge_agent_request(uuid,bytea) to service_role;
