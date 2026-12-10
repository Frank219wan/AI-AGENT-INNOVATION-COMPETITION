-- The public Realtime table mirrors only the station version, and only for reads.
do $$
declare s uuid := '00000000-0000-4000-8000-000000000001'; r jsonb;
begin
  if (select array_agg(column_name::text order by column_name) from information_schema.columns
      where table_schema='public' and table_name='station_realtime')
     <> array['station_id','updated_at','version'] then
    raise exception 'station_realtime exposes unexpected columns'; end if;
  if (select version from public.station_realtime where station_id=s)
     <> (select version from public.stations where id=s) then
    raise exception 'realtime version out of sync'; end if;
  r := private.issue_ticket_at(s,decode(repeat('5a01',16),'hex'),'realtime-issue-key-01',
    decode(repeat('ab',32),'hex'),gen_random_uuid(),decode(repeat('5b01',16),'hex'),'v1',
    '2030-12-23 06:00:00+00');
  if r->>'code' <> 'OK' then raise exception 'realtime issue: %',r; end if;
  if (select version from public.station_realtime where station_id=s)
     <> (select version from public.stations where id=s)
     or (select updated_at from public.station_realtime where station_id=s)
     <> '2030-12-23 06:00:00+00' then
    raise exception 'realtime version not bumped by issuance'; end if;
end $$;
