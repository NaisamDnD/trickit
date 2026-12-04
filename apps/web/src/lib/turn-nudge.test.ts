import { describe, expect, it } from 'vitest';
import {
  DEFAULT_ROOM_SETTINGS,
  type PlayerPublicState,
  type SanitizedGameState,
} from '@lick-it/shared';
import { getTurnNudgeBody, isMyTurnToAct } from './turn-nudge';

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

function makeState(overrides: Partial<SanitizedGameState> = {}): SanitizedGameState {
  const players = overrides.players ?? [
    makePlayer({ id: 'p1', isHost: true, seatIndex: 0 }),
    makePlayer({ id: 'p2', seatIndex: 1 }),
    makePlayer({ id: 'p3', seatIndex: 2 }),
  ];

  const myPlayerId = overrides.myPlayerId ?? 'p1';
  const myPlayer = players.find((p) => p.id === myPlayerId);
  const storytellerId = overrides.storytellerId ?? 'p1';

  return {
    roomId: 'room-1',
    roomCode: 'ABCD',
    phase: 'LOBBY',
    settings: { ...DEFAULT_ROOM_SETTINGS },
    roundNumber: 1,
    storytellerId,
    storytellerCardId: null,
    clue: null,
    players,
    myPlayerId,
    myHand: ['c1', 'c2', 'c3', 'c4', 'c5', 'c6'],
    mySubmittedCardIds: [],
    myVotedSubmissionId: null,
    isHost: overrides.isHost ?? Boolean(myPlayer?.isHost),
    isStoryteller: overrides.isStoryteller ?? storytellerId === myPlayerId,
    requiredSubmissions: 1,
    revealedSubmissions: [],
    lastRoundSummary: null,
    roundHistory: [],
    winnerIds: [],
    gameEndReason: null,
    deckRemaining: 100,
    phaseDeadlineAt: null,
    ...overrides,
  };
}

