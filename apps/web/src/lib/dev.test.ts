import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DevRoomSummary, GamePhase } from '@trickit/shared';
import { makeGameState } from './test-fixtures';

const getSessionMock = vi.fn();

vi.mock('./supabase', () => ({
  getSupabaseClient: () => ({
    auth: {
      getSession: getSessionMock,
    },
  }),
}));

import {
  closeDevRoom,
  fetchDevRooms,
  isDevAccessDeniedError,
  isStorytellerPeekToggleKey,
  shouldShowStorytellerPeek,
} from './dev';
import { ServerApiError } from './server-api';

describe('shouldShowStorytellerPeek', () => {
  it('shows only for a non-storyteller dev with a storytellerCardId in active reveal/play phases', () => {
    const visiblePhases: GamePhase[] = ['CARD_SUBMISSION', 'CARD_REVEAL', 'VOTING'];
    for (const phase of visiblePhases) {
      expect(
        shouldShowStorytellerPeek(
          makeGameState({
            isDev: true,
            isStoryteller: false,
            storytellerCardId: 'card_042',
            phase,
          }),
        ),
      ).toBe(true);
    }

    const hiddenPhases: GamePhase[] = [
      'WAITING_FOR_PLAYERS',
      'LOBBY',
      'CLUE_SUBMISSION',
      'ROUND_RESULTS',
      'GAME_RESULTS',
    ];
    for (const phase of hiddenPhases) {
      expect(
        shouldShowStorytellerPeek(
          makeGameState({
            isDev: true,
            isStoryteller: false,
            storytellerCardId: 'card_042',
            phase,
          }),
        ),
      ).toBe(false);
    }
  });

  it('hides when not dev, when storyteller, when card is absent, or when toggled off', () => {
    const base = makeGameState({
      isDev: true,
      isStoryteller: false,
      storytellerCardId: 'card_042',
      phase: 'VOTING',
    });

    expect(shouldShowStorytellerPeek({ ...base, isDev: false })).toBe(false);
    expect(shouldShowStorytellerPeek({ ...base, isStoryteller: true })).toBe(false);
    expect(shouldShowStorytellerPeek({ ...base, storytellerCardId: null })).toBe(false);
    expect(shouldShowStorytellerPeek(base, true)).toBe(false);
  });
});

describe('isStorytellerPeekToggleKey', () => {
  it('matches Alt+P across platforms and ignores unrelated modifier combinations', () => {
    expect(
      isStorytellerPeekToggleKey({
        altKey: true,
        ctrlKey: false,
        metaKey: false,
        key: 'p',
        code: 'KeyP',
      }),
    ).toBe(true);
    // macOS Option+P emits π as key while preserving code KeyP.
    expect(
      isStorytellerPeekToggleKey({
        altKey: true,
        ctrlKey: false,
        metaKey: false,
        key: 'π',
        code: 'KeyP',
      }),
    ).toBe(true);
    expect(
      isStorytellerPeekToggleKey({
        altKey: false,
        ctrlKey: false,
        metaKey: false,
        key: 'p',
        code: 'KeyP',
      }),
    ).toBe(false);
    expect(
      isStorytellerPeekToggleKey({
        altKey: true,
        ctrlKey: true,
        metaKey: false,
        key: 'p',
        code: 'KeyP',
      }),
    ).toBe(false);
    expect(
      isStorytellerPeekToggleKey({
        altKey: true,
        ctrlKey: false,
        metaKey: true,
        key: 'p',
        code: 'KeyP',
      }),
    ).toBe(false);
  });
});

describe('dev API helpers', () => {
  afterEach(() => {
    getSessionMock.mockReset();
    vi.unstubAllGlobals();
  });

  it('rejects with 401 ServerApiError without calling fetch when not signed in', async () => {
    getSessionMock.mockResolvedValue({ data: { session: null } });
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    let caught: unknown;
    try {
      await fetchDevRooms();
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(ServerApiError);
    expect((caught as ServerApiError).status).toBe(401);
    expect(isDevAccessDeniedError(caught)).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('classifies 401 and 403 server responses as access denied and preserves status for 5xx', async () => {
    getSessionMock.mockResolvedValue({ data: { session: { access_token: 'tok-123' } } });

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 403,
        json: async () => ({ error: 'Forbidden' }),
      }),
    );

    await expect(fetchDevRooms()).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof ServerApiError &&
        err.status === 403 &&
        err.message === 'Forbidden' &&
        isDevAccessDeniedError(err),
    );

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 500,
        json: async () => {
          throw new SyntaxError('invalid json');
        },
      }),
    );

    await expect(fetchDevRooms()).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof ServerApiError &&
        err.status === 500 &&
        err.message === 'Could not load rooms.' &&
        !isDevAccessDeniedError(err),
    );
  });

  it('sends bearer auth for fetchDevRooms and URL-encodes roomId for closeDevRoom', async () => {
    getSessionMock.mockResolvedValue({ data: { session: { access_token: 'secret-token' } } });

    const sampleRooms: DevRoomSummary[] = [
      {
        roomId: 'room/1',
        roomCode: 'WXYZ',
        roomName: 'Hidden Table',
        hostName: 'Alice',
        playerCount: 3,
        maxPlayers: 6,
        watcherCount: 1,
        phase: 'VOTING',
        inProgress: true,
        allowLateJoin: false,
        winningScore: 30,
        blitz: false,
        teams: false,
        deck: 'classic',
        visibility: 'private',
        playerNames: ['Alice', 'Bob', 'Cara'],
      },
    ];

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => sampleRooms,
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 204,
        json: async () => {
          throw new SyntaxError('empty body');
        },
      });
    vi.stubGlobal('fetch', fetchMock);

    const rooms = await fetchDevRooms();
    expect(rooms).toEqual(sampleRooms);
    expect(fetchMock).toHaveBeenNthCalledWith(1, expect.stringMatching(/\/api\/dev\/rooms$/), {
      method: 'GET',
      headers: { Authorization: 'Bearer secret-token' },
    });

    await expect(closeDevRoom('room/1')).resolves.toBeUndefined();
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      expect.stringMatching(/\/api\/dev\/rooms\/room%2F1\/close$/),
      {
        method: 'POST',
        headers: { Authorization: 'Bearer secret-token' },
      },
    );
  });
});
