import type { DevRoomSummary, GamePhase, SanitizedGameState } from '@trickit/shared';
import { callServerApi, ServerApiError } from './server-api';

const STORYTELLER_PEEK_PHASES: ReadonlySet<GamePhase> = new Set([
  'CARD_SUBMISSION',
  'CARD_REVEAL',
  'VOTING',
]);

export const DEV_PHASE_LABELS: Record<GamePhase, string> = {
  WAITING_FOR_PLAYERS: 'Waiting',
  LOBBY: 'Lobby',
  CLUE_SUBMISSION: 'Clue',
  CARD_SUBMISSION: 'Card Submission',
  CARD_REVEAL: 'Card Reveal',
  VOTING: 'Voting',
  ROUND_RESULTS: 'Round Results',
  GAME_RESULTS: 'Game Results',
};

export function shouldShowStorytellerPeek(
  gameState: Pick<SanitizedGameState, 'isDev' | 'isStoryteller' | 'storytellerCardId' | 'phase'>,
  hiddenByToggle = false,
): boolean {
  if (hiddenByToggle || !gameState.isDev || gameState.isStoryteller || !gameState.storytellerCardId) {
    return false;
  }
  return STORYTELLER_PEEK_PHASES.has(gameState.phase);
}

/** Matches Alt+P across keyboard layouts (macOS Option+P reports `key: 'π'` with `code: 'KeyP'`). */
export function isStorytellerPeekToggleKey(
  event: Pick<KeyboardEvent, 'altKey' | 'ctrlKey' | 'metaKey' | 'key' | 'code'>,
): boolean {
  if (!event.altKey || event.ctrlKey || event.metaKey) {
    return false;
  }
  return event.code === 'KeyP' || event.key.toLowerCase() === 'p';
}

export function isDevAccessDeniedError(err: unknown): boolean {
  return err instanceof ServerApiError && (err.status === 401 || err.status === 403);
}

export function fetchDevRooms(): Promise<DevRoomSummary[]> {
  return callServerApi<DevRoomSummary[]>('/api/dev/rooms', {
    method: 'GET',
    fallbackError: 'Could not load rooms.',
  });
}

export async function closeDevRoom(roomId: string): Promise<void> {
  await callServerApi<unknown>(`/api/dev/rooms/${encodeURIComponent(roomId)}/close`, {
    method: 'POST',
    fallbackError: 'Could not close room.',
  });
}
