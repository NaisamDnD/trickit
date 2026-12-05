import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { GameState } from '@lick-it/game-engine';
import type { ServerConfig } from './config.js';

export interface PersistCompletedGameInput {
  state: GameState;
  userIdsByPlayerId: ReadonlyMap<string, string>;
}

export interface GamePersistence {
  isEnabled(): boolean;
  persistCompletedGame(input: PersistCompletedGameInput): Promise<void>;
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isValidUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_REGEX.test(value);
}

function isConfiguredSupabaseUrl(url: string | undefined): url is string {
  if (!url) {
    return false;
  }
  if (url.includes('your-project-id.supabase.co')) {
    return false;
  }
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function isConfiguredServiceKey(key: string | undefined): key is string {
  if (!key) {
    return false;
  }
  return key !== 'your-supabase-service-role-key' && key.length >= 16;
}

export type AccessTokenVerifier = (accessToken: string) => Promise<string | undefined>;

/**
 * Resolves a Supabase access token to the signed-in user's id. Without Supabase configured, nobody is
 * signed in, so every token resolves to undefined.
 */
export function createAccessTokenVerifier(
  config: Pick<ServerConfig, 'supabaseUrl' | 'supabaseServiceRoleKey'>,
): AccessTokenVerifier {
  if (
    !isConfiguredSupabaseUrl(config.supabaseUrl) ||
    !isConfiguredServiceKey(config.supabaseServiceRoleKey)
  ) {
    return async () => undefined;
  }
  const client = createClient(config.supabaseUrl, config.supabaseServiceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return async (accessToken) => {
    const { data, error } = await client.auth.getUser(accessToken);
    const userId = data.user?.id;
    return !error && isValidUuid(userId) ? userId : undefined;
  };
}

/**
 * Optional server-side Supabase persistence adapter.
 * Gracefully no-ops when SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY is unset.
 */
export function createGamePersistence(
  config: Pick<ServerConfig, 'supabaseUrl' | 'supabaseServiceRoleKey'>,
): GamePersistence {
  let client: SupabaseClient | null = null;

  if (
    isConfiguredSupabaseUrl(config.supabaseUrl) &&
    isConfiguredServiceKey(config.supabaseServiceRoleKey)
  ) {
    client = createClient(config.supabaseUrl, config.supabaseServiceRoleKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });
  }

  return {
    isEnabled(): boolean {
      return client !== null;
    },

    async persistCompletedGame(input: PersistCompletedGameInput): Promise<void> {
      if (!client) {
        return;
      }

      const { state, userIdsByPlayerId } = input;

      try {
        // Bots are never persisted as real user/guest players or stats
        const activePlayers = state.players.filter((p) => !p.isSpectator);
        const humanActivePlayers = activePlayers.filter((p) => !p.isBot);
        if (humanActivePlayers.length === 0) {
          return;
        }

        const hostPlayer = state.players.find((p) => p.isHost && !p.isBot);
        const hostUserId = hostPlayer ? userIdsByPlayerId.get(hostPlayer.id) ?? null : null;

        // 1. Insert completed game record
        const { data: gameRow, error: gameError } = await client
          .from('games')
          .insert({
            room_code: state.roomCode,
            room_visibility: state.settings.visibility,
            status: 'completed',
            host_id: hostUserId && isValidUuid(hostUserId) ? hostUserId : null,
            settings: state.settings,
            completed_at: new Date().toISOString(),
          })
          .select('id')
          .single();

        if (gameError || !gameRow?.id) {
          console.error('[supabase] Failed to insert completed game:', gameError);
          return;
        }

        const gameId = String(gameRow.id);

        // Compute placements (1-based, ties share placement); persist rows only for human players
        const sortedScores = [...activePlayers]
          .map((p) => p.score)
          .sort((a, b) => b - a);

        const gamePlayersRows = humanActivePlayers.map((player) => {
          const registeredUserId = userIdsByPlayerId.get(player.id);
          const placement = sortedScores.indexOf(player.score) + 1;
          return {
            game_id: gameId,
            player_id:
              registeredUserId && isValidUuid(registeredUserId) ? registeredUserId : null,
            display_name: player.name,
            avatar_id: player.avatar,
            final_score: player.score,
            placement,
          };
        });

        // 2. Insert game_players
        if (gamePlayersRows.length > 0) {
          const { error: playersError } = await client
            .from('game_players')
            .insert(gamePlayersRows);
          if (playersError) {
            console.error('[supabase] Failed to insert game_players:', playersError);
          }
        }

        // 3. Insert game_rounds
        if (state.roundHistory.length > 0) {
          const roundRows = state.roundHistory.map((round) => ({
            game_id: gameId,
            round_number: round.roundNumber,
            storyteller_id: round.storytellerId,
            clue: round.clue,
            results: {
              outcome: round.outcome,
              storytellerSubmissionId: round.storytellerSubmissionId,
              storytellerCardId: round.storytellerCardId,
              revealedSubmissions: round.revealedSubmissions,
              scoreBreakdowns: round.scoreBreakdowns,
            },
          }));

          const { error: roundsError } = await client.from('game_rounds').insert(roundRows);
          if (roundsError) {
            console.error('[supabase] Failed to insert game_rounds:', roundsError);
          }
        }

        // 4. Update aggregate player_statistics via record_player_game_stats RPC for registered human users
        const winnerSet = new Set(state.winnerIds);

        for (const player of humanActivePlayers) {
          const userId = userIdsByPlayerId.get(player.id);
          if (!userId || !isValidUuid(userId)) {
            continue;
          }

          let correctGuesses = 0;
          let decoyVotesReceived = 0;

          for (const round of state.roundHistory) {
            const storytellerSub = round.revealedSubmissions.find((s) => s.isStoryteller);
            if (
              round.storytellerId !== player.id &&
              storytellerSub?.voterIds?.includes(player.id)
            ) {
              correctGuesses += 1;
            }

            for (const sub of round.revealedSubmissions) {
              if (!sub.isStoryteller && sub.ownerId === player.id) {
                decoyVotesReceived += sub.voterIds?.length ?? 0;
              }
            }
          }

          const { error: rpcError } = await client.rpc('record_player_game_stats', {
            p_player_id: userId,
            p_won: winnerSet.has(player.id),
            p_points: player.score,
            p_correct_guesses: correctGuesses,
            p_decoy_votes_received: decoyVotesReceived,
          });

          if (rpcError) {
            console.error(
              `[supabase] Failed to record stats for user ${userId}:`,
              rpcError,
            );
          }
        }
      } catch (err) {
        console.error('[supabase] Unexpected error persisting completed game:', err);
      }
    },
  };
}
