import type { GamePhase } from './types.js';

export const MIN_PLAYERS = 3;
export const MAX_PLAYERS = 12;

// supabase/migrations/0003 handle_new_user() mirrors this cap in SQL; change both together.
export const DISPLAY_NAME_MAX_LENGTH = 24;
export const ROOM_NAME_MAX_LENGTH = 40;
export const CLUE_MAX_LENGTH = 140;
export const CHAT_MAX_LENGTH = 240;
export const ROOM_CODE_MAX_LENGTH = 8;
export const ROOM_CODE_PATTERN = /^[A-Z0-9]{4,8}$/;

export const SETTINGS_LIMITS = {
  winningScore: { min: 5, max: 100 },
  maxRounds: { min: 1, max: 50 },
  turnTimeoutSeconds: { min: 15, max: 300 },
} as const;

export const BOT_DIFFICULTIES = ['easy', 'normal', 'hard'] as const;
export type BotDifficulty = (typeof BOT_DIFFICULTIES)[number];

export const DEFAULT_AVATAR_ID = 'fox';

export function isLobbyPhase(phase: GamePhase): boolean {
  return phase === 'WAITING_FOR_PLAYERS' || phase === 'LOBBY';
}

export function isMidRoundPhase(phase: GamePhase): boolean {
  return (
    phase === 'CLUE_SUBMISSION' ||
    phase === 'CARD_SUBMISSION' ||
    phase === 'CARD_REVEAL' ||
    phase === 'VOTING'
  );
}

export function isResultsPhase(phase: GamePhase): boolean {
  return phase === 'ROUND_RESULTS' || phase === 'GAME_RESULTS';
}
