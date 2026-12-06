import { describe, expect, it } from 'vitest';
import type { PlayerPublicState, RoundSummary } from '@trickit/shared';
import { buildRoundRecapEntry, formatRoundOutcomeLabel } from './round-history';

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

describe('formatRoundOutcomeLabel', () => {
  it('formats all scoring outcomes consistently', () => {
    expect(formatRoundOutcomeLabel('ALL_GUESSED')).toBe('All guessed');
    expect(formatRoundOutcomeLabel('NONE_GUESSED')).toBe('None guessed');
    expect(formatRoundOutcomeLabel('SOME_GUESSED')).toBe('Split');
  });
});

describe('buildRoundRecapEntry', () => {
  const players: PlayerPublicState[] = [
    makePlayer({ id: 'p1', name: 'Alice', seatIndex: 0 }),
    makePlayer({ id: 'p2', name: 'Bob', seatIndex: 1 }),
    makePlayer({ id: 'p3', name: 'Pip', isBot: true, seatIndex: 2 }),
  ];

  it('extracts storyteller, finders, outcome label, and positive scorers', () => {
    const round: RoundSummary = {
      roundNumber: 2,
      storytellerId: 'p1',
      clue: 'Lanterns over quiet water',
      storytellerSubmissionId: 'sub_st',
      storytellerCardId: 'card_042',
      outcome: 'SOME_GUESSED',
      revealedSubmissions: [
        {
          submissionId: 'sub_st',
          cardId: 'card_042',
          ownerId: 'p1',
          isStoryteller: true,
          voterIds: ['p2'],
        },
        {
          submissionId: 'sub_2',
          cardId: 'card_099',
          ownerId: 'p2',
          isStoryteller: false,
          voterIds: ['p3'],
        },
      ],
      scoreBreakdowns: [
        {
          playerId: 'p1',
          basePoints: 3,
          bonusPoints: 0,
          totalDelta: 3,
          newScore: 6,
          reason: 'Storyteller sweet spot',
        },
        {
          playerId: 'p2',
          basePoints: 3,
          bonusPoints: 1,
          totalDelta: 4,
          newScore: 7,
          reason: 'Found storyteller card, +1 decoy bonus',
        },
        {
          playerId: 'p3',
          basePoints: 0,
          bonusPoints: 0,
          totalDelta: 0,
          newScore: 2,
          reason: 'Missed storyteller card',
        },
      ],
    };

    const entry = buildRoundRecapEntry(round, players);

    expect(entry.roundNumber).toBe(2);
    expect(entry.storytellerName).toBe('Alice');
    expect(entry.storyteller?.id).toBe('p1');
    expect(entry.storytellerCardId).toBe('card_042');
    expect(entry.clue).toBe('Lanterns over quiet water');
    expect(entry.outcomeLabel).toBe('Split');
    expect(entry.finders.map((f) => f.name)).toEqual(['Bob']);
    expect(entry.scorers.map((s) => `${s.name} +${s.totalDelta}`)).toEqual(['Alice +3', 'Bob +4']);
  });

  it('handles NONE_GUESSED and missing players gracefully', () => {
    const round: RoundSummary = {
      roundNumber: 1,
      storytellerId: 'departed',
      clue: 'Unseen echo',
      storytellerSubmissionId: 'sub_st',
      storytellerCardId: 'card_007',
      outcome: 'NONE_GUESSED',
      revealedSubmissions: [
        {
          submissionId: 'sub_st',
          cardId: 'card_007',
          ownerId: 'departed',
          isStoryteller: true,
          voterIds: [],
        },
      ],
      scoreBreakdowns: [
        {
          playerId: 'departed',
          basePoints: 0,
          bonusPoints: 0,
          totalDelta: 0,
          newScore: 0,
          reason: 'Nobody guessed',
        },
        {
          playerId: 'p2',
          basePoints: 2,
          bonusPoints: 0,
          totalDelta: 2,
          newScore: 2,
          reason: 'Nobody guessed (+2)',
        },
      ],
    };

    const entry = buildRoundRecapEntry(round, players);

    expect(entry.storytellerName).toBe('Storyteller');
    expect(entry.outcomeLabel).toBe('None guessed');
    expect(entry.finders).toEqual([]);
    expect(entry.scorers).toHaveLength(1);
    expect(entry.scorers[0]?.name).toBe('Bob');
    expect(entry.scorers[0]?.totalDelta).toBe(2);
  });
});
