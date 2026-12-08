import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_ROOM_SETTINGS } from '@trickit/shared';
import type { GameState } from '@trickit/game-engine';
import { ManualClock } from './test-helpers.js';
import {
  buildCompletedGamePayload,
  createAccessTokenVerifier,
  createGamePersistence,
  isTransientSupabaseError,
  type AccessTokenVerifierClient,
  type PersistenceRpcClient,
} from './supabase.js';

const USER_A = '11111111-1111-4111-8111-111111111111';
const USER_B = '22222222-2222-4222-8222-222222222222';

function makeCompletedGameState(overrides: Partial<GameState> = {}): GameState {
  return {
    roomId: 'room-1',
    roomCode: 'ABCD12',
    phase: 'GAME_RESULTS',
    settings: { ...DEFAULT_ROOM_SETTINGS, visibility: 'public' },
    players: [
      {
        id: 'p-host',
        name: 'Alice',
        avatar: 'fox',
        isHost: true,
        isReady: true,
        isConnected: true,
        score: 32,
        hand: [],
        seatIndex: 0,
        isSpectator: false,
        isWatcher: false,
        isBot: false,
        isPremium: false,
      },
      {
        id: 'p-guest',
        name: 'Bob',
        avatar: 'owl',
        isHost: false,
        isReady: true,
        isConnected: true,
        score: 20,
        hand: [],
        seatIndex: 1,
        isSpectator: false,
        isWatcher: false,
        isBot: false,
        isPremium: false,
      },
      {
        id: 'p-bot',
        name: 'Botly',
        avatar: 'cat',
        isHost: false,
        isReady: true,
        isConnected: true,
        score: 25,
        hand: [],
        seatIndex: 2,
        isSpectator: false,
        isWatcher: false,
        isBot: true,
        isPremium: false,
      },
      {
        id: 'p-spec',
        name: 'LateJoiner',
        avatar: 'moon',
        isHost: false,
        isReady: false,
        isConnected: true,
        score: 0,
        hand: [],
        seatIndex: 3,
        isSpectator: true,
        isWatcher: false,
        isBot: false,
        isPremium: false,
      },
      {
        id: 'p-watcher',
        name: 'Watcher',
        avatar: 'star',
        isHost: false,
        isReady: false,
        isConnected: true,
        score: 0,
        hand: [],
        seatIndex: -1,
        isSpectator: false,
        isWatcher: true,
        isBot: false,
        isPremium: false,
      },
    ],
    roundNumber: 2,
    storytellerIndex: 0,
    storytellerId: 'p-host',
    clue: 'lantern light',
    storytellerCardId: 'card_001',
    deck: [],
    discardPile: [],
    allCardIds: [],
    submissions: {},
    revealedSubmissions: [],
    votes: {},
    lastRoundSummary: null,
    roundHistory: [
      {
        roundNumber: 1,
        storytellerId: 'p-host',
        clue: 'lantern light',
        outcome: 'SOME_GUESSED',
        storytellerSubmissionId: 'sub-1',
        storytellerCardId: 'card_001',
        revealedSubmissions: [
          {
            submissionId: 'sub-1',
            cardId: 'card_001',
            ownerId: 'p-host',
            isStoryteller: true,
            voterIds: ['p-guest'],
          },
          {
            submissionId: 'sub-2',
            cardId: 'card_002',
            ownerId: 'p-guest',
            isStoryteller: false,
            voterIds: ['p-bot'],
          },
          {
            submissionId: 'sub-3',
            cardId: 'card_003',
            ownerId: 'p-bot',
            isStoryteller: false,
            voterIds: [],
          },
        ],
        scoreBreakdowns: [],
      },
      {
        roundNumber: 2,
        storytellerId: 'p-guest',
        clue: 'clockwork sea',
        outcome: 'SOME_GUESSED',
        storytellerSubmissionId: 'sub-4',
        storytellerCardId: 'card_004',
        revealedSubmissions: [
          {
            submissionId: 'sub-4',
            cardId: 'card_004',
            ownerId: 'p-guest',
            isStoryteller: true,
            voterIds: ['p-host'],
          },
          {
            submissionId: 'sub-5',
            cardId: 'card_005',
            ownerId: 'p-host',
            isStoryteller: false,
            voterIds: ['p-bot'],
          },
        ],
        scoreBreakdowns: [],
      },
    ],
    winnerIds: ['p-host'],
    gameEndReason: 'WINNING_SCORE',
    phaseDeadlineAt: null,
    teams: [],
    ...overrides,
  };
}

