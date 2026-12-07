import { describe, expect, it, vi } from 'vitest';
import { addBot, createGameState, startGame, submitClue, type GameState } from '@trickit/game-engine';
import {
  computeStaggeredBotDelaysMs,
  normalizeClueForDedup,
  pickBotName,
  pickPreferredBotAvatar,
} from '../bots.js';
import {
  DEFAULT_BOT_AI_MAX_CALLS_PER_HOUR,
  DEFAULT_BOT_AI_MAX_CALLS_PER_ROOM,
  DEFAULT_BOT_AI_MAX_CONCURRENT,
  DEFAULT_BOT_AI_MODEL,
  DEFAULT_BOT_CLUE_DELAY_MAX_MS,
  DEFAULT_BOT_CLUE_DELAY_MIN_MS,
  DEFAULT_BOT_DEADLINE_BUFFER_MS,
  DEFAULT_BOT_DECOY_DELAY_MAX_MS,
  DEFAULT_BOT_DECOY_DELAY_MIN_MS,
  DEFAULT_BOT_VOTE_DELAY_MAX_MS,
  DEFAULT_BOT_VOTE_DELAY_MIN_MS,
  DEFAULT_GEMINI_MODEL,
  loadConfig,
} from '../config.js';
import { BotBrain } from './brain.js';
import { BotRunner, collectUsedClues } from './runner.js';

function makeThreePlayerGame(deckCardIds: string[], now: number): GameState {
  let state = createGameState({
    roomId: 'room-1',
    roomCode: 'ABCDEF',
    host: { id: 'human-1', name: 'Alice', avatar: 'fox' },
    settings: { maxPlayers: 3, turnTimeoutSeconds: 30 },
    deckCardIds,
  });
  state = addBot(state, 'human-1', { id: 'bot-1', name: 'Bramble', avatar: 'owl' });
  state = addBot(state, 'human-1', { id: 'bot-2', name: 'Wisp', avatar: 'cat' });
  state = startGame(state, 'human-1', { now, rng: () => 0.25 });
  return state;
}

