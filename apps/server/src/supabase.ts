import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { isSeated, type RoomSettings, type RoundSummary } from '@trickit/shared';
import { systemClock, type ServerClock } from './clock.js';
import type { ServerConfig } from './config.js';

export interface CompletedGamePlayerSnapshot {
  id: string;
  name: string;
  avatar: string;
  isHost: boolean;
  score: number;
  isSpectator: boolean;
  isWatcher?: boolean;
  isBot: boolean;
}

export interface CompletedGameSnapshot {
  roomCode: string;
  settings: RoomSettings;
  players: readonly CompletedGamePlayerSnapshot[];
  roundHistory: readonly RoundSummary[];
  winnerIds: readonly string[];
}

export interface PersistCompletedGameInput {
  state: CompletedGameSnapshot;
  userIdsByPlayerId: ReadonlyMap<string, string>;
}

export interface GamePersistence {
  isEnabled(): boolean;
  persistCompletedGame(input: PersistCompletedGameInput): Promise<void>;
}

interface PersistedGamePlayerPayload {
  session_player_id: string;
  player_id: string | null;
  display_name: string;
  avatar_id: string;
  final_score: number;
  placement: number;
  won: boolean;
  correct_guesses: number;
  decoy_votes_received: number;
}

interface PersistedGameRoundPayload {
  round_number: number;
  storyteller_id: string;
  clue: string;
  results: {
    outcome: RoundSummary['outcome'];
    storytellerSubmissionId: string;
    storytellerCardId: string;
    revealedSubmissions: RoundSummary['revealedSubmissions'];
    scoreBreakdowns: RoundSummary['scoreBreakdowns'];
  };
}

interface PersistedGamePayload {
  room_code: string;
  room_visibility: RoomSettings['visibility'];
  status: 'completed';
  host_id: string | null;
  settings: RoomSettings;
  completed_at: string;
  players: PersistedGamePlayerPayload[];
  rounds: PersistedGameRoundPayload[];
}

interface SupabaseRpcResponse {
  data?: unknown;
  error: {
    message?: string;
    code?: string;
    details?: string | null;
    hint?: string | null;
    status?: number;
  } | null;
  status?: number;
}

export interface PersistenceRpcClient {
  rpc(
    fn: string,
    params: Record<string, unknown>,
  ): PromiseLike<SupabaseRpcResponse> | Promise<SupabaseRpcResponse>;
}

export interface GamePersistenceOptions {
  client?: PersistenceRpcClient | null;
  clock?: ServerClock;
  maxRetries?: number;
  retryBaseDelayMs?: number;
  sleep?: (ms: number) => Promise<void>;
  reportException?: (err: unknown) => void;
}

export interface AccessTokenVerifierClient {
  auth: {
    getUser(jwt?: string): Promise<{
      data: { user: { id?: string } | null };
      error: { message?: string; status?: number; name?: string; code?: string } | null;
    }>;
  };
}

export interface AccessTokenVerifierOptions {
  client?: AccessTokenVerifierClient | null;
  clock?: ServerClock;
  timeoutMs?: number;
  logger?: Pick<Console, 'error'>;
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const DEFAULT_PERSIST_MAX_RETRIES = 2;
const DEFAULT_PERSIST_RETRY_BASE_MS = 250;
const DEFAULT_VERIFY_TIMEOUT_MS = 5_000;

export function isValidUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_REGEX.test(value);
}

