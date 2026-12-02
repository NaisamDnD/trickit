-- ============================================================================
-- LICK IT — Initial PostgreSQL Schema, Triggers, RPCs & Row Level Security
-- Migration: 0001_initial_schema.sql
-- ============================================================================

-- Ensure pgcrypto is available for gen_random_uuid()
create extension if not exists pgcrypto;

-- ============================================================================
-- 1. TABLES
-- ============================================================================

-- 1.1 User Profiles (1:1 with auth.users)
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text unique not null,
  avatar_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint profiles_username_length check (char_length(btrim(username)) between 2 and 32)
);

-- 1.2 Games (Completed & Persisted Match Records)
create table if not exists public.games (
  id uuid primary key default gen_random_uuid(),
  room_code text not null,
  room_visibility text not null check (room_visibility in ('public', 'private')),
  status text not null,
  host_id uuid references public.profiles(id) on delete set null,
  settings jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  completed_at timestamptz
);

-- 1.3 Game Players (Participants in a Game — Registered Users or Guests)
create table if not exists public.game_players (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games(id) on delete cascade,
  player_id uuid references public.profiles(id) on delete set null,
  guest_token text,
  display_name text not null,
  avatar_id text,
  final_score integer not null default 0,
  placement integer,
  created_at timestamptz not null default now()
);

-- 1.4 Game Rounds (Per-Round History & Scoring Breakdown)
create table if not exists public.game_rounds (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games(id) on delete cascade,
  round_number integer not null,
  storyteller_id text not null,
  clue text not null,
  results jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  constraint game_rounds_game_round_unique unique (game_id, round_number),
  constraint game_rounds_round_number_positive check (round_number >= 1)
);

