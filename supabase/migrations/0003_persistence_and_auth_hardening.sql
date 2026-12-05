-- ============================================================================
-- LICK IT — Atomic Persistence, Schema Hardening & Auth Trigger Fixes
-- Migration: 0003_persistence_and_auth_hardening.sql
--
-- Idempotent and safe to run on a live database with 0001 + 0002 applied.
-- ============================================================================

-- ============================================================================
-- 1. SCHEMA HARDENING (D4, D8, D11)
-- ============================================================================

-- D8: Persist the in-room session player id so game_rounds references resolve.
alter table public.game_players
  add column if not exists session_player_id text;

create index if not exists idx_game_players_game_session_player
  on public.game_players (game_id, session_player_id)
  where session_player_id is not null;

-- D4: Remove any pre-existing duplicate (game_id, player_id) rows before adding
-- the partial unique index (keeps the highest-scoring / earliest row per user).
delete from public.game_players gp
using (
  select
    id,
    row_number() over (
      partition by game_id, player_id
      order by final_score desc, created_at asc, id asc
    ) as rn
  from public.game_players
  where player_id is not null
) ranked
where gp.id = ranked.id
  and ranked.rn > 1;

create unique index if not exists idx_game_players_game_player_unique
  on public.game_players (game_id, player_id)
  where player_id is not null;

-- D11: Drop the unused public.cards catalog table (cards are served from static/storage manifests).
drop table if exists public.cards;

-- ============================================================================
-- 2. FUNCTION HARDENING (D6, D7, D9, D11)
-- ============================================================================

-- D11: Pin search_path on set_updated_at trigger function.
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- D9: Explicitly revoke anon execution on RLS helper is_game_participant.
revoke all on function public.is_game_participant(uuid) from public;
revoke all on function public.is_game_participant(uuid) from anon;
grant execute on function public.is_game_participant(uuid) to authenticated, service_role;

-- D6 & D7: Harden handle_new_user:
--   - reads avatar_id (falling back to avatar_url)
--   - preserves non-ASCII characters while stripping control/invisible/bidi chars
--   - normalizes & truncates BEFORE checking minimum length
--   - retries with a fresh random suffix on unique_violation in a bounded loop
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
  v_attempt integer;
begin
  v_raw_username := coalesce(
    nullif(btrim(new.raw_user_meta_data ->> 'username'), ''),
    nullif(btrim(new.raw_user_meta_data ->> 'display_name'), ''),
    nullif(split_part(coalesce(new.email, ''), '@', 1), ''),
    'player'
  );

  -- Replace control chars with spaces, strip zero-width/bidi formatting chars,
  -- collapse whitespace, trim, and clamp to 24 chars BEFORE checking length.
  v_base_username := regexp_replace(v_raw_username, '[\u0001-\u001F\u007F-\u009F]', ' ', 'g');
  v_base_username := regexp_replace(
    v_base_username,
    '[\u034F\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]',
    '',
    'g'
  );
  v_base_username := btrim(regexp_replace(v_base_username, '\s+', ' ', 'g'));
  v_base_username := btrim(left(v_base_username, 24));

  if char_length(v_base_username) < 2 then
    v_base_username := 'player';
  end if;

  v_avatar_url := coalesce(
    nullif(btrim(new.raw_user_meta_data ->> 'avatar_id'), ''),
    nullif(btrim(new.raw_user_meta_data ->> 'avatar_url'), '')
  );

  for v_attempt in 0..8 loop
    if v_attempt = 0 then
      v_final_username := v_base_username;
    elsif v_attempt < 8 then
      v_suffix := substr(replace(gen_random_uuid()::text, '-', ''), 1, 6);
      v_final_username := btrim(left(v_base_username, 24)) || '_' || v_suffix;
    else
      v_suffix := substr(replace(gen_random_uuid()::text, '-', ''), 1, 12);
      v_final_username := 'player_' || v_suffix;
    end if;

    begin
      insert into public.profiles (id, username, avatar_url)
      values (new.id, v_final_username, v_avatar_url)
      on conflict (id) do nothing;
      exit;
    exception
      when unique_violation then
        if v_attempt = 8 then
          raise;
        end if;
    end;
  end loop;

  insert into public.player_statistics (player_id)
  values (new.id)
  on conflict (player_id) do nothing;

  return new;
end;
$$;

-- ============================================================================
-- 3. ATOMIC COMPLETED-GAME PERSISTENCE RPC (D1, D4, D8)
-- ============================================================================

create or replace function public.persist_completed_game(p_payload jsonb)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uuid_regex constant text := '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-5][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$';
  v_room_code text;
  v_room_visibility text;
  v_status text;
  v_raw_host_id text;
  v_host_id uuid := null;
  v_settings jsonb;
  v_completed_at timestamptz;
  v_game_id uuid;
  v_player jsonb;
  v_round jsonb;
  v_raw_player_id text;
  v_candidate_player_id uuid;
  v_bound_player_id uuid;
  v_seen_player_ids uuid[] := array[]::uuid[];
  v_session_player_id text;
  v_display_name text;
  v_avatar_id text;
  v_final_score integer;
  v_placement integer;
  v_won boolean;
  v_correct_guesses integer;
  v_decoy_votes_received integer;
