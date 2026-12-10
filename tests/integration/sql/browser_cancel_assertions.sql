-- Cookie-bound cancellation; synthetic owner-only clock, public RPC uses database time.
do $$
declare
  s uuid := '00000000-0000-4000-8000-000000000001';
  b bytea := decode(repeat('71',32),'hex');
  other bytea := decode(repeat('72',32),'hex');
  fp bytea := decode(repeat('ab',32),'hex');
  r jsonb;
  v_ticket_id uuid;
begin
  r := private.cancel_browser_ticket_at(s,b,'cookie-cancel-none-01',0,
    '2030-12-18 06:00:00+00');
  if r->>'code' <> 'NOT_FOUND' then raise exception 'no active ticket: %',r; end if;

  r := private.issue_ticket_at(s,b,'cookie-issue-key-0001',fp,gen_random_uuid(),
    decode(repeat('73',32),'hex'),'v1','2030-12-18 06:00:00+00');
  if r->>'code' <> 'OK' then raise exception 'cookie test issue: %',r; end if;
  v_ticket_id := (r->>'ticketId')::uuid;

  r := private.cancel_browser_ticket_at(s,other,'cookie-cancel-other-1',0,
    '2030-12-18 06:01:00+00');
  if r->>'code' <> 'NOT_FOUND' then raise exception 'foreign cookie cancelled: %',r; end if;
  r := private.cancel_browser_ticket_at(s,b,'cookie-cancel-stale-01',5,
    '2030-12-18 06:01:00+00');
  if r->>'code' <> 'CONFLICT' or r->>'reason' <> 'STALE_VERSION' then
    raise exception 'stale cookie cancel: %',r; end if;
  if (select status from public.tickets where id=v_ticket_id) <> 'waiting' then
    raise exception 'rejected cancel changed ticket'; end if;

  r := private.cancel_browser_ticket_at(s,b,'cookie-cancel-key-0001',0,
    '2030-12-18 06:02:00+00');
  if r->>'code' <> 'OK' or r->>'replay' <> 'false'
     or (r->'ticket'->>'id')::uuid <> v_ticket_id
     or r->'ticket'->>'status' <> 'cancelled' then
    raise exception 'cookie cancel: %',r; end if;
  if (select count(*) from public.queue_events where ticket_id=v_ticket_id
      and action='cancel' and actor_type='browser') <> 1 then
    raise exception 'cookie cancel event missing'; end if;

  -- Interrupted response: the ticket is no longer active but the key replays.
  r := private.cancel_browser_ticket_at(s,b,'cookie-cancel-key-0001',0,
    '2030-12-18 06:03:00+00');
  if r->>'code' <> 'OK' or r->>'replay' <> 'true'
     or (r->'ticket'->>'id')::uuid <> v_ticket_id then
    raise exception 'cookie cancel replay: %',r; end if;
  r := private.cancel_browser_ticket_at(s,b,'cookie-cancel-key-0001',1,
    '2030-12-18 06:03:00+00');
  if r->>'code' <> 'CONFLICT' then raise exception 'changed cookie payload: %',r; end if;
  r := private.cancel_browser_ticket_at(s,other,'cookie-cancel-key-0001',0,
    '2030-12-18 06:03:00+00');
  if r->>'code' <> 'NOT_FOUND' then
    raise exception 'other browser replayed claim: %',r; end if;
  if (select count(*) from public.queue_events where ticket_id=v_ticket_id
      and action='cancel') <> 1 then raise exception 'duplicate cookie cancel event'; end if;

  -- A called ticket cannot be cancelled by its holder.
  r := private.issue_ticket_at(s,b,'cookie-issue-key-0002',fp,gen_random_uuid(),
    decode(repeat('74',32),'hex'),'v1','2030-12-18 06:04:00+00');
  if r->>'code' <> 'OK' then raise exception 'second cookie issue: %',r; end if;
  v_ticket_id := (r->>'ticketId')::uuid;
  update public.tickets set status='called',called_at='2030-12-18 06:05:00+00',
    version=version+1,updated_at='2030-12-18 06:05:00+00' where id=v_ticket_id;
  r := private.cancel_browser_ticket_at(s,b,'cookie-cancel-called-1',1,
    '2030-12-18 06:06:00+00');
  if r->>'code' <> 'CONFLICT' or r->>'reason' <> 'NOT_WAITING' then
    raise exception 'called ticket cancelled: %',r; end if;

  -- At 17:00 the ticket expires first, leaving nothing active to cancel.
  r := private.cancel_browser_ticket_at(s,b,'cookie-cancel-close-01',1,
    '2030-12-18 09:00:00+00');
  if r->>'code' <> 'NOT_FOUND'
     or (select status from public.tickets where id=v_ticket_id) <> 'expired' then
    raise exception 'closing cookie cancel: %',r; end if;
end $$;
