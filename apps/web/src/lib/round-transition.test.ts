import { describe, expect, it } from 'vitest';
import {
  createInitialRoundTransitionBaseline,
  stepRoundTransition,
} from './round-transition';
import { makeGameState, makePlayer } from './test-fixtures';

function makeTransitionState(overrides: Parameters<typeof makeGameState>[0] = {}) {
  return makeGameState({
    roomCode: 'ABCD12',
    phase: 'ROUND_RESULTS',
    players: [
      makePlayer({ id: 'p1', name: 'Alice', isHost: true, isSpectator: false, seatIndex: 0 }),
      makePlayer({ id: 'p2', name: 'Bob', avatar: 'owl', isSpectator: false, seatIndex: 1 }),
    ],
    myHand: [],
    deckRemaining: 50,
    ...overrides,
  });
}

describe('stepRoundTransition', () => {
  it('records baseline without animating on first room snapshot', () => {
    const initial = createInitialRoundTransitionBaseline();
    const base = makeTransitionState();
    const state = makeTransitionState({
      players: [
        { ...base.players[0]!, score: 6 },
        { ...base.players[1]!, score: 3 },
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
      makeTransitionState({ phase: 'VOTING' }),
    );
    const base = makeTransitionState();
    const scored = stepRoundTransition(
      first.nextBaseline,
      makeTransitionState({
        phase: 'ROUND_RESULTS',
        players: [
          { ...base.players[0]!, score: 3 },
          { ...base.players[1]!, score: 4 },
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
      makeTransitionState({ phase: 'ROUND_RESULTS' }),
    );
    const lobby = stepRoundTransition(first.nextBaseline, makeTransitionState({ phase: 'LOBBY' }));
    expect(lobby.transition).toBeNull();
  });

  it('keeps transition unchanged on unrelated snapshots within the same round', () => {
    const first = stepRoundTransition(
      createInitialRoundTransitionBaseline(),
      makeTransitionState({ phase: 'VOTING' }),
    );
    const tick = stepRoundTransition(first.nextBaseline, makeTransitionState({ phase: 'VOTING' }));
    expect(tick.transition).toBe('unchanged');
  });
});
