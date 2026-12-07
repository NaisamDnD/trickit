import { randomBytes } from 'node:crypto';
import type { Server, Socket } from 'socket.io';
import {
  AVATAR_PRESETS,
  type ClientToServerEvents,
  type GamePhase,
  type RoomErrorCode,
  type ServerToClientEvents,
  type SocketData,
} from '@trickit/shared';
import type { GameState } from '@trickit/game-engine';

export class RoomCommandError extends Error {
  constructor(
    public readonly code: RoomErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'RoomCommandError';
  }
}

const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ROOM_CODE_LENGTH = 6;

export type TypedIO = Server<ClientToServerEvents, ServerToClientEvents, never, SocketData>;
export type TypedSocket = Socket<ClientToServerEvents, ServerToClientEvents, never, SocketData>;

export interface RoomRecord {
  state: GameState;
  creatorIp: string;
  createdAt: number;
  lastActivityAt: number;
  gamePersisted: boolean;
}

export interface OpsRoomSummary {
  roomId: string;
  roomCode: string;
  roomName: string;
  visibility: 'public' | 'private';
  phase: GamePhase;
  playerCount: number;
  connectedCount: number;
  roundNumber: number;
  createdAt: number;
  lastActivityAt: number;
}

export interface OpsStats {
  activeRooms: number;
  connectedPlayers: number;
  gamesCompleted: number;
  uptimeSeconds: number;
  rooms: OpsRoomSummary[];
}

export function socketRoomChannel(roomId: string): string {
  return `room:${roomId}`;
}

export function generateRoomCode(existingCodes: ReadonlySet<string>): string {
  for (let attempt = 0; attempt < 64; attempt += 1) {
    const bytes = randomBytes(ROOM_CODE_LENGTH);
    let code = '';
    for (let i = 0; i < ROOM_CODE_LENGTH; i += 1) {
      // Alphabet length is 32, which evenly divides 256 (zero modulo bias).
      code += ROOM_CODE_ALPHABET[bytes[i]! & 31]!;
    }
    if (!existingCodes.has(code)) {
      return code;
    }
  }
  throw new Error('Failed to generate a unique room code.');
}

export function resolveDistinctAvatar(
  requestedAvatar: string,
  players: readonly { id: string; avatar: string }[],
  excludePlayerId?: string,
): string {
  const taken = new Set<string>();
  for (const player of players) {
    if (player.id !== excludePlayerId) {
      taken.add(player.avatar);
    }
  }
  if (!taken.has(requestedAvatar)) {
    return requestedAvatar;
  }
  const available = AVATAR_PRESETS.find((preset) => !taken.has(preset.id));
  return available ? available.id : requestedAvatar;
}
