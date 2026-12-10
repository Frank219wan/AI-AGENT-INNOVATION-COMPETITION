-- Synthetic local-development station only. Never use real parcel/customer data.
insert into public.stations (id,name,operating_hours)
values (
  '00000000-0000-4000-8000-000000000001',
  'Demo Parcel Station',
  '{"monday":[{"open":"14:00","close":"17:00"}],"tuesday":[{"open":"14:00","close":"17:00"}],"wednesday":[{"open":"14:00","close":"17:00"}],"thursday":[{"open":"14:00","close":"17:00"}],"friday":[{"open":"14:00","close":"17:00"}],"saturday":[{"open":"14:00","close":"17:00"}],"sunday":[{"open":"14:00","close":"17:00"}]}'::jsonb
)
on conflict (id) do nothing;
