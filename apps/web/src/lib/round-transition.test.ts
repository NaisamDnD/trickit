import { describe, expect, it } from 'vitest';
import { DEFAULT_ROOM_SETTINGS, type SanitizedGameState } from '@trickit/shared';
import {
  createInitialRoundTransitionBaseline,
  stepRoundTransition,
} from './round-transition';

function makeState(overrides: Partial<SanitizedGameState> = {}): SanitizedGameState {
  return {
    roomId: 'room-1',
    roomCode: 'ABCD12',
    phase: 'ROUND_RESULTS',
    roundNumber: 1,
    settings: DEFAULT_ROOM_SETTINGS,
    players: [
      { id: 'p1', name: 'Alice', avatar: 'fox', score: 0, isHost: true, isReady: true, isConnected: true, isSpectator: false, hasSubmitted: false, hasVoted: false, seatIndex: 0, handCount: 6 },
      { id: 'p2', name: 'Bob', avatar: 'owl', score: 0, isHost: false, isReady: true, isConnected: true, isSpectator: false, hasSubmitted: false, hasVoted: false, seatIndex: 1, handCount: 6 },
    ],
    myPlayerId: 'p1',
    isHost: true,
    isStoryteller: true,
    storytellerCardId: null,
    myHand: [],
    mySubmittedCardIds: [],
    myVotedSubmissionId: null,
    storytellerId: 'p1',
    clue: null,
    revealedSubmissions: [],
    requiredSubmissions: 1,
    deckRemaining: 50,
    phaseDeadlineAt: null,
    lastRoundSummary: null,
    roundHistory: [],
    winnerIds: [],
    gameEndReason: null,
    teams: [],
    ...overrides,
  };
}

describe('stepRoundTransition', () => {
  it('records baseline without animating on first room snapshot', () => {
    const initial = createInitialRoundTransitionBaseline();
    const state = makeState({
      players: [
        { ...makeState().players[0]!, score: 6 },
        { ...makeState().players[1]!, score: 3 },
      ],
    });
    const res = stepRoundTransition(initial, state);
    expect(res.transition).toBeNull();
    expect(res.nextBaseline.roomCode).toBe('ABCD12');
    expect(res.nextBaseline.scoresByPlayer).toEqual({ p1: 6, p2: 3 });
  });

  it('produces a transition with previous scores when a round completes', () => {
    const first = stepRoundTransition(
      createInitialRoundTransitionBaseline(),
      makeState({ phase: 'VOTING' }),
    );
    const scored = stepRoundTransition(
      first.nextBaseline,
      makeState({
        phase: 'ROUND_RESULTS',
        players: [
          { ...makeState().players[0]!, score: 3 },
          { ...makeState().players[1]!, score: 4 },
        ],
        lastRoundSummary: {
          roundNumber: 1,
          storytellerId: 'p1',
          storytellerSubmissionId: 'sub-1',
          storytellerCardId: 'card_001',
          clue: 'Starlight',
          outcome: 'SOME_GUESSED',
          revealedSubmissions: [],
          scoreBreakdowns: [
            { playerId: 'p1', basePoints: 3, bonusPoints: 0, totalDelta: 3, newScore: 3, reason: 'Sweet spot' },
            { playerId: 'p2', basePoints: 3, bonusPoints: 1, totalDelta: 4, newScore: 4, reason: 'Found card + decoy' },
          ],
        },
      }),
    );

    expect(scored.transition).not.toBeNull();
    expect(scored.transition).not.toBe('unchanged');
    if (scored.transition && scored.transition !== 'unchanged') {
      expect(scored.transition.fromScores).toEqual({ p1: 0, p2: 0 });
      expect(scored.transition.key).toContain('ABCD12-r1-');
    }
  });

  it('clears transition when returning to lobby', () => {
    const first = stepRoundTransition(
      createInitialRoundTransitionBaseline(),
      makeState({ phase: 'ROUND_RESULTS' }),
    );
    const lobby = stepRoundTransition(first.nextBaseline, makeState({ phase: 'LOBBY' }));
    expect(lobby.transition).toBeNull();
  });

  it('keeps transition unchanged on unrelated snapshots within the same round', () => {
    const first = stepRoundTransition(
      createInitialRoundTransitionBaseline(),
      makeState({ phase: 'VOTING' }),
    );
    const tick = stepRoundTransition(first.nextBaseline, makeState({ phase: 'VOTING' }));
    expect(tick.transition).toBe('unchanged');
  });
});
