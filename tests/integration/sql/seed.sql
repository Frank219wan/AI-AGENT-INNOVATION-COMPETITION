-- Fictional station; local test database only.
insert into public.stations(id,name,operating_hours)
values (
  '00000000-0000-4000-8000-000000000001',
  'Synthetic Parcel Station',
  '{"monday":[{"open":"00:00","close":"23:59"}],"tuesday":[{"open":"00:00","close":"23:59"}],"wednesday":[{"open":"00:00","close":"23:59"}],"thursday":[{"open":"00:00","close":"23:59"}],"friday":[{"open":"00:00","close":"23:59"}],"saturday":[{"open":"00:00","close":"23:59"}],"sunday":[{"open":"00:00","close":"23:59"}]}'::jsonb
);
