-- Synthetic local-development station only. Never use real parcel/customer data.
insert into public.stations (id,name,operating_hours)
values (
  '00000000-0000-4000-8000-000000000001',
  'Demo Parcel Station',
  '{"monday":[{"open":"10:00","close":"18:00"}],"tuesday":[{"open":"10:00","close":"18:00"}],"wednesday":[{"open":"10:00","close":"18:00"}],"thursday":[{"open":"10:00","close":"18:00"}],"friday":[{"open":"10:00","close":"18:00"}],"saturday":[{"open":"10:00","close":"18:00"}],"sunday":[{"open":"10:00","close":"18:00"}]}'::jsonb
)
on conflict (id) do nothing;