-- 1.5 Cards (Catalog of Illustrated Game Cards)
create table if not exists public.cards (
  id text primary key,
  image_path text not null,
  thumbnail_path text not null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- 1.6 Player Statistics (Aggregate Leaderboard & Lifetime Stats)
create table if not exists public.player_statistics (
  player_id uuid primary key references public.profiles(id) on delete cascade,
  games_played integer not null default 0,
  games_won integer not null default 0,
  total_points integer not null default 0,
  correct_guesses integer not null default 0,
  decoy_votes_received integer not null default 0,
  updated_at timestamptz not null default now(),
  constraint player_statistics_non_negative check (
    games_played >= 0
    and games_won >= 0
    and total_points >= 0
    and correct_guesses >= 0
    and decoy_votes_received >= 0
  )
);

-- ============================================================================
-- 2. INDEXES
-- ============================================================================

-- Profiles
create unique index if not exists idx_profiles_username_lower
  on public.profiles (lower(username));

-- Games
create index if not exists idx_games_room_code
  on public.games (room_code);

create index if not exists idx_games_host_id
  on public.games (host_id)
  where host_id is not null;

create index if not exists idx_games_completed_at
  on public.games (completed_at desc)
  where completed_at is not null;

create index if not exists idx_games_public_completed
  on public.games (completed_at desc)
  where room_visibility = 'public' and completed_at is not null;

-- Game Players
create index if not exists idx_game_players_game_id
  on public.game_players (game_id);

create index if not exists idx_game_players_player_id
  on public.game_players (player_id)
  where player_id is not null;

create index if not exists idx_game_players_game_placement
  on public.game_players (game_id, placement);

-- Game Rounds (unique constraint already indexes (game_id, round_number))
create index if not exists idx_game_rounds_created_at
  on public.game_rounds (created_at desc);

-- Player Statistics (leaderboards)
create index if not exists idx_player_statistics_leaderboard_points
  on public.player_statistics (total_points desc, games_won desc);

create index if not exists idx_player_statistics_leaderboard_wins
  on public.player_statistics (games_won desc, total_points desc);

-- ============================================================================
-- 3. FUNCTIONS & TRIGGERS
-- ============================================================================

-- 3.1 Generic updated_at timestamp trigger
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_profiles_set_updated_at on public.profiles;
create trigger trg_profiles_set_updated_at
  before update on public.profiles
  for each row
  execute function public.set_updated_at();

drop trigger if exists trg_player_statistics_set_updated_at on public.player_statistics;
create trigger trg_player_statistics_set_updated_at
  before update on public.player_statistics
  for each row
  execute function public.set_updated_at();

-- 3.2 Automatic profile & statistics provisioning on auth.users signup
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_raw_username text;
  v_base_username text;
  v_final_username text;
  v_avatar_url text;
  v_suffix text;
begin
  v_raw_username := coalesce(
    nullif(btrim(new.raw_user_meta_data ->> 'username'), ''),
    nullif(btrim(new.raw_user_meta_data ->> 'display_name'), ''),
    nullif(split_part(coalesce(new.email, ''), '@', 1), ''),
    'player'
  );

  -- Strip unsupported characters and clamp base length to leave room for uniqueness suffix
  v_base_username := regexp_replace(v_raw_username, '[^a-zA-Z0-9_\- ]', '', 'g');
  v_base_username := btrim(v_base_username);

  if char_length(v_base_username) < 2 then
    v_base_username := 'player';
  end if;

  v_base_username := left(v_base_username, 24);
  v_final_username := v_base_username;

  -- Resolve case-insensitive username collision deterministically
  if exists (select 1 from public.profiles where lower(username) = lower(v_final_username)) then
    v_suffix := substr(replace(new.id::text, '-', ''), 1, 6);
    v_final_username := left(v_base_username, 25) || '_' || v_suffix;
  end if;

  v_avatar_url := nullif(btrim(new.raw_user_meta_data ->> 'avatar_url'), '');

  insert into public.profiles (id, username, avatar_url)
  values (new.id, v_final_username, v_avatar_url)
  on conflict (id) do nothing;

  insert into public.player_statistics (player_id)
  values (new.id)
  on conflict (player_id) do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row
  execute function public.handle_new_user();

-- 3.3 Atomic player statistics increment RPC (service_role only)
create or replace function public.record_player_game_stats(
  p_player_id uuid,
  p_won boolean default false,
  p_points integer default 0,
  p_correct_guesses integer default 0,
  p_decoy_votes_received integer default 0
)
returns public.player_statistics
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.player_statistics;
begin
  if p_player_id is null then
    raise exception 'p_player_id must not be null';
  end if;

  insert into public.player_statistics (
    player_id,
    games_played,
    games_won,
    total_points,
    correct_guesses,
    decoy_votes_received,
    updated_at
  )
  values (
    p_player_id,
    1,
    case when p_won then 1 else 0 end,
    greatest(coalesce(p_points, 0), 0),
    greatest(coalesce(p_correct_guesses, 0), 0),
    greatest(coalesce(p_decoy_votes_received, 0), 0),
    now()
  )
  on conflict (player_id) do update
  set
    games_played = public.player_statistics.games_played + 1,
    games_won = public.player_statistics.games_won + (case when p_won then 1 else 0 end),
    total_points = public.player_statistics.total_points + greatest(coalesce(p_points, 0), 0),
    correct_guesses = public.player_statistics.correct_guesses + greatest(coalesce(p_correct_guesses, 0), 0),
    decoy_votes_received = public.player_statistics.decoy_votes_received + greatest(coalesce(p_decoy_votes_received, 0), 0),
    updated_at = now()
  returning * into v_row;

  return v_row;
end;
$$;

revoke all on function public.record_player_game_stats(uuid, boolean, integer, integer, integer) from public;
revoke all on function public.record_player_game_stats(uuid, boolean, integer, integer, integer) from anon;
revoke all on function public.record_player_game_stats(uuid, boolean, integer, integer, integer) from authenticated;
grant execute on function public.record_player_game_stats(uuid, boolean, integer, integer, integer) to service_role;

-- 3.4 RLS helper to check whether the caller participated in a game (avoids policy recursion)
create or replace function public.is_game_participant(p_game_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.game_players gp
    where gp.game_id = p_game_id
      and gp.player_id = auth.uid()
  );
$$;

revoke all on function public.is_game_participant(uuid) from public;
grant execute on function public.is_game_participant(uuid) to authenticated, service_role;

-- ============================================================================
-- 4. ROW LEVEL SECURITY (RLS)
-- ============================================================================

alter table public.profiles enable row level security;
alter table public.games enable row level security;
alter table public.game_players enable row level security;
alter table public.game_rounds enable row level security;
alter table public.cards enable row level security;
alter table public.player_statistics enable row level security;

-- 4.1 profiles: public read of username/avatar; users can only update their own row
drop policy if exists "profiles_select_public" on public.profiles;
create policy "profiles_select_public"
  on public.profiles
  for select
  to anon, authenticated
  using (true);

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own"
  on public.profiles
  for update
  to authenticated
  using (auth.uid() = id)
  with check (auth.uid() = id);

-- 4.2 cards: public read; writes restricted to service_role
drop policy if exists "cards_select_public" on public.cards;
create policy "cards_select_public"
  on public.cards
  for select
  to anon, authenticated
  using (true);

-- 4.3 games: authenticated users can read completed games they participated in or public completed games; writes restricted to service_role
drop policy if exists "games_select_completed_participant_or_public" on public.games;
create policy "games_select_completed_participant_or_public"
  on public.games
  for select
  to authenticated
  using (
    (completed_at is not null or status = 'completed')
    and (
      room_visibility = 'public'
      or public.is_game_participant(id)
    )
  );

-- 4.4 game_players: readable for games the authenticated user is allowed to read; writes restricted to service_role
drop policy if exists "game_players_select_readable_games" on public.game_players;
create policy "game_players_select_readable_games"
  on public.game_players
  for select
  to authenticated
  using (
    exists (
      select 1
      from public.games g
      where g.id = game_players.game_id
        and (g.completed_at is not null or g.status = 'completed')
        and (
          g.room_visibility = 'public'
          or public.is_game_participant(g.id)
        )
    )
  );

-- 4.5 game_rounds: readable for games the authenticated user is allowed to read; writes restricted to service_role
drop policy if exists "game_rounds_select_readable_games" on public.game_rounds;
create policy "game_rounds_select_readable_games"
  on public.game_rounds
  for select
  to authenticated
  using (
    exists (
      select 1
      from public.games g
      where g.id = game_rounds.game_id
        and (g.completed_at is not null or g.status = 'completed')
        and (
          g.room_visibility = 'public'
          or public.is_game_participant(g.id)
        )
    )
  );

-- 4.6 player_statistics: public read (leaderboards); writes restricted to service_role
drop policy if exists "player_statistics_select_public" on public.player_statistics;
create policy "player_statistics_select_public"
  on public.player_statistics
  for select
  to anon, authenticated
  using (true);
