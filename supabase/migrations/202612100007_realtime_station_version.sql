-- B8 Realtime hint. Browsers subscribe to Postgres Changes on this one-row-per-station
-- table with the public anon key. It holds only stationId, version and updatedAt:
-- no ticket, token, credential, staff or announcement data. Every queue write
-- already bumps stations.version, so a trigger keeps this row in step and
-- clients refetch authoritative HTTP state on each change.
create table public.station_realtime (
  station_id uuid primary key references public.stations(id),
  version bigint not null check (version >= 0),
  updated_at timestamptz not null
);
alter table public.station_realtime enable row level security;
revoke all on public.station_realtime from public, anon, authenticated;
grant select on public.station_realtime to anon, authenticated;
grant all on public.station_realtime to service_role;
create policy station_realtime_public_read on public.station_realtime
  for select to anon, authenticated using (true);

create function private.sync_station_realtime()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.station_realtime(station_id,version,updated_at)
    values (new.id,new.version,new.updated_at)
  on conflict (station_id) do update
    set version=excluded.version, updated_at=excluded.updated_at
    where public.station_realtime.version is distinct from excluded.version;
  return null;
end $$;
revoke all on function private.sync_station_realtime()
  from public, anon, authenticated, service_role;

create trigger stations_sync_realtime
  after insert or update of version on public.stations
  for each row execute function private.sync_station_realtime();

insert into public.station_realtime(station_id,version,updated_at)
  select id,version,updated_at from public.stations
  on conflict (station_id) do nothing;

-- Supabase creates this publication; plain PostgreSQL test databases do not have it.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.station_realtime;
  end if;
end $$;
