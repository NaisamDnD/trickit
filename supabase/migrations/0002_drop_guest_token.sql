-- Guest reconnect tokens are seat credentials and were readable by other signed-in users.
-- They are no longer written; drop the column and every token already stored in it.
alter table if exists public.game_players drop column if exists guest_token;
