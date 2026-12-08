-- Newer Supabase projects no longer grant table access in `public` to API roles by default.
-- The server key (service_role) is used only by trusted server code and scripts
-- (bootstrap, demo seed, later the Excel import); it bypasses RLS by design.
-- Signed-in users (authenticated) keep the explicit, RLS-limited grants from the core migration.
grant usage on schema public to authenticated, service_role;

grant all on all tables    in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;

-- Objects created by later migrations get the same access for service_role.
alter default privileges in schema public grant all on tables    to service_role;
alter default privileges in schema public grant all on sequences to service_role;
alter default privileges in schema public grant execute on functions to service_role;
