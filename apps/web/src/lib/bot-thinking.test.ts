import { describe, expect, it } from 'vitest';
import type { GamePhase, PlayerPublicState } from '@lick-it/shared';
import { isBotThinking } from './bot-thinking';

function makePlayer(overrides: Partial<PlayerPublicState> & { id: string }): PlayerPublicState {
  return {
    name: overrides.id,
    avatar: 'fox',
    isHost: false,
    isReady: true,
    isConnected: true,
    score: 0,
    handCount: 6,
    hasSubmitted: false,
    hasVoted: false,
    seatIndex: 0,
    ...overrides,
  };
}

describe('isBotThinking', () => {
  it('returns false when player or phase is null/undefined', () => {
    const bot = makePlayer({ id: 'bot-1', isBot: true });
    expect(isBotThinking(null, 'CLUE_SUBMISSION', 'bot-1')).toBe(false);
    expect(isBotThinking(undefined, 'CARD_SUBMISSION', 'p1')).toBe(false);
    expect(isBotThinking(bot, null, 'bot-1')).toBe(false);
    expect(isBotThinking(bot, undefined, 'bot-1')).toBe(false);
  });

  it('returns false for human players across all actionable phases', () => {
    const human = makePlayer({ id: 'p1', isBot: false });
    const implicitHuman = makePlayer({ id: 'p2' });

    expect(isBotThinking(human, 'CLUE_SUBMISSION', 'p1')).toBe(false);
    expect(isBotThinking(human, 'CARD_SUBMISSION', 'p2')).toBe(false);
    expect(isBotThinking(human, 'VOTING', 'p2')).toBe(false);
    expect(isBotThinking(implicitHuman, 'CLUE_SUBMISSION', 'p2')).toBe(false);
    expect(isBotThinking(implicitHuman, 'CARD_SUBMISSION', 'p1')).toBe(false);
    expect(isBotThinking(implicitHuman, 'VOTING', 'p1')).toBe(false);
  });

  it('returns false for spectator bots', () => {
    const specBot = makePlayer({ id: 'bot-spec', isBot: true, isSpectator: true });
    expect(isBotThinking(specBot, 'CLUE_SUBMISSION', 'bot-spec')).toBe(false);
    expect(isBotThinking(specBot, 'CARD_SUBMISSION', 'p1')).toBe(false);
    expect(isBotThinking(specBot, 'VOTING', 'p1')).toBe(false);
  });

  describe('CLUE_SUBMISSION', () => {
    it('returns true for the storyteller bot', () => {
      const stBot = makePlayer({ id: 'bot-1', isBot: true });
      expect(isBotThinking(stBot, 'CLUE_SUBMISSION', 'bot-1')).toBe(true);
    });

    it('returns false for a non-storyteller bot', () => {
      const otherBot = makePlayer({ id: 'bot-2', isBot: true });
      expect(isBotThinking(otherBot, 'CLUE_SUBMISSION', 'p1')).toBe(false);
    });

    it('returns false when storytellerId is null', () => {
      const bot = makePlayer({ id: 'bot-1', isBot: true });
      expect(isBotThinking(bot, 'CLUE_SUBMISSION', null)).toBe(false);
    });
  });

  describe('CARD_SUBMISSION', () => {
    it('returns true for a non-storyteller bot that has not submitted yet', () => {
      const bot = makePlayer({ id: 'bot-2', isBot: true, hasSubmitted: false });
      expect(isBotThinking(bot, 'CARD_SUBMISSION', 'p1')).toBe(true);
    });

    it('returns false once the bot has submitted', () => {
      const bot = makePlayer({ id: 'bot-2', isBot: true, hasSubmitted: true });
      expect(isBotThinking(bot, 'CARD_SUBMISSION', 'p1')).toBe(false);
    });

    it('returns false for the storyteller bot during CARD_SUBMISSION', () => {
      const stBot = makePlayer({ id: 'bot-1', isBot: true, hasSubmitted: false });
      expect(isBotThinking(stBot, 'CARD_SUBMISSION', 'bot-1')).toBe(false);
    });
  });

  describe('VOTING', () => {
    it('returns true for a non-storyteller bot that has not voted yet', () => {
      const bot = makePlayer({ id: 'bot-2', isBot: true, hasVoted: false });
      expect(isBotThinking(bot, 'VOTING', 'p1')).toBe(true);
    });

    it('returns false once the bot has voted', () => {
      const bot = makePlayer({ id: 'bot-2', isBot: true, hasVoted: true });
      expect(isBotThinking(bot, 'VOTING', 'p1')).toBe(false);
    });

    it('returns false for the storyteller bot during VOTING', () => {
      const stBot = makePlayer({ id: 'bot-1', isBot: true, hasVoted: false });
      expect(isBotThinking(stBot, 'VOTING', 'bot-1')).toBe(false);
    });
  });

  describe('non-thinking phases', () => {
    it.each<GamePhase>([
      'WAITING_FOR_PLAYERS',
      'LOBBY',
      'ROUND_START',
      'STORYTELLER_SELECTION',
      'CARD_REVEAL',
      'SCORE_CALCULATION',
      'ROUND_RESULTS',
      'GAME_RESULTS',
    ])('returns false during %s', (phase) => {
      const bot = makePlayer({
        id: 'bot-1',
        isBot: true,
        hasSubmitted: false,
        hasVoted: false,
      });
      expect(isBotThinking(bot, phase, 'bot-1')).toBe(false);
      expect(isBotThinking(bot, phase, 'p1')).toBe(false);
    });
  });
});