export function isConfiguredSupabaseUrl(url: string | undefined): url is string {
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

export function isConfiguredServiceKey(key: string | undefined): key is string {
  if (!key) {
    return false;
  }
  return key !== 'your-supabase-service-role-key' && key.length >= 16;
}

export function createSupabaseServiceClient(
  config: Pick<ServerConfig, 'supabaseUrl' | 'supabaseServiceRoleKey'>,
): SupabaseClient | null {
  if (
    !isConfiguredSupabaseUrl(config.supabaseUrl) ||
    !isConfiguredServiceKey(config.supabaseServiceRoleKey)
  ) {
    return null;
  }
  return createClient(config.supabaseUrl, config.supabaseServiceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}

function createClockSleep(clock: ServerClock): (ms: number) => Promise<void> {
  return (ms: number) =>
    new Promise((resolve) => {
      const timer = clock.setTimeout(resolve, ms);
      timer.unref?.();
    });
}

export function isTransientSupabaseError(
  error: { message?: string; code?: string; status?: number } | null | undefined,
  httpStatus?: number,
): boolean {
  const status = typeof httpStatus === 'number' ? httpStatus : error?.status;
  if (typeof status === 'number') {
    if (status === 0 || status === 408 || status === 429 || (status >= 500 && status < 600)) {
      return true;
    }
    if (status >= 400 && status < 500) {
      return false;
    }
  }

  const code = typeof error?.code === 'string' ? error.code : '';
  if (code) {
    if (
      code.startsWith('08') ||
      code === '40001' ||
      code === '40P01' ||
      code.startsWith('53') ||
      code.startsWith('57') ||
      code.startsWith('58')
    ) {
      return true;
    }
    if (
      code.startsWith('22') ||
      code.startsWith('23') ||
      code.startsWith('42') ||
      code.startsWith('PGRST')
    ) {
      return false;
    }
  }

  const message = typeof error?.message === 'string' ? error.message : '';
  return /fetch failed|network|timed?\s*out|econn|enotfound|eai_again|socket|502|503|504|bad gateway|service unavailable/i.test(
    message,
  );
}

function isUnexpectedAuthError(error: {
  message?: string;
  status?: number;
  name?: string;
  code?: string;
}): boolean {
  if (typeof error.status === 'number') {
    // 4xx auth errors are expected for invalid/expired JWTs.
    return error.status === 0 || error.status >= 500;
  }
  if (error.name === 'AuthRetryableFetchError' || error.name === 'AuthUnknownError') {
    return true;
  }
  if (
    error.code === 'bad_jwt' ||
    error.code === 'invalid_jwt' ||
    error.code === 'session_not_found' ||
    error.code === 'user_not_found'
  ) {
    return false;
  }
  return true;
}

function toPersistenceError(
  error: { message?: string; code?: string; details?: string | null; status?: number },
  status?: number,
): Error {
  const parts = [
    error.message || 'Supabase persist_completed_game RPC failed',
    error.code ? `(code=${error.code})` : '',
    typeof status === 'number' ? `(status=${status})` : '',
  ].filter(Boolean);
  return new Error(parts.join(' '), { cause: error });
}

/**
 * Builds the single atomic JSON payload sent to `public.persist_completed_game`.
 * Returns null when there are no active human players to persist.
 */
export function buildCompletedGamePayload(
  input: PersistCompletedGameInput,
  completedAt: string = new Date().toISOString(),
): PersistedGamePayload | null {
  const { state, userIdsByPlayerId } = input;

  // Bots, late-joiners, and watchers are never persisted as real user/guest players or stats.
  const activePlayers = state.players.filter(isSeated);
  const humanActivePlayers = activePlayers.filter((p) => !p.isBot);
  if (humanActivePlayers.length === 0) {
    return null;
  }

  const hostPlayer = state.players.find((p) => p.isHost && !p.isBot);
  const rawHostUserId = hostPlayer ? (userIdsByPlayerId.get(hostPlayer.id) ?? null) : null;
  const hostId = rawHostUserId && isValidUuid(rawHostUserId) ? rawHostUserId : null;

  const sortedScores = [...activePlayers].map((p) => p.score).sort((a, b) => b - a);
  const winnerSet = new Set(state.winnerIds);

  // If the same signed-in user occupied multiple seats in one room, bind only their highest-scoring
  // seat to player_id so stats are never double-counted and the partial unique index holds.
  const primarySeatIndexByUserId = new Map<string, number>();
  humanActivePlayers.forEach((player, idx) => {
    const uid = userIdsByPlayerId.get(player.id);
    if (!uid || !isValidUuid(uid)) {
      return;
    }
    const existingIdx = primarySeatIndexByUserId.get(uid);
    if (existingIdx === undefined || player.score > humanActivePlayers[existingIdx]!.score) {
      primarySeatIndexByUserId.set(uid, idx);
    }
  });

  const players: PersistedGamePlayerPayload[] = humanActivePlayers.map((player, idx) => {
    const registeredUserId = userIdsByPlayerId.get(player.id);
    const playerId =
      registeredUserId &&
      isValidUuid(registeredUserId) &&
      primarySeatIndexByUserId.get(registeredUserId) === idx
        ? registeredUserId
        : null;
    const placement = sortedScores.indexOf(player.score) + 1;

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

      const breakdown = round.scoreBreakdowns.find((b) => b.playerId === player.id);
      if (breakdown !== undefined) {
        decoyVotesReceived += breakdown.bonusPoints;
      } else {
        for (const sub of round.revealedSubmissions) {
          if (!sub.isStoryteller && sub.ownerId === player.id) {
            decoyVotesReceived += sub.voterIds?.length ?? 0;
          }
        }
      }
    }

    return {
      session_player_id: player.id,
      player_id: playerId,
      display_name: player.name,
      avatar_id: player.avatar,
      final_score: player.score,
      placement,
      won: winnerSet.has(player.id),
      correct_guesses: correctGuesses,
      decoy_votes_received: decoyVotesReceived,
    };
  });

  const rounds: PersistedGameRoundPayload[] = state.roundHistory.map((round) => ({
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

  return {
    room_code: state.roomCode,
    room_visibility: state.settings.visibility,
    status: 'completed',
    host_id: hostId,
    settings: state.settings,
    completed_at: completedAt,
    players,
    rounds,
  };
}

export type AccessTokenVerifier = (accessToken: string) => Promise<string | undefined>;

/**
 * Resolves a Supabase access token to the signed-in user's id. Without Supabase configured, nobody is
 * signed in, so every token resolves to undefined.
 */
export function createAccessTokenVerifier(
  config: Pick<ServerConfig, 'supabaseUrl' | 'supabaseServiceRoleKey'>,
  options: AccessTokenVerifierOptions = {},
): AccessTokenVerifier {
  const client: AccessTokenVerifierClient | null =
    options.client !== undefined ? options.client : createSupabaseServiceClient(config);

  if (!client) {
    return async () => undefined;
  }

  const activeClient = client;
  const clock = options.clock ?? systemClock;
  const timeoutMs = Math.max(1, options.timeoutMs ?? DEFAULT_VERIFY_TIMEOUT_MS);
  const logger = options.logger ?? console;
  const TIMEOUT_SENTINEL = Symbol('verify_timeout');

  return async (accessToken) => {
    let timeoutHandle: ReturnType<ServerClock['setTimeout']> | undefined;
    const timeoutPromise = new Promise<typeof TIMEOUT_SENTINEL>((resolve) => {
      timeoutHandle = clock.setTimeout(() => resolve(TIMEOUT_SENTINEL), timeoutMs);
      timeoutHandle.unref?.();
    });

    try {
      const getUserPromise = activeClient.auth.getUser(accessToken);
      // Prevent late unhandled rejections if the timeout wins the race.
      void getUserPromise.catch(() => undefined);

      const result = await Promise.race([getUserPromise, timeoutPromise]);
      if (result === TIMEOUT_SENTINEL) {
        logger.error(`[supabase] Access token verification timed out after ${timeoutMs}ms`);
        return undefined;
      }

      const { data, error } = result;
      if (error) {
        if (isUnexpectedAuthError(error)) {
          logger.error('[supabase] Unexpected error verifying access token:', error);
        }
        return undefined;
      }

      const userId = data.user?.id;
      return isValidUuid(userId) ? userId : undefined;
    } catch (err) {
      logger.error('[supabase] Unexpected error verifying access token:', err);
      return undefined;
    } finally {
      if (timeoutHandle) {
        clock.clearTimeout(timeoutHandle);
      }
    }
  };
}

/**
 * Optional server-side Supabase persistence adapter.
 * Gracefully no-ops when SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY is unset.
 */
export function createGamePersistence(
  config: Pick<ServerConfig, 'supabaseUrl' | 'supabaseServiceRoleKey'>,
  options: GamePersistenceOptions = {},
): GamePersistence {
  const client: PersistenceRpcClient | null =
    options.client !== undefined ? options.client : createSupabaseServiceClient(config);

  const clock = options.clock ?? systemClock;
  const maxRetries = Math.max(0, options.maxRetries ?? DEFAULT_PERSIST_MAX_RETRIES);
  const retryBaseDelayMs = Math.max(0, options.retryBaseDelayMs ?? DEFAULT_PERSIST_RETRY_BASE_MS);
  const sleep = options.sleep ?? createClockSleep(clock);
  const reportException = options.reportException ?? (() => {});

  return {
    isEnabled(): boolean {
      return client !== null;
    },

    async persistCompletedGame(input: PersistCompletedGameInput): Promise<void> {
      if (!client) {
        return;
      }

      const payload = buildCompletedGamePayload(input, new Date(clock.now()).toISOString());
      if (!payload) {
        return;
      }

      let lastErr: Error | null = null;

      for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
        try {
          const response = await client.rpc('persist_completed_game', {
            p_payload: payload,
          });

          if (!response.error) {
            return;
          }

          const err = toPersistenceError(response.error, response.status);
          lastErr = err;

          const transient = isTransientSupabaseError(response.error, response.status);
          if (!transient || attempt >= maxRetries) {
            break;
          }
        } catch (thrown) {
          lastErr = thrown instanceof Error ? thrown : new Error(String(thrown));
          const errLike =
            thrown && typeof thrown === 'object'
              ? (thrown as { message?: string; code?: string; status?: number })
              : { message: String(thrown) };
          if (!isTransientSupabaseError(errLike) || attempt >= maxRetries) {
            break;
          }
        }

        const delayMs = retryBaseDelayMs * 2 ** attempt;
        if (delayMs > 0) {
          await sleep(delayMs);
        }
      }

      if (lastErr) {
        console.error('[supabase] Failed to persist completed game:', lastErr);
        reportException(lastErr);
      }
    },
  };
}
