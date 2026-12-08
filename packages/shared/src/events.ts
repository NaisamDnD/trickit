import type {
  AckResponse,
  ChatMessage,
  PublicRoomSummary,
  SanitizedGameState,
} from './types.js';
import type {
  CastVotePayload,
  ChatMessagePayload,
  CreateRoomPayload,
  DevAction,
  JoinRoomPayload,
  KickPlayerPayload,
  ReadyPayload,
  RemoveBotPayload,
  SetWatcherPayload,
  SubmitCardsPayload,
  SubmitCluePayload,
  UpdateProfilePayload,
  UpdateSettingsPayload,
} from './schemas.js';

export interface SessionJoinResult {
  roomId: string;
  roomCode: string;
  playerId: string;
  reconnectToken: string;
  state: SanitizedGameState;
}

export interface ClientToServerEvents {
  'room:create': (
    payload: CreateRoomPayload,
    ack: (res: AckResponse<SessionJoinResult>) => void,
  ) => void;
  'room:join': (
    payload: JoinRoomPayload,
    ack: (res: AckResponse<SessionJoinResult>) => void,
  ) => void;
  'room:leave': (ack?: (res: AckResponse<void>) => void) => void;
  'room:list_public': (ack: (res: AckResponse<PublicRoomSummary[]>) => void) => void;
  'room:update_settings': (
    payload: UpdateSettingsPayload,
    ack?: (res: AckResponse<void>) => void,
  ) => void;
  'room:ready': (payload: ReadyPayload, ack?: (res: AckResponse<void>) => void) => void;
  'room:set_watcher': (
    payload: SetWatcherPayload,
    ack?: (res: AckResponse<void>) => void,
  ) => void;
  'room:start_game': (ack?: (res: AckResponse<void>) => void) => void;
  'room:kick': (payload: KickPlayerPayload, ack?: (res: AckResponse<void>) => void) => void;
  'host:add_bot': (ack?: (res: AckResponse<void>) => void) => void;
  'host:remove_bot': (payload: RemoveBotPayload, ack?: (res: AckResponse<void>) => void) => void;
  'player:update_profile': (
    payload: UpdateProfilePayload,
    ack?: (res: AckResponse<void>) => void,
  ) => void;
  'game:submit_clue': (
    payload: SubmitCluePayload,
    ack?: (res: AckResponse<void>) => void,
  ) => void;
  'game:submit_cards': (
    payload: SubmitCardsPayload,
    ack?: (res: AckResponse<void>) => void,
  ) => void;
  'game:cast_vote': (payload: CastVotePayload, ack?: (res: AckResponse<void>) => void) => void;
  'game:next_round': (ack?: (res: AckResponse<void>) => void) => void;
  'game:play_again': (ack?: (res: AckResponse<void>) => void) => void;
  'chat:send': (payload: ChatMessagePayload, ack?: (res: AckResponse<void>) => void) => void;
  'dev:action': (payload: DevAction, ack?: (res: AckResponse<void>) => void) => void;
}

export const ROOM_GONE_CODES = [
  'ROOM_NOT_FOUND',
  'ROOM_EXPIRED',
  'SERVER_RESTARTING',
  'SESSION_SUPERSEDED',
] as const;
export type RoomGoneCode = (typeof ROOM_GONE_CODES)[number];

export function isRoomGoneCode(code: string | undefined): code is RoomGoneCode {
  return (ROOM_GONE_CODES as readonly (string | undefined)[]).includes(code);
}

export type GameErrorCode =
  | 'ALREADY_SUBMITTED'
  | 'ALREADY_VOTED'
  | 'CANNOT_KICK_SELF'
  | 'CANNOT_VOTE_OWN_CARD'
  | 'CARD_NOT_IN_HAND'
  | 'CORRUPT_STATE'
  | 'DECK_EXHAUSTED'
  | 'DUPLICATE_CARD_SUBMISSION'
  | 'EMPTY_CLUE'
  | 'GAME_IN_PROGRESS'
  | 'HOST_CANNOT_WATCH'
  | 'INSUFFICIENT_CARDS'
  | 'INVALID_CARD_COUNT'
  | 'INVALID_PHASE'
  | 'INVALID_PHASE_TRANSITION'
  | 'INVALID_PLAYER_COUNT'
  | 'INVALID_SETTINGS'
  | 'INVALID_SUBMISSION'
  | 'NOT_A_BOT'
  | 'NOT_DEV'
  | 'NOT_HOST'
  | 'NOT_IN_ROOM'
  | 'NOT_STORYTELLER'
  | 'PLAYER_ALREADY_IN_ROOM'
  | 'PLAYER_NOT_FOUND'
  | 'PREMIUM_REQUIRED'
  | 'ROOM_FULL'
  | 'ROOM_NOT_FOUND'
  | 'SPECTATOR_CANNOT_ACT'
  | 'SPECTATORS_FULL'
  | 'STORYTELLER_CANNOT_SUBMIT_CARDS'
  | 'STORYTELLER_CANNOT_VOTE';

export type RoomErrorCode =
  | GameErrorCode
  | RoomGoneCode
  | 'VALIDATION_ERROR'
  | 'RATE_LIMITED'
  | 'INTERNAL_ERROR'
  | 'SERVER_ROOM_LIMIT'
  | 'TOO_MANY_ROOMS';

/** Socket.IO `handshake.auth`; values are client-supplied, so the server must still check types. */
export interface SocketHandshakeAuth {
  accessToken?: string;
  /** Matches VIEW_KEY to grant the storyteller-card view. */
  k?: string;
}

export interface SocketData {
  userId?: string;
  isPremium?: boolean;
  hasViewKey?: boolean;
  /** The verified account is listed in the server's DEV_USER_IDS. */
  isDev?: boolean;
}

export interface ServerToClientEvents {
  'game:state': (state: SanitizedGameState) => void;
  'room:public_list': (rooms: PublicRoomSummary[]) => void;
  'room:kicked': (payload: { roomId: string; reason: string }) => void;
  'room:error': (payload: { message: string; code?: RoomErrorCode }) => void;
  'chat:message': (message: ChatMessage) => void;
  'player:session': (payload: {
    playerId: string;
    reconnectToken: string;
    roomId: string;
    roomCode: string;
  }) => void;
}
