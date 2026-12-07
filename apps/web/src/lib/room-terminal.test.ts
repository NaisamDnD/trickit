import { describe, expect, it } from 'vitest';
import { ROOM_GONE_CODES } from '@trickit/shared';
import {
  resolveRoomGoneFromAutoRejoinFailure,
  resolveRoomGoneFromError,
  resolveRoomGoneFromKick,
} from './room-terminal';

describe('room-terminal state classifier', () => {
  it('resolves every shared ROOM_GONE_CODES entry, preserving reconnect token and takeover only for SESSION_SUPERSEDED', () => {
    for (const code of ROOM_GONE_CODES) {
      const resolved = resolveRoomGoneFromError(code, undefined, ' abc123 ');
      expect(resolved, `Missing handler for ${code}`).not.toBeNull();
      expect(resolved!.terminal.roomCode).toBe('ABC123');
      expect(resolved!.terminal.title.length).toBeGreaterThan(0);
      expect(resolved!.terminal.message.length).toBeGreaterThan(0);

      if (code === 'SESSION_SUPERSEDED') {
        expect(resolved!.clearReconnectToken).toBe(false);
        expect(resolved!.terminal.canTakeOver).toBe(true);
      } else {
        expect(resolved!.clearReconnectToken).toBe(true);
        expect(resolved!.terminal.canTakeOver).toBe(false);
      }
    }

    expect(resolveRoomGoneFromError('INVALID_PHASE', 'Wrong phase', 'ABC123')).toBeNull();
    expect(resolveRoomGoneFromError(undefined, 'Transient error', 'ABC123')).toBeNull();
  });

  it('handles kicked terminal state and clears reconnect token', () => {
    const kicked = resolveRoomGoneFromKick('Host removed you', 'xyz999');
    expect(kicked.clearReconnectToken).toBe(true);
    expect(kicked.terminal.kind).toBe('kicked');
    expect(kicked.terminal.canTakeOver).toBe(false);
    expect(kicked.terminal.roomCode).toBe('XYZ999');
    expect(kicked.terminal.message).toBe('Host removed you');
  });

  it('delegates known room-gone codes on auto-rejoin failure and falls back to rejoin_failed otherwise', () => {
    const notFound = resolveRoomGoneFromAutoRejoinFailure(
      'ROOM_NOT_FOUND',
      'Room NOPE99 was not found.',
      'NOPE99',
    );
    expect(notFound.terminal.kind).toBe('room_not_found');
    expect(notFound.clearReconnectToken).toBe(true);

    const generic = resolveRoomGoneFromAutoRejoinFailure(
      'GAME_IN_PROGRESS',
      'Game already started.',
      'GAME01',
    );
    expect(generic.terminal.kind).toBe('rejoin_failed');
    expect(generic.clearReconnectToken).toBe(true);
    expect(generic.terminal.message).toBe('Game already started.');
  });
});
