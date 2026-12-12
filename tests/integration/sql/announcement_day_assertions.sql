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

-- Migration 011: staff read the live announcement and withdraw it directly.
do $$
declare
  s uuid := '00000000-0000-4000-8000-000000000001';
  staff uuid := '00000000-0000-4000-8000-0000000000a1';
  stranger uuid := '00000000-0000-4000-8000-0000000000a4';
  a uuid; old_a uuid; r jsonb; v bigint;
begin
  r := private.staff_current_announcement_at(stranger,'2031-02-03 03:00:00+00');
  if r->>'code' <> 'FORBIDDEN' then raise exception 'stranger read: %',r; end if;
  update public.announcements set status='withdrawn' where station_id=s and status='published';
  r := private.staff_current_announcement_at(staff,'2031-02-03 03:00:00+00');
  if r->>'code' <> 'OK' or r->'announcement' <> 'null'::jsonb then
    raise exception 'empty read: %',r;
  end if;
  insert into public.announcements (station_id,text,status,created_at,published_at,updated_at)
  values (s,'Synthetic notice','published','2031-02-03 02:00:00+00',
    '2031-02-03 02:00:00+00','2031-02-03 02:00:00+00') returning id into a;
  r := private.staff_current_announcement_at(staff,'2031-02-03 03:00:00+00');
  if r->'announcement'->>'id' <> a::text or r->'announcement'->>'text' <> 'Synthetic notice'
     or (r->'announcement'->>'visibleToStudents')::boolean is not true then
    raise exception 'same-day read: %',r;
  end if;
  -- 2031-02-04 01:00 KL is the next operating date: still live, hidden from students.
  r := private.staff_current_announcement_at(staff,'2031-02-03 17:00:00+00');
  if (r->'announcement'->>'visibleToStudents')::boolean is not false then
    raise exception 'next-day visibility: %',r;
  end if;
  r := private.staff_withdraw_announcement_at(stranger,a,'2031-02-03 03:00:00+00');
  if r->>'code' <> 'FORBIDDEN' then raise exception 'stranger withdraw: %',r; end if;
  r := private.staff_withdraw_announcement_at(staff,gen_random_uuid(),'2031-02-03 03:00:00+00');
  if r->>'code' <> 'NOT_FOUND' then raise exception 'unknown withdraw: %',r; end if;
  r := private.staff_withdraw_announcement_at(staff,null,'2031-02-03 03:00:00+00');
  if r->>'code' <> 'VALIDATION_ERROR' then raise exception 'null withdraw: %',r; end if;
  select version into v from public.stations where id=s;
  r := private.staff_withdraw_announcement_at(staff,a,'2031-02-03 03:00:00+00');
  if r->>'code' <> 'OK' or (r->>'changed')::boolean is not true
     or (r->>'queueVersion')::bigint <> v+1 then
    raise exception 'withdraw: % (version %)',r,v;
  end if;
  if (select status from public.announcements where id=a) <> 'withdrawn' then
    raise exception 'announcement not withdrawn';
  end if;
  if not exists(select 1 from public.queue_events where action='withdraw_announcement'
      and actor_id=staff and metadata->>'announcementId'=a::text) then
    raise exception 'withdrawal not audited';
  end if;
  -- Retry is a no-op success that does not bump the version again.
  r := private.staff_withdraw_announcement_at(staff,a,'2031-02-03 03:00:05+00');
  if r->>'code' <> 'OK' or (r->>'changed')::boolean is not false
     or (r->>'queueVersion')::bigint <> v+1 then
    raise exception 'withdraw replay: %',r;
  end if;
  r := private.staff_current_announcement_at(staff,'2031-02-03 03:00:10+00');
  if r->'announcement' <> 'null'::jsonb then raise exception 'still live: %',r; end if;
end $$;
