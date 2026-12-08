import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { PlayerPublicState, SanitizedGameState } from '@trickit/shared';
import {
  INITIAL_VESPER_STATE,
  VESPER_ART,
  VESPER_EXPRESSIONS,
  VESPER_REACTIONS,
  detectVesperEvent,
  vesperArt,
  vesperEntrance,
  vesperReducer,
  vesperVoiceSrc,
  type VesperEvent,
  type VesperState,
} from './vesper';
import { makeGameState, makePlayer } from './test-fixtures';

function player(id: string, overrides: Partial<PlayerPublicState> = {}): PlayerPublicState {
  return makePlayer({ id, isHost: id === 'me', ...overrides });
}

function state(overrides: Partial<SanitizedGameState> = {}): SanitizedGameState {
  return makeGameState({
    storytellerId: 'p2',
    players: [player('me'), player('p2'), player('p3')],
    myPlayerId: 'me',
    myHand: [],
    isHost: true,
    isStoryteller: false,
    ...overrides,
  });
}

function roundSummary(myDelta: number): SanitizedGameState['lastRoundSummary'] {
  return {
    scoreBreakdowns: [{ playerId: 'me', totalDelta: myDelta }],
  } as unknown as SanitizedGameState['lastRoundSummary'];
}

describe('detectVesperEvent', () => {
  it('treats the first state (mount, refresh, reconnect) as a baseline and replays nothing', () => {
    expect(detectVesperEvent(null, state({ phase: 'GAME_RESULTS', winnerIds: ['me'] }))).toBeNull();
  });

  it('ignores rerenders and a different room', () => {
    const s = state();
    expect(detectVesperEvent(s, { ...s })).toBeNull();
    expect(detectVesperEvent(state({ roomCode: 'ZZZZ' }), state({ phase: 'CLUE_SUBMISSION' }))).toBeNull();
  });

  it('maps every phase transition to the right reaction', () => {
    const lobby = state();
    expect(detectVesperEvent(lobby, state({ phase: 'CLUE_SUBMISSION' }))).toBe('game-started');

    const results = state({ phase: 'ROUND_RESULTS' });
    expect(detectVesperEvent(results, state({ phase: 'CLUE_SUBMISSION' }))).toBe('new-round');
    expect(
      detectVesperEvent(results, state({ phase: 'CLUE_SUBMISSION', storytellerId: 'me', isStoryteller: true })),
    ).toBe('my-turn');

    const clue = state({ phase: 'CLUE_SUBMISSION' });
    expect(detectVesperEvent(clue, state({ phase: 'CARD_SUBMISSION' }))).toBe('my-turn');
    expect(
      detectVesperEvent(clue, state({ phase: 'CARD_SUBMISSION', storytellerId: 'me', isStoryteller: true })),
    ).toBe('waiting');

    const cards = state({ phase: 'CARD_SUBMISSION' });
    expect(detectVesperEvent(cards, state({ phase: 'VOTING' }))).toBe('voting');

    const voting = state({ phase: 'VOTING' });
    expect(detectVesperEvent(voting, state({ phase: 'ROUND_RESULTS', lastRoundSummary: roundSummary(3) }))).toBe(
      'round-scored',
    );
    expect(detectVesperEvent(voting, state({ phase: 'ROUND_RESULTS', lastRoundSummary: roundSummary(0) }))).toBe(
      'round-missed',
    );

    expect(detectVesperEvent(results, state({ phase: 'GAME_RESULTS', winnerIds: ['me'] }))).toBe('victory');
    expect(detectVesperEvent(results, state({ phase: 'GAME_RESULTS', winnerIds: ['p2'] }))).toBe('game-over');
    expect(detectVesperEvent(state({ phase: 'GAME_RESULTS' }), state({ phase: 'LOBBY' }))).toBe('back-to-lobby');
    expect(detectVesperEvent(state({ phase: 'WAITING_FOR_PLAYERS' }), lobby)).toBeNull();
  });

  it('notices joins in the lobby and human disconnects, but not bots or me', () => {
    const lobby = state();
    expect(detectVesperEvent(lobby, state({ players: [...lobby.players, player('p4')] }))).toBe('player-joined');

    const playing = state({ phase: 'VOTING' });
    const gone = playing.players.map((p) => (p.id === 'p3' ? { ...p, isConnected: false } : p));
    expect(detectVesperEvent(playing, state({ phase: 'VOTING', players: gone }))).toBe('player-disconnected');

    const withBot = state({ phase: 'VOTING', players: [...playing.players, player('bot', { isBot: true })] });
    const botGone = withBot.players.map((p) => (p.id === 'bot' || p.id === 'me' ? { ...p, isConnected: false } : p));
    expect(detectVesperEvent(withBot, state({ phase: 'VOTING', players: botGone }))).toBeNull();
  });

  it('gives watchers neutral reactions on round results instead of round-missed', () => {
    const watcherPlayers = [
      player('p1', { isHost: true }),
      player('p2'),
      player('p3'),
      player('w1', { isWatcher: true, seatIndex: -1 }),
    ];
    const voting = state({
      phase: 'VOTING',
      myPlayerId: 'w1',
      isHost: false,
      players: watcherPlayers,
    });
    const results = state({
      phase: 'ROUND_RESULTS',
      myPlayerId: 'w1',
      isHost: false,
      players: watcherPlayers,
      lastRoundSummary: roundSummary(0),
    });
    expect(detectVesperEvent(voting, results)).toBeNull();
  });
});