begin
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then
    raise exception 'p_payload must be a JSON object';
  end if;

  v_room_code := nullif(btrim(p_payload ->> 'room_code'), '');
  if v_room_code is null then
    raise exception 'room_code is required';
  end if;

  v_room_visibility := coalesce(nullif(btrim(p_payload ->> 'room_visibility'), ''), 'private');
  v_status := coalesce(nullif(btrim(p_payload ->> 'status'), ''), 'completed');
  v_settings := coalesce(p_payload -> 'settings', '{}'::jsonb);
  v_completed_at := coalesce(nullif(btrim(p_payload ->> 'completed_at'), '')::timestamptz, now());

  -- Bind host_id only when the referenced profile row exists so missing profiles never abort saves.
  v_raw_host_id := nullif(btrim(p_payload ->> 'host_id'), '');
  if v_raw_host_id is not null and v_raw_host_id ~ v_uuid_regex then
    if exists (select 1 from public.profiles where id = v_raw_host_id::uuid) then
      v_host_id := v_raw_host_id::uuid;
    end if;
  end if;

  insert into public.games (
    room_code,
    room_visibility,
    status,
    host_id,
    settings,
    completed_at
  )
  values (
    v_room_code,
    v_room_visibility,
    v_status,
    v_host_id,
    v_settings,
    v_completed_at
  )
  returning id into v_game_id;

  if jsonb_typeof(p_payload -> 'players') = 'array' then
    for v_player in
      select value from jsonb_array_elements(p_payload -> 'players')
    loop
      v_bound_player_id := null;
      v_raw_player_id := nullif(btrim(v_player ->> 'player_id'), '');

      if v_raw_player_id is not null and v_raw_player_id ~ v_uuid_regex then
        v_candidate_player_id := v_raw_player_id::uuid;
        -- Bind each registered user at most once per game and only if a profile exists.
        if not (v_candidate_player_id = any(v_seen_player_ids))
           and exists (select 1 from public.profiles where id = v_candidate_player_id) then
          v_bound_player_id := v_candidate_player_id;
          v_seen_player_ids := array_append(v_seen_player_ids, v_bound_player_id);
        end if;
      end if;

      v_session_player_id := nullif(btrim(v_player ->> 'session_player_id'), '');
      v_display_name := coalesce(nullif(btrim(v_player ->> 'display_name'), ''), 'Player');
      v_avatar_id := nullif(btrim(v_player ->> 'avatar_id'), '');
      v_final_score := coalesce((v_player ->> 'final_score')::integer, 0);
      v_placement := nullif(btrim(v_player ->> 'placement'), '')::integer;
      v_won := coalesce((v_player ->> 'won')::boolean, false);
      v_correct_guesses := greatest(coalesce((v_player ->> 'correct_guesses')::integer, 0), 0);
      v_decoy_votes_received := greatest(coalesce((v_player ->> 'decoy_votes_received')::integer, 0), 0);

      insert into public.game_players (
        game_id,
        player_id,
        session_player_id,
        display_name,
        avatar_id,
        final_score,
        placement
      )
      values (
        v_game_id,
        v_bound_player_id,
        v_session_player_id,
        v_display_name,
        v_avatar_id,
        v_final_score,
        v_placement
      );

      if v_bound_player_id is not null then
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
          v_bound_player_id,
          1,
          case when v_won then 1 else 0 end,
          greatest(v_final_score, 0),
          v_correct_guesses,
          v_decoy_votes_received,
          now()
        )
        on conflict (player_id) do update
        set
          games_played = public.player_statistics.games_played + 1,
          games_won = public.player_statistics.games_won + (case when v_won then 1 else 0 end),
          total_points = public.player_statistics.total_points + greatest(v_final_score, 0),
          correct_guesses = public.player_statistics.correct_guesses + v_correct_guesses,
          decoy_votes_received = public.player_statistics.decoy_votes_received + v_decoy_votes_received,
          updated_at = now();
      end if;
    end loop;
  end if;

  if jsonb_typeof(p_payload -> 'rounds') = 'array' then
    for v_round in
      select value from jsonb_array_elements(p_payload -> 'rounds')
    loop
      insert into public.game_rounds (
        game_id,
        round_number,
        storyteller_id,
        clue,
        results
      )
      values (
        v_game_id,
        (v_round ->> 'round_number')::integer,
        coalesce(v_round ->> 'storyteller_id', ''),
        coalesce(v_round ->> 'clue', ''),
        coalesce(v_round -> 'results', '{}'::jsonb)
      );
    end loop;
  end if;

  return v_game_id;
end;
$$;

revoke all on function public.persist_completed_game(jsonb) from public;
revoke all on function public.persist_completed_game(jsonb) from anon;
revoke all on function public.persist_completed_game(jsonb) from authenticated;
grant execute on function public.persist_completed_game(jsonb) to service_role;