describe('buildCompletedGamePayload', () => {
  it('builds an atomic payload with session_player_id, placements, stats, and excludes bots/spectators', () => {
    const state = makeCompletedGameState();
    const userIdsByPlayerId = new Map<string, string>([
      ['p-host', USER_A],
      ['p-guest', 'not-a-uuid'],
    ]);

    const payload = buildCompletedGamePayload(
      { state, userIdsByPlayerId },
      '2026-01-01T00:00:00.000Z',
    );

    expect(payload).not.toBeNull();
    expect(payload?.room_code).toBe('ABCD12');
    expect(payload?.room_visibility).toBe('public');
    expect(payload?.status).toBe('completed');
    expect(payload?.host_id).toBe(USER_A);
    expect(payload?.completed_at).toBe('2026-01-01T00:00:00.000Z');

    expect(payload?.players).toHaveLength(2);

    // Placement reflects active player scores including bots (32, 25, 20 -> host=#1, guest=#3)
    expect(payload?.players[0]).toEqual({
      session_player_id: 'p-host',
      player_id: USER_A,
      display_name: 'Alice',
      avatar_id: 'fox',
      final_score: 32,
      placement: 1,
      won: true,
      correct_guesses: 1,
      decoy_votes_received: 1,
    });
    expect(payload?.players[1]).toEqual({
      session_player_id: 'p-guest',
      player_id: null,
      display_name: 'Bob',
      avatar_id: 'owl',
      final_score: 20,
      placement: 3,
      won: false,
      correct_guesses: 1,
      decoy_votes_received: 1,
    });

    expect(payload?.rounds).toHaveLength(2);
    expect(payload?.rounds[0]?.storyteller_id).toBe('p-host');
  });

  it('dedupes duplicate registered user ids across seats while keeping session_player_id', () => {
    const state = makeCompletedGameState();
    // Both human seats signed in as USER_A; p-host has higher score (32 > 20)
    const userIdsByPlayerId = new Map<string, string>([
      ['p-host', USER_A],
      ['p-guest', USER_A],
    ]);

    const payload = buildCompletedGamePayload({ state, userIdsByPlayerId });
    expect(payload?.players).toHaveLength(2);
    expect(payload?.players.map((p) => [p.session_player_id, p.player_id])).toEqual([
      ['p-host', USER_A],
      ['p-guest', null],
    ]);
  });

  it('returns null when there are no active human players', () => {
    const state = makeCompletedGameState({
      players: [
        {
          id: 'p-bot',
          name: 'Bot',
          avatar: 'cat',
          isHost: false,
          isReady: true,
          isConnected: true,
          score: 30,
          hand: [],
          seatIndex: 0,
          isSpectator: false,
          isWatcher: false,
          isBot: true,
          isPremium: false,
        },
      ],
    });
    expect(buildCompletedGamePayload({ state, userIdsByPlayerId: new Map() })).toBeNull();
  });
});

