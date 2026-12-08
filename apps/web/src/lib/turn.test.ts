import { describe, expect, it } from 'vitest';
import type { GamePhase } from '@trickit/shared';
import { getTurnNudgeBody, isMyTurnToAct } from './turn';
import { makeGameState, makePlayer } from './test-fixtures';

describe('isMyTurnToAct', () => {
  it('returns false for missing state and non-actionable phases', () => {
    expect(isMyTurnToAct(null)).toBe(false);
    expect(isMyTurnToAct(undefined)).toBe(false);

    for (const phase of ['WAITING_FOR_PLAYERS', 'CARD_REVEAL', 'GAME_RESULTS'] as const) {
      expect(
        isMyTurnToAct(makeGameState({ phase, myPlayerId: 'p1', isHost: true, isStoryteller: true })),
      ).toBe(false);
    }
  });

  it('is actionable for the host in LOBBY only with at least 3 active (non-spectator) players', () => {
    expect(isMyTurnToAct(makeGameState({ phase: 'LOBBY', myPlayerId: 'p1', isHost: true }))).toBe(
      true,
    );
    expect(isMyTurnToAct(makeGameState({ phase: 'LOBBY', myPlayerId: 'p2', isHost: false }))).toBe(
      false,
    );
    expect(
      isMyTurnToAct(
        makeGameState({
          phase: 'LOBBY',
          myPlayerId: 'p1',
          isHost: true,
          players: [
            makePlayer({ id: 'p1', isHost: true, seatIndex: 0 }),
            makePlayer({ id: 'p2', seatIndex: 1 }),
            makePlayer({ id: 'p3', isSpectator: true, seatIndex: 2 }),
          ],
        }),
      ),
    ).toBe(false);
  });

  it('is actionable only for the storyteller during CLUE_SUBMISSION', () => {
    expect(
      isMyTurnToAct(
        makeGameState({
          phase: 'CLUE_SUBMISSION',
          myPlayerId: 'p1',
          storytellerId: 'p1',
          isStoryteller: true,
        }),
      ),
    ).toBe(true);
    expect(
      isMyTurnToAct(
        makeGameState({
          phase: 'CLUE_SUBMISSION',
          myPlayerId: 'p2',
          storytellerId: 'p1',
          isStoryteller: false,
        }),
      ),
    ).toBe(false);
  });

  it('is actionable for active non-storytellers during CARD_SUBMISSION until they submit', () => {
    const base = {
      phase: 'CARD_SUBMISSION' as const,
      myPlayerId: 'p2',
      storytellerId: 'p1',
      isStoryteller: false,
    };

    expect(isMyTurnToAct(makeGameState(base))).toBe(true);
    expect(
      isMyTurnToAct(makeGameState({ ...base, myPlayerId: 'p1', isStoryteller: true })),
    ).toBe(false);
    expect(isMyTurnToAct(makeGameState({ ...base, mySubmittedCardIds: ['c1'] }))).toBe(false);
    expect(
      isMyTurnToAct(
        makeGameState({
          ...base,
          players: [
            makePlayer({ id: 'p1', isHost: true, hasSubmitted: true, seatIndex: 0 }),
            makePlayer({ id: 'p2', hasSubmitted: true, seatIndex: 1 }),
            makePlayer({ id: 'p3', seatIndex: 2 }),
          ],
        }),
      ),
    ).toBe(false);
    expect(
      isMyTurnToAct(
        makeGameState({
          ...base,
          myPlayerId: 'spec',
          players: [
            makePlayer({ id: 'p1', isHost: true, seatIndex: 0 }),
            makePlayer({ id: 'p2', seatIndex: 1 }),
            makePlayer({ id: 'p3', seatIndex: 2 }),
            makePlayer({ id: 'spec', isSpectator: true, seatIndex: 3 }),
          ],
        }),
      ),
    ).toBe(false);
  });

  it('is actionable for active non-storytellers during VOTING until they vote', () => {
    const base = {
      phase: 'VOTING' as const,
      myPlayerId: 'p2',
      storytellerId: 'p1',
      isStoryteller: false,
    };

    expect(isMyTurnToAct(makeGameState(base))).toBe(true);
    expect(
      isMyTurnToAct(makeGameState({ ...base, myPlayerId: 'p1', isStoryteller: true })),
    ).toBe(false);
    expect(isMyTurnToAct(makeGameState({ ...base, myVotedSubmissionId: 'sub_1' }))).toBe(false);
    expect(
      isMyTurnToAct(
        makeGameState({
          ...base,
          players: [
            makePlayer({ id: 'p1', isHost: true, seatIndex: 0 }),
            makePlayer({ id: 'p2', hasVoted: true, seatIndex: 1 }),
            makePlayer({ id: 'p3', seatIndex: 2 }),
          ],
        }),
      ),
    ).toBe(false);
    expect(
      isMyTurnToAct(
        makeGameState({
          ...base,
          myPlayerId: 'spec',
          players: [
            makePlayer({ id: 'p1', isHost: true, seatIndex: 0 }),
            makePlayer({ id: 'p2', seatIndex: 1 }),
            makePlayer({ id: 'p3', seatIndex: 2 }),
            makePlayer({ id: 'spec', isSpectator: true, seatIndex: 3 }),
          ],
        }),
      ),
    ).toBe(false);
  });

  it('is actionable only for the host during ROUND_RESULTS', () => {
    expect(
      isMyTurnToAct(makeGameState({ phase: 'ROUND_RESULTS', myPlayerId: 'p1', isHost: true })),
    ).toBe(true);
    expect(
      isMyTurnToAct(makeGameState({ phase: 'ROUND_RESULTS', myPlayerId: 'p2', isHost: false })),
    ).toBe(false);
  });

  it('is never actionable for a watcher in any phase and does not count watchers toward MIN_PLAYERS', () => {
    const playersWithWatcher = [
      makePlayer({ id: 'p1', isHost: true, seatIndex: 0 }),
      makePlayer({ id: 'p2', seatIndex: 1 }),
      makePlayer({ id: 'w1', isWatcher: true, seatIndex: -1 }),
    ];
    expect(
      isMyTurnToAct(
        makeGameState({ phase: 'LOBBY', myPlayerId: 'p1', isHost: true, players: playersWithWatcher }),
      ),
    ).toBe(false);

    const fullWithWatcher = [
      ...playersWithWatcher,
      makePlayer({ id: 'p3', seatIndex: 2 }),
    ];
    for (const phase of ['LOBBY', 'CLUE_SUBMISSION', 'CARD_SUBMISSION', 'VOTING', 'ROUND_RESULTS'] as const) {
      expect(
        isMyTurnToAct(
          makeGameState({
            phase,
            myPlayerId: 'w1',
            isHost: false,
            isStoryteller: false,
            storytellerId: 'p1',
            players: fullWithWatcher,
          }),
        ),
      ).toBe(false);
    }
  });
});

describe('getTurnNudgeBody', () => {
  it('reflects multi-card submission rules and returns a distinct message per actionable phase', () => {
    const oneCard = getTurnNudgeBody(
      makeGameState({ phase: 'CARD_SUBMISSION', myPlayerId: 'p2', requiredSubmissions: 1 }),
    );
    const twoCards = getTurnNudgeBody(
      makeGameState({ phase: 'CARD_SUBMISSION', myPlayerId: 'p2', requiredSubmissions: 2 }),
    );
    expect(twoCards).toContain('2');
    expect(twoCards).not.toBe(oneCard);

    const actionablePhases: GamePhase[] = [
      'LOBBY',
      'CLUE_SUBMISSION',
      'CARD_SUBMISSION',
      'VOTING',
      'ROUND_RESULTS',
    ];
    const bodies = actionablePhases.map((phase) => getTurnNudgeBody(makeGameState({ phase })));
    for (const body of bodies) {
      expect(body.trim().length).toBeGreaterThan(0);
    }
    expect(new Set(bodies).size).toBe(actionablePhases.length);
  });
});
