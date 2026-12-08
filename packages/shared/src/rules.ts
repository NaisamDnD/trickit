import type { GamePhase } from './types.js';

export const MIN_PLAYERS = 3;
export const MAX_PLAYERS = 12;
export const MAX_SPECTATORS = 20;
// Free tables keep every seat for now; lower this to make big tables a premium perk.
export const FREE_MAX_PLAYERS = 12;

export interface PlayerRoleFlags {
  isSpectator?: boolean;
  isWatcher?: boolean;
}

/** True for a viewer who joined to watch only and never auto-promotes into a seat. */
export function isWatcher(player: PlayerRoleFlags | null | undefined): boolean {
  return Boolean(player?.isWatcher);
}

/** True for an active player seated in the current game (neither watching nor waiting for the next game). */
export function isSeated(player: PlayerRoleFlags | null | undefined): boolean {
  return Boolean(player) && !player!.isSpectator && !player!.isWatcher;
}

/** True for a late joiner waiting to take a seat on the next game. */
export function isPendingSeat(player: PlayerRoleFlags | null | undefined): boolean {
  return Boolean(player?.isSpectator) && !player?.isWatcher;
}

export const PREMIUM_PRICE_LAARI = 5000;
export const PREMIUM_CURRENCY = 'MVR';
export const PREMIUM_DAYS = 30;

export function getMaxPlayersCap(hostIsPremium: boolean): number {
  return hostIsPremium ? MAX_PLAYERS : FREE_MAX_PLAYERS;
}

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

export const CARD_DECKS = {
  classic: { name: 'Classic', cardIdPrefix: 'card_', premium: false },
  // Free until premium payments launch; set premium: true to make it a premium perk.
  claydreams: { name: 'Claydreams', cardIdPrefix: 'clay_', premium: false },
} as const;
export type DeckId = keyof typeof CARD_DECKS;
export const DECK_IDS = Object.keys(CARD_DECKS) as [DeckId, ...DeckId[]];

export function isCardInDeck(cardId: string, deck: DeckId): boolean {
  return cardId.startsWith(CARD_DECKS[deck].cardIdPrefix);
}

export const BLITZ_TURN_SECONDS = 20;

export function getTurnSeconds(settings: { blitz: boolean; turnTimeoutSeconds: number }): number {
  return settings.blitz ? BLITZ_TURN_SECONDS : settings.turnTimeoutSeconds;
}

export function canFormTeams(playerCount: number): boolean {
  return playerCount >= 4 && playerCount % 2 === 0;
}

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
