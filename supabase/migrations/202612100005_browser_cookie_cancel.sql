-- Cookie-bound cancellation after GET /api/tickets/me recovery.
-- The browser credential digest proves ownership; the private token is not needed.
-- Replay is resolved through the existing (ticket_id, idempotency_key) claim so an
-- interrupted response returns the original cancelled result.
create function private.cancel_browser_ticket_at(
  p_station_id uuid,p_browser_digest bytea,p_idempotency_key text,
  p_expected_version bigint,p_as_of timestamptz
) returns jsonb language plpgsql set search_path = ''
as $$
declare v_token_digest bytea;
begin
  if octet_length(p_browser_digest) <> 32
     or char_length(p_idempotency_key) not between 16 and 128
     or p_expected_version < 0 then
    return jsonb_build_object('code','VALIDATION_ERROR');
  end if;
  -- An earlier claim by this browser with this key is an exact replay candidate.
  select t.token_digest into v_token_digest
    from public.ticket_cancel_idempotency c
    join public.tickets t on t.id=c.ticket_id
    where t.station_id=p_station_id and t.browser_credential_digest=p_browser_digest
      and c.idempotency_key=p_idempotency_key
    order by c.created_at desc limit 1;
  if not found then
    perform private.expire_due_tickets_at(p_station_id,p_as_of);
    select token_digest into v_token_digest from public.tickets
      where station_id=p_station_id and browser_credential_digest=p_browser_digest
        and status in ('waiting','called')
      limit 1;
    if not found then return jsonb_build_object('code','NOT_FOUND'); end if;
  end if;
  -- Same row lock, state, version, closing and event rules as token cancellation.
  return private.cancel_waiting_ticket_at(p_station_id,v_token_digest,
    p_idempotency_key,p_expected_version,p_as_of);
end $$;
revoke all on function private.cancel_browser_ticket_at(uuid,bytea,text,bigint,timestamptz)
  from public, anon, authenticated, service_role;

create function public.cancel_browser_ticket_hex(
  p_browser_digest_hex text,p_idempotency_key text,p_expected_version bigint
) returns jsonb language plpgsql security definer set search_path = ''
as $$
declare v_station_id uuid; v_now timestamptz;
begin
  if p_browser_digest_hex !~ '^[0-9a-f]{64}$' then
    return jsonb_build_object('code','VALIDATION_ERROR');
  end if;
  select id into v_station_id from public.stations limit 1;
  if v_station_id is null then return jsonb_build_object('code','NOT_FOUND'); end if;
  v_now := private.lock_station_clock(v_station_id);
  if v_now is null then return jsonb_build_object('code','NOT_FOUND'); end if;
  return private.cancel_browser_ticket_at(v_station_id,decode(p_browser_digest_hex,'hex'),
    p_idempotency_key,p_expected_version,v_now);
end $$;
revoke all on function public.cancel_browser_ticket_hex(text,text,bigint)
  from public, anon, authenticated;
grant execute on function public.cancel_browser_ticket_hex(text,text,bigint)
  to service_role;