describe('BotRunner & usedClues derivation', () => {
  const deck = Array.from({ length: 40 }, (_, i) => `card_${String(i + 1).padStart(3, '0')}`);

  it('derives usedClues from roundHistory plus active clue', () => {
    const state = makeThreePlayerGame(deck, 10_000);
    expect(collectUsedClues(state)).toEqual([]);

    const storyteller = state.players.find((p) => p.id === state.storytellerId)!;
    const afterClue = submitClue(state, storyteller.id, storyteller.hand[0]!, 'Active round clue', {
      now: 10_500,
    });
    expect(collectUsedClues(afterClue)).toEqual(['Active round clue']);

    const withHistory: GameState = {
      ...afterClue,
      roundHistory: [
        {
          roundNumber: 1,
          storytellerId: storyteller.id,
          storytellerSubmissionId: 'sub_1',
          storytellerCardId: storyteller.hand[0]!,
          clue: 'Prior round clue',
          outcome: 'SOME_GUESSED',
          revealedSubmissions: [],
          scoreBreakdowns: [],
        },
      ],
    };
    expect(collectUsedClues(withHistory)).toEqual(['Prior round clue', 'Active round clue']);
  });

  it('schedules bots, respects thinking delay, pauses when no human is connected, and guards against stale phases', async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(100_000);
      let state = makeThreePlayerGame(deck, 100_000);
      const storyteller = state.players.find((p) => p.id === state.storytellerId)!;
      state = submitClue(state, storyteller.id, storyteller.hand[0]!, 'Lantern light', {
        now: 100_000,
      });

      let humanConnected = true;
      const appliedPhases: string[] = [];
      const brain = new BotBrain({ descriptions: null, enabled: false, rng: () => 0.5 });

      const runner = new BotRunner({
        brain,
        config: {
          delays: {
            clue: { min: 100, max: 100 },
            decoy: { min: 200, max: 200 },
            vote: { min: 100, max: 100 },
          },
          deadlineBufferMs: 5_000,
        },
        rooms: {
          getState: (id) => (id === 'room-1' ? state : undefined),
          hasConnectedHuman: () => humanConnected,
          applyState: (_id, nextState, expectedPhase) => {
            appliedPhases.push(expectedPhase);
            state = nextState;
          },
        },
        rng: () => 0.5,
      });

      // Pause when no human connected
      humanConnected = false;
      runner.syncRoom('room-1');
      await vi.advanceTimersByTimeAsync(500);
      expect(appliedPhases).toHaveLength(0);

      // Resume when human reconnects -> bots submit after 200ms delay
      humanConnected = true;
      runner.syncRoom('room-1');
      await vi.advanceTimersByTimeAsync(150);
      expect(appliedPhases).toHaveLength(0);

      await vi.advanceTimersByTimeAsync(100);
      expect(appliedPhases).toEqual(['CARD_SUBMISSION', 'CARD_SUBMISSION']);
      expect(state.phase).toBe('CARD_REVEAL');

      runner.clearRoom('room-1');
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('bots.ts helpers & config.ts bot block', () => {
  it('picks unused bot names and avatars deterministically when seeded and normalizes dedup clues', () => {
    const name1 = pickBotName(['Alice', 'Bramble'], () => 0);
    expect(name1).toBe('Wisp');

    const avatar1 = pickPreferredBotAvatar([{ avatar: 'fox' }], () => 0);
    expect(avatar1).not.toBe('fox');

    expect(normalizeClueForDedup('  "Quiet   Tide!" ')).toBe('quiet tide');
    expect(normalizeClueForDedup('Quiet tide.')).toBe('quiet tide');
  });

  it('computes staggered delays within range and compresses cleanly to tight deadlines', () => {
    const delays = computeStaggeredBotDelaysMs(4, 6_000, 15_000, 85_000, () => 0.5);
    expect(delays).toHaveLength(4);
    for (const d of delays) {
      expect(d).toBeGreaterThanOrEqual(6_000);
      expect(d).toBeLessThanOrEqual(15_000);
    }

    expect(computeStaggeredBotDelaysMs(1, 10_000, 25_000, 10_000, () => 0.5)).toEqual([10_000]);

    const compressed = computeStaggeredBotDelaysMs(3, 6_000, 15_000, 3_000, () => 0.5);
    expect(compressed).toHaveLength(3);
    for (const d of compressed) {
      expect(d).toBeGreaterThanOrEqual(1_800);
      expect(d).toBeLessThanOrEqual(3_000);
    }
  });

  it('exposes unified config.bots with Gemini-preferred provider precedence and global delay overrides', () => {
    const cfg = loadConfig({
      bots: {
        ai: {
          anthropicApiKey: 'a-key',
          geminiApiKey: 'g-key',
          enabled: true,
        },
      },
    });
    expect(cfg.bots.ai.provider).toBe('gemini');
    expect(cfg.bots.ai.model).toBe(DEFAULT_GEMINI_MODEL);
    expect(cfg.bots.ai.maxCallsPerRoom).toBe(DEFAULT_BOT_AI_MAX_CALLS_PER_ROOM);
    expect(cfg.bots.ai.maxCallsPerHour).toBe(DEFAULT_BOT_AI_MAX_CALLS_PER_HOUR);
    expect(cfg.bots.ai.maxConcurrent).toBe(DEFAULT_BOT_AI_MAX_CONCURRENT);
    expect(cfg.bots.deadlineBufferMs).toBe(DEFAULT_BOT_DEADLINE_BUFFER_MS);
    expect(cfg.bots.delays).toEqual({
      clue: { min: DEFAULT_BOT_CLUE_DELAY_MIN_MS, max: DEFAULT_BOT_CLUE_DELAY_MAX_MS },
      decoy: { min: DEFAULT_BOT_DECOY_DELAY_MIN_MS, max: DEFAULT_BOT_DECOY_DELAY_MAX_MS },
      vote: { min: DEFAULT_BOT_VOTE_DELAY_MIN_MS, max: DEFAULT_BOT_VOTE_DELAY_MAX_MS },
    });

    const anthropicOnly = loadConfig({
      bots: {
        ai: {
          anthropicApiKey: 'a-key',
          geminiApiKey: undefined,
          enabled: true,
        },
      },
    });
    expect(anthropicOnly.bots.ai.provider).toBe('anthropic');
    expect(anthropicOnly.bots.ai.model).toBe(DEFAULT_BOT_AI_MODEL);

    const fastDelays = loadConfig({ bots: { delays: { min: 25, max: 50 } } });
    expect(fastDelays.bots.delays).toEqual({
      clue: { min: 25, max: 50 },
      decoy: { min: 25, max: 50 },
      vote: { min: 25, max: 50 },
    });
  });
});
