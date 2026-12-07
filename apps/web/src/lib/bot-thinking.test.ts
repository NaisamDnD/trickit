import { describe, expect, it } from 'vitest';
import type { GamePhase } from '@trickit/shared';
import { isBotThinking } from './bot-thinking';
import { makePlayer } from './test-fixtures';

describe('isBotThinking', () => {
  it('returns false for missing inputs, humans, and spectator bots', () => {
    const bot = makePlayer({ id: 'bot-1', isBot: true });
    const human = makePlayer({ id: 'p1', isBot: false });
    const implicitHuman = makePlayer({ id: 'p2' });
    const specBot = makePlayer({ id: 'bot-spec', isBot: true, isSpectator: true });

    expect(isBotThinking(null, 'CLUE_SUBMISSION', 'bot-1')).toBe(false);
    expect(isBotThinking(undefined, 'CARD_SUBMISSION', 'p1')).toBe(false);
    expect(isBotThinking(bot, null, 'bot-1')).toBe(false);
    expect(isBotThinking(bot, undefined, 'bot-1')).toBe(false);

    for (const phase of ['CLUE_SUBMISSION', 'CARD_SUBMISSION', 'VOTING'] as const) {
      expect(isBotThinking(human, phase, human.id)).toBe(false);
      expect(isBotThinking(human, phase, 'other')).toBe(false);
      expect(isBotThinking(implicitHuman, phase, implicitHuman.id)).toBe(false);
      expect(isBotThinking(implicitHuman, phase, 'other')).toBe(false);
      expect(isBotThinking(specBot, phase, specBot.id)).toBe(false);
      expect(isBotThinking(specBot, phase, 'other')).toBe(false);
    }
  });

  it('marks only the storyteller bot as thinking during CLUE_SUBMISSION', () => {
    const bot = makePlayer({ id: 'bot-1', isBot: true });
    expect(isBotThinking(bot, 'CLUE_SUBMISSION', 'bot-1')).toBe(true);
    expect(isBotThinking(bot, 'CLUE_SUBMISSION', 'p1')).toBe(false);
    expect(isBotThinking(bot, 'CLUE_SUBMISSION', null)).toBe(false);
  });

  it('marks non-storyteller bots as thinking during CARD_SUBMISSION until they submit', () => {
    const bot = makePlayer({ id: 'bot-2', isBot: true, hasSubmitted: false });
    expect(isBotThinking(bot, 'CARD_SUBMISSION', 'p1')).toBe(true);
    expect(isBotThinking({ ...bot, hasSubmitted: true }, 'CARD_SUBMISSION', 'p1')).toBe(false);
    expect(isBotThinking(bot, 'CARD_SUBMISSION', 'bot-2')).toBe(false);
  });

  it('marks non-storyteller bots as thinking during VOTING until they vote', () => {
    const bot = makePlayer({ id: 'bot-2', isBot: true, hasVoted: false });
    expect(isBotThinking(bot, 'VOTING', 'p1')).toBe(true);
    expect(isBotThinking({ ...bot, hasVoted: true }, 'VOTING', 'p1')).toBe(false);
    expect(isBotThinking(bot, 'VOTING', 'bot-2')).toBe(false);
  });

  it('returns false outside clue, submission, and voting phases', () => {
    const bot = makePlayer({ id: 'bot-1', isBot: true, hasSubmitted: false, hasVoted: false });
    const idlePhases: GamePhase[] = [
      'WAITING_FOR_PLAYERS',
      'LOBBY',
      'CARD_REVEAL',
      'ROUND_RESULTS',
      'GAME_RESULTS',
    ];
    for (const phase of idlePhases) {
      expect(isBotThinking(bot, phase, 'bot-1')).toBe(false);
      expect(isBotThinking(bot, phase, 'p1')).toBe(false);
    }
  });
});