describe('isMyTurnToAct', () => {
  it('returns false when gameState is null or undefined', () => {
    expect(isMyTurnToAct(null)).toBe(false);
    expect(isMyTurnToAct(undefined)).toBe(false);
  });

  describe('LOBBY & WAITING_FOR_PLAYERS', () => {
    it('returns true for host in LOBBY with at least 3 active players', () => {
      const state = makeState({ phase: 'LOBBY', myPlayerId: 'p1', isHost: true });
      expect(isMyTurnToAct(state)).toBe(true);
    });

    it('returns false for host in LOBBY when fewer than 3 active players (ignoring spectators)', () => {
      const state = makeState({
        phase: 'LOBBY',
        myPlayerId: 'p1',
        isHost: true,
        players: [
          makePlayer({ id: 'p1', isHost: true, seatIndex: 0 }),
          makePlayer({ id: 'p2', seatIndex: 1 }),
          makePlayer({ id: 'p3', isSpectator: true, seatIndex: 2 }),
        ],
      });
      expect(isMyTurnToAct(state)).toBe(false);
    });

    it('returns false for non-host in LOBBY even with >= 3 players', () => {
      const state = makeState({ phase: 'LOBBY', myPlayerId: 'p2', isHost: false });
      expect(isMyTurnToAct(state)).toBe(false);
    });

    it('returns false during WAITING_FOR_PLAYERS', () => {
      const state = makeState({ phase: 'WAITING_FOR_PLAYERS', myPlayerId: 'p1', isHost: true });
      expect(isMyTurnToAct(state)).toBe(false);
    });
  });

  describe('CLUE_SUBMISSION', () => {
    it('returns true for the storyteller', () => {
      const state = makeState({
        phase: 'CLUE_SUBMISSION',
        myPlayerId: 'p1',
        storytellerId: 'p1',
        isStoryteller: true,
      });
      expect(isMyTurnToAct(state)).toBe(true);
    });

    it('returns false for non-storytellers', () => {
      const state = makeState({
        phase: 'CLUE_SUBMISSION',
        myPlayerId: 'p2',
        storytellerId: 'p1',
        isStoryteller: false,
      });
      expect(isMyTurnToAct(state)).toBe(false);
    });
  });

  describe('CARD_SUBMISSION', () => {
    it('returns true for an active non-storyteller who has not submitted yet', () => {
      const state = makeState({
        phase: 'CARD_SUBMISSION',
        myPlayerId: 'p2',
        storytellerId: 'p1',
        isStoryteller: false,
      });
      expect(isMyTurnToAct(state)).toBe(true);
    });

    it('returns false for the storyteller', () => {
      const state = makeState({
        phase: 'CARD_SUBMISSION',
        myPlayerId: 'p1',
        storytellerId: 'p1',
        isStoryteller: true,
      });
      expect(isMyTurnToAct(state)).toBe(false);
    });

    it('returns false when player.hasSubmitted is true', () => {
      const state = makeState({
        phase: 'CARD_SUBMISSION',
        myPlayerId: 'p2',
        storytellerId: 'p1',
        isStoryteller: false,
        players: [
          makePlayer({ id: 'p1', isHost: true, hasSubmitted: true, seatIndex: 0 }),
          makePlayer({ id: 'p2', hasSubmitted: true, seatIndex: 1 }),
          makePlayer({ id: 'p3', hasSubmitted: false, seatIndex: 2 }),
        ],
      });
      expect(isMyTurnToAct(state)).toBe(false);
    });

    it('returns false when mySubmittedCardIds is non-empty', () => {
      const state = makeState({
        phase: 'CARD_SUBMISSION',
        myPlayerId: 'p2',
        storytellerId: 'p1',
        isStoryteller: false,
        mySubmittedCardIds: ['c1'],
      });
      expect(isMyTurnToAct(state)).toBe(false);
    });

    it('returns false for spectators', () => {
      const state = makeState({
        phase: 'CARD_SUBMISSION',
        myPlayerId: 'spec',
        storytellerId: 'p1',
        isStoryteller: false,
        players: [
          makePlayer({ id: 'p1', isHost: true, seatIndex: 0 }),
          makePlayer({ id: 'p2', seatIndex: 1 }),
          makePlayer({ id: 'p3', seatIndex: 2 }),
          makePlayer({ id: 'spec', isSpectator: true, seatIndex: 3 }),
        ],
      });
      expect(isMyTurnToAct(state)).toBe(false);
    });
  });

  describe('VOTING', () => {
    it('returns true for an active non-storyteller who has not voted yet', () => {
      const state = makeState({
        phase: 'VOTING',
        myPlayerId: 'p2',
        storytellerId: 'p1',
        isStoryteller: false,
      });
      expect(isMyTurnToAct(state)).toBe(true);
    });

    it('returns false for the storyteller', () => {
      const state = makeState({
        phase: 'VOTING',
        myPlayerId: 'p1',
        storytellerId: 'p1',
        isStoryteller: true,
      });
      expect(isMyTurnToAct(state)).toBe(false);
    });

    it('returns false when player.hasVoted is true', () => {
      const state = makeState({
        phase: 'VOTING',
        myPlayerId: 'p2',
        storytellerId: 'p1',
        isStoryteller: false,
        players: [
          makePlayer({ id: 'p1', isHost: true, seatIndex: 0 }),
          makePlayer({ id: 'p2', hasVoted: true, seatIndex: 1 }),
          makePlayer({ id: 'p3', hasVoted: false, seatIndex: 2 }),
        ],
      });
      expect(isMyTurnToAct(state)).toBe(false);
    });

    it('returns false when myVotedSubmissionId is set', () => {
      const state = makeState({
        phase: 'VOTING',
        myPlayerId: 'p2',
        storytellerId: 'p1',
        isStoryteller: false,
        myVotedSubmissionId: 'sub_1',
      });
      expect(isMyTurnToAct(state)).toBe(false);
    });

    it('returns false for spectators', () => {
      const state = makeState({
        phase: 'VOTING',
        myPlayerId: 'spec',
        storytellerId: 'p1',
        isStoryteller: false,
        players: [
          makePlayer({ id: 'p1', isHost: true, seatIndex: 0 }),
          makePlayer({ id: 'p2', seatIndex: 1 }),
          makePlayer({ id: 'p3', seatIndex: 2 }),
          makePlayer({ id: 'spec', isSpectator: true, seatIndex: 3 }),
        ],
      });
      expect(isMyTurnToAct(state)).toBe(false);
    });
  });

  describe('ROUND_RESULTS & non-actionable phases', () => {
    it('returns true for host during ROUND_RESULTS', () => {
      const state = makeState({ phase: 'ROUND_RESULTS', myPlayerId: 'p1', isHost: true });
      expect(isMyTurnToAct(state)).toBe(true);
    });

    it('returns false for non-host during ROUND_RESULTS', () => {
      const state = makeState({ phase: 'ROUND_RESULTS', myPlayerId: 'p2', isHost: false });
      expect(isMyTurnToAct(state)).toBe(false);
    });

    it.each([
      'ROUND_START',
      'STORYTELLER_SELECTION',
      'CARD_REVEAL',
      'SCORE_CALCULATION',
      'GAME_RESULTS',
    ] as const)('returns false during %s', (phase) => {
      const state = makeState({ phase, myPlayerId: 'p1', isHost: true, isStoryteller: true });
      expect(isMyTurnToAct(state)).toBe(false);
    });
  });
});

describe('getTurnNudgeBody', () => {
  it('mentions 2 decoy cards when requiredSubmissions is 2', () => {
    const state = makeState({
      phase: 'CARD_SUBMISSION',
      myPlayerId: 'p2',
      isStoryteller: false,
      requiredSubmissions: 2,
    });
    expect(getTurnNudgeBody(state)).toContain('2 decoy cards');
  });

  it('returns phase-appropriate copy for each actionable phase', () => {
    expect(getTurnNudgeBody(makeState({ phase: 'LOBBY' }))).toContain('start the game');
    expect(getTurnNudgeBody(makeState({ phase: 'CLUE_SUBMISSION' }))).toContain('Storyteller');
    expect(getTurnNudgeBody(makeState({ phase: 'VOTING' }))).toContain('vote');
    expect(getTurnNudgeBody(makeState({ phase: 'ROUND_RESULTS' }))).toContain('turn the page');
  });
});
