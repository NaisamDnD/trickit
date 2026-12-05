-- Supabase security advisor: SECURITY DEFINER functions callable through the REST API.

-- handle_new_user only runs as the on_auth_user_created trigger; nobody should call it via /rest/v1/rpc.
revoke all on function public.handle_new_user() from public, anon, authenticated;

-- is_game_participant backs the games / game_players / game_rounds RLS policies, so signed-in users must keep
-- EXECUTE. Moving it to a schema PostgREST does not expose removes the RPC endpoint; policies reference the
-- function by OID, so they keep working without being recreated.
create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated, service_role;
alter function public.is_game_participant(uuid) set schema private;
