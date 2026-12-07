import { io as ioClient, type Socket } from 'socket.io-client';
import type { z } from 'zod';
import type {
  AckResponse,
  ClientToServerEvents,
  SanitizedGameState,
  ServerToClientEvents,
} from '@trickit/shared';
import type { BotAiProvider } from './bot-brain.js';
import type { CardDescription, CardDescriptionsCatalog } from './cards.js';
import type { ServerClock, TimerHandle } from './clock.js';
import type { TypedIO } from './room-manager.js';

export type ClientSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

interface ScheduledTimer {
  id: number;
  at: number;
  intervalMs?: number;
  fn: () => void;
}

export class ManualClock implements ServerClock {
  private currentTime: number;
  private nextId = 1;
  private readonly timers = new Map<number, ScheduledTimer>();

  constructor(initialTime = 1_700_000_000_000) {
    this.currentTime = initialTime;
  }

  public now(): number {
    return this.currentTime;
  }

  public setTimeout(fn: () => void, ms: number): TimerHandle {
    const id = this.nextId++;
    const delay = Math.max(0, ms);
    this.timers.set(id, { id, at: this.currentTime + delay, fn });
    return { _id: id } as unknown as TimerHandle;
  }

  public clearTimeout(handle: TimerHandle): void {
    const id = (handle as unknown as { _id?: number })?._id;
    if (id !== undefined) {
      this.timers.delete(id);
    }
  }

  public setInterval(fn: () => void, ms: number): TimerHandle {
    const id = this.nextId++;
    const intervalMs = Math.max(1, ms);
    this.timers.set(id, { id, at: this.currentTime + intervalMs, intervalMs, fn });
    return { _id: id } as unknown as TimerHandle;
  }

  public clearInterval(handle: TimerHandle): void {
    this.clearTimeout(handle);
  }

  public async flushMicrotasks(turns = 6): Promise<void> {
    for (let i = 0; i < turns; i += 1) {
      await Promise.resolve();
    }
  }

  public async advance(ms: number): Promise<void> {
    const target = this.currentTime + Math.max(0, ms);
    while (true) {
      await this.flushMicrotasks();
      let earliest: ScheduledTimer | undefined;
      for (const timer of this.timers.values()) {
        if (
          timer.at <= target &&
          (!earliest || timer.at < earliest.at || (timer.at === earliest.at && timer.id < earliest.id))
        ) {
          earliest = timer;
        }
      }
      if (!earliest) {
        break;
      }
      this.currentTime = earliest.at;
      if (earliest.intervalMs !== undefined) {
        earliest.at = this.currentTime + earliest.intervalMs;
      } else {
        this.timers.delete(earliest.id);
      }
      earliest.fn();
    }
    this.currentTime = target;
    await this.flushMicrotasks();
  }
}

export function connectClient(
  url: string,
  opts: Parameters<typeof ioClient>[1] = {},
): Promise<ClientSocket> {
  return new Promise((resolve, reject) => {
    const socket: ClientSocket = ioClient(url, {
      transports: ['websocket'],
      forceNew: true,
      reconnection: false,
      ...opts,
    });
    const onConnect = () => {
      socket.off('connect_error', onError);
      resolve(socket);
    };
    const onError = (err: Error) => {
      socket.off('connect', onConnect);
      reject(err);
    };
    socket.once('connect', onConnect);
    socket.once('connect_error', onError);
  });
}

export function emitWithAck<T>(
  emitFn: (ack: (res: AckResponse<T>) => void) => void,
): Promise<AckResponse<T>> {
  return new Promise((resolve) => emitFn(resolve));
}

export function waitForState(
  socket: ClientSocket,
  predicate: (state: SanitizedGameState) => boolean,
  timeoutMs = 5_000,
): Promise<SanitizedGameState> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off('game:state', handler);
      reject(new Error(`Timed out waiting for matching game:state after ${timeoutMs}ms`));
    }, timeoutMs);

    const handler = (state: SanitizedGameState) => {
      if (predicate(state)) {
        clearTimeout(timer);
        socket.off('game:state', handler);
        resolve(state);
      }
    };

    socket.on('game:state', handler);
  });
}

/** Waits for the server side of a socket disconnect to propagate over loopback TCP. */
export function disconnectAndWait(socket: ClientSocket, io: TypedIO): Promise<void> {
  const serverSocket = socket.id ? io.sockets.sockets.get(socket.id) : undefined;
  if (!serverSocket) {
    socket.disconnect();
    return Promise.resolve();
  }
  return new Promise<void>((resolve) => {
    serverSocket.once('disconnect', () => resolve());
    socket.disconnect();
  });
}

export function buildSyntheticDescriptions(cardIds: readonly string[]): CardDescriptionsCatalog {
  const out: Record<string, CardDescription> = {};
  for (const id of cardIds) {
    out[id] = {
      description: `Painted dreamscape for ${id} beneath a lantern moon.`,
      mood: 'quiet wonder',
      keywords: ['lantern', 'moon', id],
      themes: ['nostalgia', 'voyage'],
    };
  }
  return out;
}

export interface RecordedProviderCall {
  prompt: string;
  signal: AbortSignal;
  timeoutMs: number;
}

export function createMockBotProvider(options: {
  onCall?: (call: RecordedProviderCall) => void;
  hangOnDecoy?: boolean;
  cluePrefix?: string;
} = {}): { provider: BotAiProvider; calls: RecordedProviderCall[] } {
  const calls: RecordedProviderCall[] = [];
  let clueSeq = 0;

  const provider: BotAiProvider = {
    modelName: 'test-mock-ai',
    complete: async <T>(
      prompt: { system: string; user: string; effort: 'low' | 'medium' },
      _schema: z.ZodType<T>,
      ctx: { signal: AbortSignal; timeoutMs: number },
    ) => {
      const text = prompt.user;
      const record: RecordedProviderCall = { prompt: text, signal: ctx.signal, timeoutMs: ctx.timeoutMs };
      calls.push(record);
      options.onCall?.(record);

      if (options.hangOnDecoy && text.includes('CHOOSE DECOY')) {
        return new Promise<never>((_resolve, reject) => {
          if (ctx.signal.aborted) {
            reject(ctx.signal.reason ?? new Error('aborted'));
            return;
          }
          ctx.signal.addEventListener('abort', () => {
            reject(ctx.signal.reason ?? new Error('aborted by deadline'));
          });
        });
      }

      const matches = [...text.matchAll(/- (\d+):/g)].map((m) => m[1]!);
      if (text.includes('CHOOSE DECOY')) {
        return { kind: 'ok', data: { cardIds: matches.slice(0, 2) } as T };
      }
      if (text.includes('VOTE FOR')) {
        return { kind: 'ok', data: { cardId: matches[0]! } as T };
      }
      clueSeq += 1;
      return {
        kind: 'ok',
        data: { cardId: matches[0]!, clue: `${options.cluePrefix ?? 'Mocked clue'} ${clueSeq}` } as T,
      };
    },
    classifyError: (err, { callerSignal, timeoutSignal }) => {
      if (callerSignal?.aborted) {
        return { reason: 'aborted' };
      }
      if (timeoutSignal?.aborted) {
        return { reason: 'timeout' };
      }
      return { reason: err instanceof Error ? err.name : 'error' };
    },
  };

  return { provider, calls };
}
