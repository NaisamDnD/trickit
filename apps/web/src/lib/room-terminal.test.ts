import { describe, expect, it } from 'vitest';
import {
  isRoomGoneErrorCode,
  isRoomNotFoundResponse,
  resolveRoomGoneFromAutoRejoinFailure,
  resolveRoomGoneFromError,
  resolveRoomGoneFromKick,
} from './room-terminal';

describe('room-terminal state classifier', () => {
  it('identifies all terminal room-gone error codes', () => {
    expect(isRoomGoneErrorCode('ROOM_NOT_FOUND')).toBe(true);
    expect(isRoomGoneErrorCode('ROOM_EXPIRED')).toBe(true);
    expect(isRoomGoneErrorCode('SERVER_RESTARTING')).toBe(true);
    expect(isRoomGoneErrorCode('SESSION_SUPERSEDED')).toBe(true);
    expect(isRoomGoneErrorCode('INVALID_PHASE')).toBe(false);
    expect(isRoomGoneErrorCode(undefined)).toBe(false);
  });

  it('clears reconnect token for gone/expired/restarting rooms, but preserves it for SESSION_SUPERSEDED', () => {
    const notFound = resolveRoomGoneFromError('ROOM_NOT_FOUND', 'Room missing', 'abc123');
    expect(notFound?.clearReconnectToken).toBe(true);
    expect(notFound?.terminal.kind).toBe('room_not_found');
    expect(notFound?.terminal.roomCode).toBe('ABC123');
    expect(notFound?.terminal.canTakeOver).toBe(false);

    const expired = resolveRoomGoneFromError('ROOM_EXPIRED', undefined, 'ABC123');
    expect(expired?.clearReconnectToken).toBe(true);
    expect(expired?.terminal.kind).toBe('room_expired');

    const restarting = resolveRoomGoneFromError('SERVER_RESTARTING', undefined, 'ABC123');
    expect(restarting?.clearReconnectToken).toBe(true);
    expect(restarting?.terminal.kind).toBe('server_restarting');

    const superseded = resolveRoomGoneFromError('SESSION_SUPERSEDED', undefined, 'ABC123');
    expect(superseded?.clearReconnectToken).toBe(false);
    expect(superseded?.terminal.kind).toBe('session_superseded');
    expect(superseded?.terminal.canTakeOver).toBe(true);
  });

  it('handles kicked terminal state and clears reconnect token', () => {
    const kicked = resolveRoomGoneFromKick('Host removed you', 'xyz999');
    expect(kicked.clearReconnectToken).toBe(true);
    expect(kicked.terminal.kind).toBe('kicked');
    expect(kicked.terminal.roomCode).toBe('XYZ999');
    expect(kicked.terminal.message).toBe('Host removed you');
  });

  it('maps auto-rejoin failures to room_not_found or rejoin_failed terminal states', () => {
    const notFoundByMsg = resolveRoomGoneFromAutoRejoinFailure(
      undefined,
      'Room not found.',
      'NOPE99',
    );
    expect(notFoundByMsg.terminal.kind).toBe('room_not_found');
    expect(notFoundByMsg.clearReconnectToken).toBe(true);

    const generic = resolveRoomGoneFromAutoRejoinFailure(
      'GAME_IN_PROGRESS',
      'Game already started.',
      'GAME01',
    );
    expect(generic.terminal.kind).toBe('rejoin_failed');
    expect(generic.clearReconnectToken).toBe(true);
    expect(generic.terminal.message).toBe('Game already started.');
  });

  it('detects room-not-found responses by code or message', () => {
    expect(isRoomNotFoundResponse('ROOM_NOT_FOUND', 'anything')).toBe(true);
    expect(isRoomNotFoundResponse(undefined, 'Room not found')).toBe(true);
    expect(isRoomNotFoundResponse('ROOM_FULL', 'Room is full')).toBe(false);
  });
});
