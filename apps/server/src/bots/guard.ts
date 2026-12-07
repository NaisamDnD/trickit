import { systemClock, type ServerClock } from '../clock.js';
import {
  DEFAULT_BOT_AI_MAX_CALLS_PER_HOUR,
  DEFAULT_BOT_AI_MAX_CALLS_PER_ROOM,
  DEFAULT_BOT_AI_MAX_CONCURRENT,
} from './defaults.js';
import type { CircuitTrip, ProviderErrorClassification } from './providers/types.js';
import { createTimeoutAbortSignal } from './providers/utils.js';

const DEFAULT_GLOBAL_BUDGET_WINDOW_MS = 3_600_000;
const DEFAULT_CIRCUIT_RATE_LIMIT_BACKOFF_MS = [60_000, 300_000, 1_800_000] as const;
const DEFAULT_CIRCUIT_AUTH_COOLDOWN_MS = 1_800_000;
const DEFAULT_CIRCUIT_MAX_RETRY_AFTER_MS = 3_600_000;

export class ConcurrencySemaphore {
  private inFlight = 0;
  private readonly waiters: Array<() => void> = [];

  constructor(private readonly maxConcurrent: number) {}

  public async acquire(signal: AbortSignal): Promise<() => void> {
    if (signal.aborted) {
      throw signal.reason ?? new DOMException('Aborted', 'AbortError');
    }
    if (this.inFlight < this.maxConcurrent) {
      this.inFlight += 1;
      return this.createRelease();
    }
    await new Promise<void>((resolve, reject) => {
      const onGrant = () => {
        signal.removeEventListener('abort', onAbort);
        resolve();
      };
      const onAbort = () => {
        const idx = this.waiters.indexOf(onGrant);
        if (idx !== -1) {
          this.waiters.splice(idx, 1);
        }
        reject(signal.reason ?? new DOMException('Aborted', 'AbortError'));
      };
      signal.addEventListener('abort', onAbort, { once: true });
      this.waiters.push(onGrant);
    });
    return this.createRelease();
  }

  private createRelease(): () => void {
    let released = false;
    return () => {
      if (released) {
        return;
      }
      released = true;
      const next = this.waiters.shift();
      if (next) {
        // Transfer the in-flight slot atomically to the next queued caller
        next();
      } else {
        this.inFlight = Math.max(0, this.inFlight - 1);
      }
    };
  }
}

export interface BotAiGuardOptions {
  maxCallsPerRoom?: number;
  maxCallsPerHour?: number;
  maxConcurrent?: number;
  globalWindowMs?: number;
  rateLimitBackoffMs?: readonly number[];
  authCooldownMs?: number;
  maxRetryAfterMs?: number;
  clock?: ServerClock;
}

export type GuardResult<T> =
  | { ok: true; value: T; elapsedMs: number }
  | { ok: false; reason: string; elapsedMs: number };

export class BotAiGuard {
  private readonly maxCallsPerRoom: number;
  private readonly maxCallsPerHour: number;
  private readonly globalWindowMs: number;
  private readonly rateLimitBackoffMs: readonly number[];
  private readonly authCooldownMs: number;
  private readonly maxRetryAfterMs: number;
  private readonly clock: ServerClock;
  private readonly semaphore: ConcurrencySemaphore;
  private readonly aiCallsByRoom = new Map<string, number>();
  private readonly recentGlobalCallTimestamps: number[] = [];
  private circuitOpenUntil = 0;
  private consecutiveRateLimits = 0;

  constructor(options: BotAiGuardOptions = {}) {
    this.maxCallsPerRoom = Math.max(
      0,
      options.maxCallsPerRoom ?? DEFAULT_BOT_AI_MAX_CALLS_PER_ROOM,
    );
    this.maxCallsPerHour = Math.max(
      0,
      options.maxCallsPerHour ?? DEFAULT_BOT_AI_MAX_CALLS_PER_HOUR,
    );
    this.globalWindowMs = Math.max(1, options.globalWindowMs ?? DEFAULT_GLOBAL_BUDGET_WINDOW_MS);
    this.rateLimitBackoffMs =
      options.rateLimitBackoffMs && options.rateLimitBackoffMs.length > 0
        ? options.rateLimitBackoffMs
        : DEFAULT_CIRCUIT_RATE_LIMIT_BACKOFF_MS;
    this.authCooldownMs = Math.max(0, options.authCooldownMs ?? DEFAULT_CIRCUIT_AUTH_COOLDOWN_MS);
    this.maxRetryAfterMs = Math.max(0, options.maxRetryAfterMs ?? DEFAULT_CIRCUIT_MAX_RETRY_AFTER_MS);
    this.clock = options.clock ?? systemClock;
    this.semaphore = new ConcurrencySemaphore(
      Math.max(1, options.maxConcurrent ?? DEFAULT_BOT_AI_MAX_CONCURRENT),
    );
  }

  public getRoomCallCount(roomId: string): number {
    return this.aiCallsByRoom.get(roomId) ?? 0;
  }