describe('vesperReducer', () => {
  const show = (s: VesperState, now: number) => vesperReducer(s, { type: 'event', event: 'player-joined', now });

  it('shows the reaction expression, then returns to idle when its timer expires', () => {
    const shown = vesperReducer(INITIAL_VESPER_STATE, { type: 'event', event: 'victory', now: 0 });
    expect(shown.expression).toBe('celebrating');
    expect(VESPER_REACTIONS.victory.lines).toContain(shown.message);
    expect(vesperReducer(shown, { type: 'expire', key: shown.key })).toMatchObject({ expression: 'idle', message: null });
  });

  it('ignores a stale expiry from an earlier reaction', () => {
    const first = vesperReducer(INITIAL_VESPER_STATE, { type: 'event', event: 'new-round', now: 0 });
    const second = vesperReducer(first, { type: 'event', event: 'my-turn', now: 100 });
    expect(vesperReducer(second, { type: 'expire', key: first.key })).toBe(second);
  });

  it('applies cooldowns to repeated reactions and rotates lines', () => {
    const first = show(INITIAL_VESPER_STATE, 0);
    expect(show(first, 1000)).toBe(first);
    const later = show(first, VESPER_REACTIONS['player-joined'].cooldownMs + 1);
    expect(later.key).toBe(first.key + 1);
    expect(later.message).not.toBe(first.message);
  });

  it('dismisses to idle and only dozes off while resting', () => {
    const shown = vesperReducer(INITIAL_VESPER_STATE, { type: 'event', event: 'round-missed', now: 0 });
    expect(vesperReducer(shown, { type: 'doze' })).toBe(shown);
    const dismissed = vesperReducer(shown, { type: 'dismiss' });
    expect(dismissed).toMatchObject({ expression: 'idle', message: null });
    expect(vesperReducer(dismissed, { type: 'doze' }).expression).toBe('sleeping');
  });
});

describe('vesperArt', () => {
  it('has art for every expression and falls back to idle, then to nothing', () => {
    for (const e of VESPER_EXPRESSIONS) {
      expect(existsSync(new URL(`../../public${VESPER_ART[e].src}`, import.meta.url))).toBe(true);
    }
    expect(vesperArt('excited', new Set())).toBe(VESPER_ART.excited);
    expect(vesperArt('excited', new Set(['excited']))).toBe(VESPER_ART.idle);
    expect(vesperArt('excited', new Set(['excited', 'idle']))).toBeNull();
  });
});

describe('vesperVoiceSrc', () => {
  it('has a recorded voice clip for every line, and the reducer remembers which line it chose', () => {
    for (const [event, reaction] of Object.entries(VESPER_REACTIONS) as [VesperEvent, { lines: readonly string[] }][]) {
      reaction.lines.forEach((_, line) => {
        expect(existsSync(new URL(`../../public${vesperVoiceSrc(event, line)}`, import.meta.url))).toBe(true);
      });
    }
    const first = vesperReducer(INITIAL_VESPER_STATE, { type: 'event', event: 'new-round', now: 0 });
    const second = vesperReducer(first, { type: 'event', event: 'new-round', now: 1 });
    expect([first.line, second.line]).toEqual([0, 1]);
    expect(VESPER_REACTIONS['new-round'].lines[second.line]).toBe(second.message);
  });
});

describe('vesperEntrance', () => {
  it('drops movement and scaling under reduced motion', () => {
    const reduced = vesperEntrance('celebrating', true);
    expect(reduced.animate).toEqual({ opacity: 1 });
    expect(vesperEntrance('celebrating', false).animate).toHaveProperty('y');
  });
});
