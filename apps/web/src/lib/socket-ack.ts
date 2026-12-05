'use client';

import type { AckResponse } from '@lick-it/shared';

export const ACK_TIMEOUT_MS = 10_000;
export const CONNECTION_LOST_ERROR = 'Connection lost, please try again';

export interface AckCapableSocket {
  connected: boolean;
  timeout: (ms: number) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    emit: (...args: any[]) => unknown;
  };
  once: (event: 'disconnect', listener: () => void) => unknown;
  off: (event: 'disconnect', listener: () => void) => unknown;
}

/**
 * Sends a Socket.IO event with a bounded ack timeout and immediate disconnect
 * rejection so callers never hang indefinitely and busy UI flags always clear.
 */
export function emitWithAck<T = void>(
  socket: AckCapableSocket | null | undefined,
  event: string,
  payload?: unknown,
  timeoutMs: number = ACK_TIMEOUT_MS,
): Promise<AckResponse<T>> {
  if (!socket || !socket.connected) {
    return Promise.resolve({ ok: false, error: CONNECTION_LOST_ERROR });
  }

  return new Promise<AckResponse<T>>((resolve) => {
    let settled = false;

    const finish = (res: AckResponse<T>) => {
      if (settled) return;
      settled = true;
      socket.off('disconnect', onDisconnect);
      resolve(res);
    };

    const onDisconnect = () => {
      finish({ ok: false, error: CONNECTION_LOST_ERROR });
    };

    socket.once('disconnect', onDisconnect);

    const handleAck = (err: unknown, res?: AckResponse<T>) => {
      if (err) {
        finish({ ok: false, error: CONNECTION_LOST_ERROR });
        return;
      }
      if (res === undefined) {
        finish({ ok: true, data: undefined as T });
        return;
      }
      finish(res);
    };

    try {
      const timed = socket.timeout(timeoutMs);
      if (payload === undefined) {
        timed.emit(event, handleAck);
      } else {
        timed.emit(event, payload, handleAck);
      }
    } catch {
      finish({ ok: false, error: CONNECTION_LOST_ERROR });
    }
  });
}