  public getGlobalHourlyCallCount(): number {
    this.pruneGlobalBudget(this.clock.now());
    return this.recentGlobalCallTimestamps.length;
  }

  public isCircuitOpen(): boolean {
    return this.clock.now() < this.circuitOpenUntil;
  }

  public clearRoom(roomId: string): void {
    this.aiCallsByRoom.delete(roomId);
  }

  private pruneGlobalBudget(now: number): void {
    const cutoff = now - this.globalWindowMs;
    let firstValid = 0;
    while (
      firstValid < this.recentGlobalCallTimestamps.length &&
      this.recentGlobalCallTimestamps[firstValid]! <= cutoff
    ) {
      firstValid += 1;
    }
    if (firstValid > 0) {
      this.recentGlobalCallTimestamps.splice(0, firstValid);
    }
  }

  private checkQuota(roomId: string | undefined, now: number): 'ok' | 'global_cap' | 'room_cap' {
    this.pruneGlobalBudget(now);
    if (this.recentGlobalCallTimestamps.length >= this.maxCallsPerHour) {
      return 'global_cap';
    }
    if (roomId) {
      const used = this.aiCallsByRoom.get(roomId) ?? 0;
      if (used >= this.maxCallsPerRoom) {
        return 'room_cap';
      }
    } else if (this.maxCallsPerRoom <= 0) {
      return 'room_cap';
    }
    return 'ok';
  }

  private consumeQuota(roomId: string | undefined, now: number): void {
    this.recentGlobalCallTimestamps.push(now);
    if (roomId) {
      this.aiCallsByRoom.set(roomId, (this.aiCallsByRoom.get(roomId) ?? 0) + 1);
    }
  }

  private tripCircuit(trip: CircuitTrip, now: number): void {
    if (trip.kind === 'rate_limit') {
      const idx = Math.min(this.consecutiveRateLimits, this.rateLimitBackoffMs.length - 1);
      const stepMs = this.rateLimitBackoffMs[idx]!;
      this.consecutiveRateLimits += 1;
      const retryAfterMs =
        trip.retryAfterMs !== undefined
          ? Math.min(trip.retryAfterMs, this.maxRetryAfterMs)
          : 0;
      const cooldownMs = Math.max(stepMs, retryAfterMs);
      this.circuitOpenUntil = Math.max(this.circuitOpenUntil, now + cooldownMs);
      return;
    }
    this.circuitOpenUntil = Math.max(this.circuitOpenUntil, now + this.authCooldownMs);
  }

  public async run<T>(args: {
    roomId?: string;
    signal?: AbortSignal;
    timeoutMs: number;
    execute: (ctx: { signal: AbortSignal; remainingTimeoutMs: number }) => Promise<T>;
    classifyError: (
      err: unknown,
      ctx: { callerSignal?: AbortSignal; timeoutSignal: AbortSignal },
    ) => ProviderErrorClassification;
  }): Promise<GuardResult<T>> {
    const now = this.clock.now();
    if (now < this.circuitOpenUntil) {
      return { ok: false, reason: 'circuit_open', elapsedMs: 0 };
    }
    const preQuota = this.checkQuota(args.roomId, now);
    if (preQuota !== 'ok') {
      return { ok: false, reason: preQuota, elapsedMs: 0 };
    }

    const startedAt = now;
    const requestTimeout = Math.max(1, args.timeoutMs);
    const timeout = createTimeoutAbortSignal(requestTimeout, this.clock);
    const combinedSignal = args.signal
      ? AbortSignal.any([timeout.signal, args.signal])
      : timeout.signal;

    let release: (() => void) | null = null;
    try {
      release = await this.semaphore.acquire(combinedSignal);

      const postAcquireNow = this.clock.now();
      if (postAcquireNow < this.circuitOpenUntil) {
        return { ok: false, reason: 'circuit_open', elapsedMs: postAcquireNow - startedAt };
      }

      const remainingTimeoutMs = requestTimeout - (postAcquireNow - startedAt);
      if (remainingTimeoutMs <= 0 || combinedSignal.aborted) {
        return {
          ok: false,
          reason: args.signal?.aborted ? 'aborted' : 'timeout',
          elapsedMs: postAcquireNow - startedAt,
        };
      }

      const postQuota = this.checkQuota(args.roomId, postAcquireNow);
      if (postQuota !== 'ok') {
        return { ok: false, reason: postQuota, elapsedMs: postAcquireNow - startedAt };
      }
      this.consumeQuota(args.roomId, postAcquireNow);

      const value = await args.execute({ signal: combinedSignal, remainingTimeoutMs });
      this.consecutiveRateLimits = 0;
      return { ok: true, value, elapsedMs: this.clock.now() - startedAt };
    } catch (err) {
      const errNow = this.clock.now();
      const classified = args.classifyError(err, {
        callerSignal: args.signal,
        timeoutSignal: timeout.signal,
      });
      if (classified.trip) {
        this.tripCircuit(classified.trip, errNow);
      }
      return {
        ok: false,
        reason: classified.reason,
        elapsedMs: errNow - startedAt,
      };
    } finally {
      timeout.clear();
      release?.();
    }
  }
}
