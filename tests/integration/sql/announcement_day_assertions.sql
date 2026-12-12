-- Students see only an announcement published on the current KL operating date.
do $$
declare
  s uuid := '00000000-0000-4000-8000-000000000001';
  today_kl date := (clock_timestamp() at time zone 'Asia/Kuala_Lumpur')::date;
  r jsonb;
begin
  update public.announcements set status='withdrawn' where station_id=s and status='published';
  insert into public.announcements (station_id,text,status,created_at,published_at,updated_at)
  values (s,'Stale notice from yesterday','published',
    (today_kl - 1 + time '12:00') at time zone 'Asia/Kuala_Lumpur',
    (today_kl - 1 + time '12:00') at time zone 'Asia/Kuala_Lumpur',
    (today_kl - 1 + time '12:00') at time zone 'Asia/Kuala_Lumpur');
  r := public.current_queue_summary();
  if r->'announcement' <> 'null'::jsonb then
    raise exception 'previous-day announcement leaked to students: %',r->'announcement';
  end if;
  update public.announcements set status='withdrawn' where station_id=s and status='published';
  insert into public.announcements (station_id,text,status,created_at,published_at,updated_at)
  values (s,'Counter closes early today','published',
    clock_timestamp(),clock_timestamp(),clock_timestamp());
  r := public.current_queue_summary();
  if r->>'announcement' is distinct from 'Counter closes early today' then
    raise exception 'same-day announcement missing: %',r->'announcement';
  end if;
  update public.announcements set status='withdrawn' where station_id=s and status='published';
  if public.current_queue_summary()->'announcement' <> 'null'::jsonb then
    raise exception 'withdrawn announcement still shown';
  end if;
end $$;
