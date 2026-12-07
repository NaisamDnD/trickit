-- Drop the unused record_player_game_stats RPC from migration 0001.
-- Superseded by public.persist_completed_game(jsonb) in migration 0003, which upserts
-- public.player_statistics atomically alongside public.games, game_players, and game_rounds.

drop function if exists public.record_player_game_stats(uuid, boolean, integer, integer, integer);
