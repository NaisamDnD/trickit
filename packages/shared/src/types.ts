import type { BotDifficulty, DeckId } from './rules.js';
import type { RoomErrorCode } from './events.js';

export type GamePhase =
  | 'WAITING_FOR_PLAYERS'
  | 'LOBBY'
  | 'CLUE_SUBMISSION'
  | 'CARD_SUBMISSION'
  | 'CARD_REVEAL'
  | 'VOTING'
  | 'ROUND_RESULTS'
  | 'GAME_RESULTS';

export type RoomVisibility = 'public' | 'private';

export interface RoomSettings {
  roomName: string;
  visibility: RoomVisibility;
  maxPlayers: number;
  winningScore: number;
  maxRounds: number | null;
  allowLateJoin: boolean;
  turnTimeoutSeconds: number;
  botDifficulty: BotDifficulty;
  blitz: boolean;
  teams: boolean;
  deck: DeckId;
}

export const DEFAULT_ROOM_SETTINGS: RoomSettings = {
  roomName: 'Dreamweaver Salon',
  visibility: 'public',
  maxPlayers: 8,
  winningScore: 30,
  maxRounds: null,
  allowLateJoin: false,
  turnTimeoutSeconds: 90,
  botDifficulty: 'normal',
  blitz: false,
  teams: false,
  deck: 'classic',
};

export interface CardAsset {
  id: string;
  filename: string;
  optimizedUrl: string;
  mediumUrl: string;
  thumbnailUrl: string;
  width: number;
  height: number;
  sha256?: string;
}

export interface AvatarPreset {
  id: string;
  name: string;
  emoji: string;
  color: string;
  bgColor: string;
}

export const AVATAR_PRESETS: readonly AvatarPreset[] = [
  { id: 'fox', name: 'Starlight Fox', emoji: '🦊', color: '#E07A5F', bgColor: '#FFF0EB' },
  { id: 'owl', name: 'Velvet Owl', emoji: '🦉', color: '#6D597A', bgColor: '#F3EFF6' },
  { id: 'moon', name: 'Crescent Moon', emoji: '🌙', color: '#E9C46A', bgColor: '#FDF8E8' },
  { id: 'mushroom', name: 'Fable Cap', emoji: '🍄', color: '#D64550', bgColor: '#FDECEF' },
  { id: 'cat', name: 'Inkwell Cat', emoji: '🐈‍⬛', color: '#3D405B', bgColor: '#ECEEF5' },
  { id: 'octopus', name: 'Dream Octopus', emoji: '🐙', color: '#B56576', bgColor: '#FAF0F2' },
  { id: 'butterfly', name: 'Gilded Moth', emoji: '🦋', color: '#457B9D', bgColor: '#EBF4FA' },
  { id: 'dragon', name: 'Ember Drake', emoji: '🐉', color: '#2A9D8F', bgColor: '#E8F7F5' },
  { id: 'whale', name: 'Cloud Whale', emoji: '🐳', color: '#3A86FF', bgColor: '#EAF2FF' },
  { id: 'unicorn', name: 'Prism Colt', emoji: '🦄', color: '#9B5DE5', bgColor: '#F4ECFD' },
  { id: 'frog', name: 'Moss Frog', emoji: '🐸', color: '#588157', bgColor: '#EEF5EE' },
  { id: 'star', name: 'Comet Spark', emoji: '✨', color: '#F4A261', bgColor: '#FEF4EA' },
] as const;

export interface PlayerPublicState {
  id: string;
  name: string;
  avatar: string;
  isHost: boolean;
  isReady: boolean;
  isConnected: boolean;
  score: number;
  handCount: number;
  hasSubmitted: boolean;
  hasVoted: boolean;
  seatIndex: number;
  isSpectator?: boolean;
  isWatcher?: boolean;
  isBot?: boolean;
  isPremium?: boolean;
}

export interface RevealedSubmission {
  submissionId: string;
  cardId: string;
  /** ONLY populated in ROUND_RESULTS and GAME_RESULTS */
  ownerId?: string;
  /** ONLY populated in ROUND_RESULTS and GAME_RESULTS */
  isStoryteller?: boolean;
  /** ONLY populated in ROUND_RESULTS and GAME_RESULTS */
  voterIds?: string[];
}

export interface Team {
  playerIds: string[];
  score: number;
}

export type ScoringOutcome = 'ALL_GUESSED' | 'NONE_GUESSED' | 'SOME_GUESSED';

export interface RoundScoreBreakdown {
  playerId: string;
  basePoints: number;
  bonusPoints: number;
  totalDelta: number;
  newScore: number;
  reason: string;
}

export interface RoundSummary {
  roundNumber: number;
  storytellerId: string;
  clue: string;
  storytellerSubmissionId: string;
  storytellerCardId: string;
  outcome: ScoringOutcome;
  revealedSubmissions: RevealedSubmission[];
  scoreBreakdowns: RoundScoreBreakdown[];
}

export type GameEndReason = 'WINNING_SCORE' | 'MAX_ROUNDS' | 'DECK_EXHAUSTED' | 'MANUAL' | 'NOT_ENOUGH_PLAYERS' | null;

export interface SanitizedGameState {
  roomId: string;
  roomCode: string;
  phase: GamePhase;
  settings: RoomSettings;
  roundNumber: number;
  storytellerId: string | null;
  /** Null unless the server grants this connection extended view. */
  storytellerCardId: string | null;
  clue: string | null;
  players: PlayerPublicState[];
  myPlayerId: string;
  myHand: string[];
  mySubmittedCardIds: string[];
  myVotedSubmissionId: string | null;
  isHost: boolean;
  /** True only in a dev account's own state; other players never see it. */
  isDev: boolean;
  isStoryteller: boolean;
  requiredSubmissions: number;
  revealedSubmissions: RevealedSubmission[];
  lastRoundSummary: RoundSummary | null;
  roundHistory: RoundSummary[];
  winnerIds: string[];
  gameEndReason: GameEndReason;
  deckRemaining: number;
  phaseDeadlineAt: number | null;
  teams: Team[];
}

export interface PublicRoomSummary {
  roomId: string;
  roomCode: string;
  roomName: string;
  hostName: string;
  playerCount: number;
  maxPlayers: number;
  watcherCount: number;
  phase: GamePhase;
  inProgress: boolean;
  allowLateJoin: boolean;
  winningScore: number;
  blitz: boolean;
  teams: boolean;
  deck: DeckId;
}

/** One live room as the /dev dashboard sees it, private rooms included. */
export interface DevRoomSummary extends PublicRoomSummary {
  visibility: RoomVisibility;
  playerNames: string[];
}

export interface ChatMessage {
  id: string;
  roomId: string;
  playerId: string;
  playerName: string;
  avatar: string;
  text: string;
  timestamp: number;
  isSystem?: boolean;
}

export type AckResponse<T = void> =
  | { ok: true; data: T }
  | { ok: false; error: string; code?: RoomErrorCode };
