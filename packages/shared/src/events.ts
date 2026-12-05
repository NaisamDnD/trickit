import type {
  AckResponse,
  ChatMessage,
  PublicRoomSummary,
  SanitizedGameState,
} from './types.js';
import type {
  AddBotPayload,
  CastVotePayload,
  ChatMessagePayload,
  CreateRoomPayload,
  JoinRoomPayload,
  KickPlayerPayload,
  NextRoundPayload,
  PlayAgainPayload,
  ReadyPayload,
  RemoveBotPayload,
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
  'room:start_game': (ack?: (res: AckResponse<void>) => void) => void;
  'room:kick': (payload: KickPlayerPayload, ack?: (res: AckResponse<void>) => void) => void;
  'host:add_bot': (payload?: AddBotPayload, ack?: (res: AckResponse<void>) => void) => void;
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
  'game:next_round': (payload?: NextRoundPayload, ack?: (res: AckResponse<void>) => void) => void;
  'game:play_again': (payload?: PlayAgainPayload, ack?: (res: AckResponse<void>) => void) => void;
  'chat:send': (payload: ChatMessagePayload, ack?: (res: AckResponse<void>) => void) => void;
}

export type RoomErrorCode =
  | 'ROOM_NOT_FOUND'
  | 'ROOM_EXPIRED'
  | 'SERVER_RESTARTING'
  | 'SESSION_SUPERSEDED'
  | (string & {});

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