describe('isTransientSupabaseError', () => {
  it('flags network, 5xx, 408, 429, and transient PostgreSQL codes as transient', () => {
    expect(isTransientSupabaseError({ message: 'Internal Server Error' }, 503)).toBe(true);
    expect(isTransientSupabaseError({ message: 'Rate limited' }, 429)).toBe(true);
    expect(isTransientSupabaseError({ message: 'Timeout' }, 408)).toBe(true);
    expect(isTransientSupabaseError({ message: 'deadlock', code: '40P01' })).toBe(true);
    expect(isTransientSupabaseError({ message: 'connection dropped', code: '08006' })).toBe(true);
    expect(isTransientSupabaseError({ message: 'TypeError: fetch failed' })).toBe(true);
  });

  it('treats 4xx client errors and constraint/schema errors as permanent', () => {
    expect(isTransientSupabaseError({ message: 'Bad request' }, 400)).toBe(false);
    expect(isTransientSupabaseError({ message: 'Forbidden' }, 403)).toBe(false);
    expect(isTransientSupabaseError({ message: 'duplicate key', code: '23505' })).toBe(false);
    expect(isTransientSupabaseError({ message: 'fk violation', code: '23503' })).toBe(false);
    expect(isTransientSupabaseError({ message: 'missing fn', code: 'PGRST202' })).toBe(false);
  });
});

describe('createGamePersistence', () => {
  it('stays disabled for placeholder .env.example credentials', () => {
    const persistence = createGamePersistence({
      supabaseUrl: 'https://your-project-id.supabase.co',
      supabaseServiceRoleKey: 'your-supabase-service-role-key',
    });
    expect(persistence.isEnabled()).toBe(false);
  });

  it('calls persist_completed_game RPC once on success', async () => {
    const rpc = vi.fn().mockResolvedValue({ data: 'game-uuid-1', error: null, status: 200 });
    const reportException = vi.fn();
    const persistence = createGamePersistence(
      { supabaseUrl: undefined, supabaseServiceRoleKey: undefined },
      { client: { rpc } as PersistenceRpcClient, reportException },
    );

    await persistence.persistCompletedGame({
      state: makeCompletedGameState(),
      userIdsByPlayerId: new Map([['p-host', USER_A]]),
    });

    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith('persist_completed_game', {
      p_payload: expect.objectContaining({
        room_code: 'ABCD12',
        host_id: USER_A,
      }),
    });
    expect(reportException).not.toHaveBeenCalled();
  });

  it('retries transient 5xx failures up to 2 times with exponential backoff and succeeds', async () => {
    const rpc = vi
      .fn()
      .mockResolvedValueOnce({ error: { message: 'Bad Gateway' }, status: 502 })
      .mockResolvedValueOnce({ error: { message: 'Service Unavailable' }, status: 503 })
      .mockResolvedValueOnce({ data: 'game-uuid-2', error: null, status: 200 });
    const sleep = vi.fn().mockResolvedValue(undefined);
    const reportException = vi.fn();

    const persistence = createGamePersistence(
      { supabaseUrl: undefined, supabaseServiceRoleKey: undefined },
      {
        client: { rpc } as PersistenceRpcClient,
        retryBaseDelayMs: 100,
        sleep,
        reportException,
      },
    );

    await persistence.persistCompletedGame({
      state: makeCompletedGameState(),
      userIdsByPlayerId: new Map([['p-host', USER_A]]),
    });

    expect(rpc).toHaveBeenCalledTimes(3);
    expect(sleep).toHaveBeenNthCalledWith(1, 100);
    expect(sleep).toHaveBeenNthCalledWith(2, 200);
    expect(reportException).not.toHaveBeenCalled();
  });

  it('reports terminal failure after exhausting retries on thrown network errors', async () => {
    const networkErr = new TypeError('fetch failed');
    const rpc = vi.fn().mockRejectedValue(networkErr);
    const sleep = vi.fn().mockResolvedValue(undefined);
    const reportException = vi.fn();
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    try {
      const persistence = createGamePersistence(
        { supabaseUrl: undefined, supabaseServiceRoleKey: undefined },
        {
          client: { rpc } as PersistenceRpcClient,
          retryBaseDelayMs: 50,
          sleep,
          reportException,
        },
      );

      await persistence.persistCompletedGame({
        state: makeCompletedGameState(),
        userIdsByPlayerId: new Map([['p-host', USER_A]]),
      });

      expect(rpc).toHaveBeenCalledTimes(3);
      expect(sleep).toHaveBeenCalledTimes(2);
      expect(reportException).toHaveBeenCalledTimes(1);
      expect(reportException).toHaveBeenCalledWith(networkErr);
    } finally {
      consoleSpy.mockRestore();
    }
  });

  it('does not retry permanent 4xx errors and immediately reports to Sentry', async () => {
    const rpc = vi.fn().mockResolvedValue({
      error: { message: 'invalid input syntax', code: '22P02' },
      status: 400,
    });
    const sleep = vi.fn().mockResolvedValue(undefined);
    const reportException = vi.fn();
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    try {
      const persistence = createGamePersistence(
        { supabaseUrl: undefined, supabaseServiceRoleKey: undefined },
        {
          client: { rpc } as PersistenceRpcClient,
          sleep,
          reportException,
        },
      );

      await persistence.persistCompletedGame({
        state: makeCompletedGameState(),
        userIdsByPlayerId: new Map([['p-host', USER_B]]),
      });

      expect(rpc).toHaveBeenCalledTimes(1);
      expect(sleep).not.toHaveBeenCalled();
      expect(reportException).toHaveBeenCalledTimes(1);
    } finally {
      consoleSpy.mockRestore();
    }
  });
});

