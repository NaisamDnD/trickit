-- Supabase advisor "Auth RLS Initialization Plan": wrapping auth.uid() in a scalar subquery makes Postgres
-- evaluate it once per statement instead of once per row. Same rule, same access.
drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own"
  on public.profiles
  for update
  to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);
