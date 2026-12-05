import { describe, expect, it, vi } from 'vitest';
import {
  ACK_TIMEOUT_MS,
  CONNECTION_LOST_ERROR,
  emitWithAck,
  type AckCapableSocket,
} from './socket-ack';

function createMockSocket() {
  const disconnectListeners = new Set<() => void>();
  let lastTimeoutMs = 0;
  let lastEmit: { event: string; args: unknown[] } | null = null;

  const socket: AckCapableSocket = {
    connected: true,
    timeout: (ms: number) => {
      lastTimeoutMs = ms;
      return {
        emit: (event: string, ...args: unknown[]) => {
          lastEmit = { event, args };
        },
      };
    },
    once: (_event, listener) => {
      disconnectListeners.add(listener);
    },
    off: (_event, listener) => {
      disconnectListeners.delete(listener);
    },
  };

  return {
    socket,
    getLastTimeoutMs: () => lastTimeoutMs,
    getLastEmit: () => lastEmit,
    listenerCount: () => disconnectListeners.size,
    triggerDisconnect: () => {
      socket.connected = false;
      for (const l of [...disconnectListeners]) {
        disconnectListeners.delete(l);
        l();
      }
    },
  };
}

describe('emitWithAck', () => {
  it('resolves immediately with connection lost error when socket is disconnected', async () => {
    const res = await emitWithAck(null, 'room:start_game');
    expect(res).toEqual({ ok: false, error: CONNECTION_LOST_ERROR });
  });

  it('uses 10s socket.timeout and resolves server ack response while cleaning up disconnect listener', async () => {
    const mock = createMockSocket();
    const promise = emitWithAck<{ value: number }>(mock.socket, 'room:join', { roomCode: 'ABC123' });

    expect(mock.getLastTimeoutMs()).toBe(ACK_TIMEOUT_MS);
    expect(mock.listenerCount()).toBe(1);

    const emitted = mock.getLastEmit()!;
    expect(emitted.event).toBe('room:join');
    expect(emitted.args[0]).toEqual({ roomCode: 'ABC123' });

    const cb = emitted.args[1] as (err: unknown, res: unknown) => void;
    cb(null, { ok: true, data: { value: 42 } });

    await expect(promise).resolves.toEqual({ ok: true, data: { value: 42 } });
    expect(mock.listenerCount()).toBe(0);
  });

  it('resolves with connection lost error on socket timeout', async () => {
    const mock = createMockSocket();
    const promise = emitWithAck(mock.socket, 'room:start_game');
    const cb = mock.getLastEmit()!.args[0] as (err: unknown) => void;
    cb(new Error('operation has timed out'));

    await expect(promise).resolves.toEqual({ ok: false, error: CONNECTION_LOST_ERROR });
    expect(mock.listenerCount()).toBe(0);
  });

  it('resolves immediately with connection lost error on mid-flight disconnect and ignores late ack', async () => {
    const mock = createMockSocket();
    const promise = emitWithAck(mock.socket, 'chat:send', { text: 'hi' });
    const cb = mock.getLastEmit()!.args[1] as (err: unknown, res?: unknown) => void;

    mock.triggerDisconnect();
    await expect(promise).resolves.toEqual({ ok: false, error: CONNECTION_LOST_ERROR });

    // Late ack after disconnect must not throw or alter settled promise
    expect(() => cb(null, { ok: true, data: undefined })).not.toThrow();
    expect(mock.listenerCount()).toBe(0);
  });

  it('catches synchronous emit failures cleanly', async () => {
    const off = vi.fn();
    const brokenSocket: AckCapableSocket = {
      connected: true,
      timeout: () => ({
        emit: () => {
          throw new Error('socket closed');
        },
      }),
      once: () => {},
      off,
    };

    const res = await emitWithAck(brokenSocket, 'room:start_game');
    expect(res).toEqual({ ok: false, error: CONNECTION_LOST_ERROR });
    expect(off).toHaveBeenCalledTimes(1);
  });
});
