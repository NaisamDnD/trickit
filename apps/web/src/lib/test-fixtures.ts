import { vi } from 'vitest';
import {
  DEFAULT_AVATAR_ID,
  DEFAULT_ROOM_SETTINGS,
  type PlayerPublicState,
  type SanitizedGameState,
} from '@trickit/shared';

export function stubLocalStorage(initial?: Iterable<[string, string]>) {
  const store = new Map<string, string>(initial);
  const storage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
  };
  vi.stubGlobal('window', { localStorage: storage });
  return { store, storage };
}

export function stubThrowingLocalStorage() {
  vi.stubGlobal('window', {
    localStorage: {
      getItem: () => {
        throw new Error('SecurityError');
      },
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
      removeItem: () => {
        throw new Error('SecurityError');
      },
    },
  });
}

export function makePlayer(
  overrides: Partial<PlayerPublicState> & { id: string },
): PlayerPublicState {
  return {
    name: overrides.id,
    avatar: DEFAULT_AVATAR_ID,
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

export function makeGameState(overrides: Partial<SanitizedGameState> = {}): SanitizedGameState {
  const players = overrides.players ?? [
    makePlayer({ id: 'p1', isHost: true, seatIndex: 0 }),
    makePlayer({ id: 'p2', seatIndex: 1 }),
    makePlayer({ id: 'p3', seatIndex: 2 }),
  ];

  const myPlayerId = overrides.myPlayerId ?? players[0]?.id ?? 'p1';
  const myPlayer = players.find((p) => p.id === myPlayerId);
  const storytellerId = overrides.storytellerId === undefined ? 'p1' : overrides.storytellerId;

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
    isDev: false,
    isStoryteller: overrides.isStoryteller ?? storytellerId === myPlayerId,
    requiredSubmissions: 1,
    revealedSubmissions: [],
    lastRoundSummary: null,
    roundHistory: [],
    winnerIds: [],
    gameEndReason: null,
    deckRemaining: 100,
    phaseDeadlineAt: null,
    teams: [],
    ...overrides,
  };
}
