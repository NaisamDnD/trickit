'use client';

export type RoomTerminalKind =
  | 'kicked'
  | 'room_not_found'
  | 'room_expired'
  | 'server_restarting'
  | 'session_superseded'
  | 'rejoin_failed';

export interface RoomTerminalState {
  kind: RoomTerminalKind;
  code?: string;
  roomCode: string | null;
  title: string;
  message: string;
  canTakeOver: boolean;
}

export interface RoomGoneResolution {
  terminal: RoomTerminalState;
  /** False for SESSION_SUPERSEDED because the active tab owns the rotated token. */
  clearReconnectToken: boolean;
}

const ROOM_GONE_CODES = new Set([
  'ROOM_NOT_FOUND',
  'ROOM_EXPIRED',
  'SERVER_RESTARTING',
  'SESSION_SUPERSEDED',
]);

export function isRoomGoneErrorCode(code?: string): boolean {
  return Boolean(code && ROOM_GONE_CODES.has(code));
}

export function isRoomNotFoundResponse(code?: string, error?: string): boolean {
  if (code === 'ROOM_NOT_FOUND') return true;
  if (!error) return false;
  return /room.*not found|table.*not found|no longer exists/i.test(error);
}

export function resolveRoomGoneFromError(
  code: string | undefined,
  message: string | undefined,
  roomCode: string | null,
): RoomGoneResolution | null {
  const normalizedCode = roomCode ? roomCode.trim().toUpperCase() : null;

  switch (code) {
    case 'ROOM_NOT_FOUND':
      return {
        terminal: {
          kind: 'room_not_found',
          code,
          roomCode: normalizedCode,
          title: 'Table Not Found',
          message:
            message ||
            'This table no longer exists or has already closed. Start a new salon or join an open table.',
          canTakeOver: false,
        },
        clearReconnectToken: true,
      };

    case 'ROOM_EXPIRED':
      return {
        terminal: {
          kind: 'room_expired',
          code,
          roomCode: normalizedCode,
          title: 'Table Expired',
          message: message || 'This table closed after a period of inactivity.',
          canTakeOver: false,
        },
        clearReconnectToken: true,
      };

    case 'SERVER_RESTARTING':
      return {
        terminal: {
          kind: 'server_restarting',
          code,
          roomCode: normalizedCode,
          title: 'Realm Restarting',
          message:
            message ||
            'The game server restarted to refresh the realm. Open a fresh table to keep playing.',
          canTakeOver: false,
        },
        clearReconnectToken: true,
      };

    case 'SESSION_SUPERSEDED':
      return {
        terminal: {
          kind: 'session_superseded',
          code,
          roomCode: normalizedCode,
          title: 'Opened in Another Tab',
          message:
            message || 'Your seat at this table was taken over in another tab or window.',
          canTakeOver: true,
        },
        clearReconnectToken: false,
      };

    default:
      return null;
  }
}

export function resolveRoomGoneFromKick(
  reason: string | undefined,
  roomCode: string | null,
): RoomGoneResolution {
  return {
    terminal: {
      kind: 'kicked',
      code: 'KICKED',
      roomCode: roomCode ? roomCode.trim().toUpperCase() : null,
      title: 'Removed from Table',
      message: reason || 'You were removed from the room by the host.',
      canTakeOver: false,
    },
    clearReconnectToken: true,
  };
}

export function resolveRoomGoneFromAutoRejoinFailure(
  code: string | undefined,
  error: string | undefined,
  roomCode: string | null,
): RoomGoneResolution {
  const classified = resolveRoomGoneFromError(code, error, roomCode);
  if (classified) return classified;

  if (isRoomNotFoundResponse(code, error)) {
    return resolveRoomGoneFromError('ROOM_NOT_FOUND', error, roomCode)!;
  }

  return {
    terminal: {
      kind: 'rejoin_failed',
      code,
      roomCode: roomCode ? roomCode.trim().toUpperCase() : null,
      title: 'Table Unavailable',
      message: error || 'We could not reconnect you to this table.',
      canTakeOver: false,
    },
    clearReconnectToken: true,
  };
}
