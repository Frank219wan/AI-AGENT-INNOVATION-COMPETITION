-- Synthetic owner-only clock tests; public production RPCs use database time.
do $$
declare
  s uuid := '00000000-0000-4000-8000-000000000001';
  b bytea := decode(repeat('e6',32),'hex');
  digest bytea := decode(repeat('e5',32),'hex');
  fp bytea := decode(repeat('ab',32),'hex');
  r jsonb;
  v_ticket_id uuid;
  before_cancel_events integer;
begin
  r := private.issue_ticket_at(s,b,'cancel-issue-key-0001',fp,gen_random_uuid(),
    digest,'v1','2030-12-16 06:00:00+00');
  if r->>'code' <> 'OK' then raise exception 'cancel test issue: %',r; end if;
  v_ticket_id := (r->>'ticketId')::uuid;
  if (select display_number from public.tickets where id=v_ticket_id) <> 'A001' then
    raise exception 'cancel test daily numbering'; end if;
  r := private.cancel_waiting_ticket_at(s,digest,'cancel-retry-key-0001',0,
    '2030-12-16 06:01:00+00');
  if r->>'code' <> 'OK' or r->>'replay' <> 'false'
     or r->'ticket'->>'status' <> 'cancelled'
     or r->'ticket'->>'version' <> '1' then
    raise exception 'cancel result: %',r; end if;
  select count(*) into before_cancel_events from public.queue_events
    where ticket_id=v_ticket_id and action='cancel';
  if before_cancel_events <> 1 then raise exception 'cancel event missing'; end if;
  if public.active_ticket_for_browser(encode(b,'hex')) is not null then
    raise exception 'cancelled ticket remained active'; end if;
  r := private.issue_ticket_at(s,b,'after-cancel-issue-0001',fp,gen_random_uuid(),
    decode(repeat('e7',32),'hex'),'v1','2030-12-16 06:02:00+00');
  if r->>'code' <> 'OK' or
     (select display_number from public.tickets where id=(r->>'ticketId')::uuid) <> 'A002' then
    raise exception 'fresh issue after cancellation: %',r; end if;
  r := private.cancel_waiting_ticket_at(s,digest,'cancel-retry-key-0001',0,
    '2030-12-16 09:00:00+00');
  if r->>'code' <> 'OK' or r->>'replay' <> 'true'
     or r->'ticket'->>'status' <> 'cancelled' then
    raise exception 'cancel replay after close: %',r; end if;
  if (select count(*) from public.queue_events where ticket_id=v_ticket_id
      and action='cancel') <> before_cancel_events then
    raise exception 'duplicate cancel event'; end if;
  r := private.cancel_waiting_ticket_at(s,digest,'cancel-retry-key-0001',1,
    '2030-12-16 09:00:01+00');
  if r->>'code' <> 'CONFLICT' then raise exception 'changed cancel payload: %',r; end if;
  r := private.cancel_waiting_ticket_at(s,digest,'new-cancel-key-00001',1,
    '2030-12-16 09:00:01+00');
  if r->>'code' <> 'CONFLICT' then raise exception 'terminal re-cancel: %',r; end if;
  r := private.cancel_waiting_ticket_at(s,decode(repeat('e8',32),'hex'),
    'wrong-private-token-0001',0,'2030-12-16 06:01:00+00');
  if r->>'code' <> 'NOT_FOUND' then raise exception 'foreign token cancelled: %',r; end if;

  r := private.issue_ticket_at(s,decode(repeat('e9',32),'hex'),
    'closing-cancel-issue-01',fp,gen_random_uuid(),
    decode(repeat('ea',32),'hex'),'v1','2030-12-17 08:59:59+00');
  if r->>'code' <> 'OK' then raise exception 'closing issue: %',r; end if;
  v_ticket_id := (r->>'ticketId')::uuid;
  r := private.cancel_waiting_ticket_at(s,decode(repeat('ea',32),'hex'),
    'closing-cancel-key-0001',0,'2030-12-17 09:00:00+00');
  if r->>'code' <> 'CONFLICT' or
     (select status from public.tickets where id=v_ticket_id) <> 'expired' or
     (select count(*) from public.queue_events where ticket_id=v_ticket_id
       and action='expire') <> 1 or
     (select count(*) from public.queue_events where ticket_id=v_ticket_id
       and action='cancel') <> 0 then
    raise exception 'closing cancel was not expired exactly once: %',r; end if;
end $$;