describe('createAccessTokenVerifier', () => {
  it('resolves valid user id without logging errors', async () => {
    const logger = { error: vi.fn() };
    const client: AccessTokenVerifierClient = {
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: { user: { id: USER_A } },
          error: null,
        }),
      },
    };
    const verify = createAccessTokenVerifier(
      { supabaseUrl: undefined, supabaseServiceRoleKey: undefined },
      { client, logger },
    );

    expect(await verify('valid.jwt.token')).toBe(USER_A);
    expect(logger.error).not.toHaveBeenCalled();
  });

  it('returns undefined quietly without logging for invalid/expired 401 tokens', async () => {
    const logger = { error: vi.fn() };
    const client: AccessTokenVerifierClient = {
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: { user: null },
          error: { message: 'invalid JWT', status: 401, code: 'bad_jwt' },
        }),
      },
    };
    const verify = createAccessTokenVerifier(
      { supabaseUrl: undefined, supabaseServiceRoleKey: undefined },
      { client, logger },
    );

    expect(await verify('expired.jwt.token')).toBeUndefined();
    expect(logger.error).not.toHaveBeenCalled();
  });

  it('logs unexpected 5xx and thrown errors and returns undefined', async () => {
    const logger = { error: vi.fn() };
    const client: AccessTokenVerifierClient = {
      auth: {
        getUser: vi
          .fn()
          .mockResolvedValueOnce({
            data: { user: null },
            error: { message: 'Auth service down', status: 503 },
          })
          .mockRejectedValueOnce(new Error('ECONNRESET')),
      },
    };
    const verify = createAccessTokenVerifier(
      { supabaseUrl: undefined, supabaseServiceRoleKey: undefined },
      { client, logger },
    );

    expect(await verify('a.b.c')).toBeUndefined();
    expect(await verify('a.b.c')).toBeUndefined();
    expect(logger.error).toHaveBeenCalledTimes(2);
  });

  it('bounds getUser with a timeout and logs timeout errors', async () => {
    const clock = new ManualClock();
    const logger = { error: vi.fn() };
    const client: AccessTokenVerifierClient = {
      auth: {
        getUser: vi.fn(() => new Promise<never>(() => {})),
      },
    };
    const verify = createAccessTokenVerifier(
      { supabaseUrl: undefined, supabaseServiceRoleKey: undefined },
      { client, clock, timeoutMs: 5_000, logger },
    );

    const verifyPromise = verify('slow.jwt.token');
    await clock.advance(5_000);
    const result = await verifyPromise;

    expect(result).toBeUndefined();
    expect(logger.error).toHaveBeenCalledTimes(1);
    expect(logger.error.mock.calls[0]?.[0]).toContain('timed out');
  });
});
