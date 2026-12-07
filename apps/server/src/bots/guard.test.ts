import { describe, expect, it, vi } from 'vitest';
import { BotAiGuard } from './guard.js';

describe('BotAiGuard', () => {
  it('enforces per-room call caps and resets cleanly on clearRoom', async () => {
    const guard = new BotAiGuard({ maxCallsPerRoom: 2, maxCallsPerHour: 100 });
    const execute = vi.fn(async () => 'ok');
    const classifyError = () => ({ reason: 'unexpected_error' });

    const r1 = await guard.run({ roomId: 'room-1', timeoutMs: 1_000, execute, classifyError });
    const r2 = await guard.run({ roomId: 'room-1', timeoutMs: 1_000, execute, classifyError });
    const r3 = await guard.run({ roomId: 'room-1', timeoutMs: 1_000, execute, classifyError });
    const other = await guard.run({ roomId: 'room-2', timeoutMs: 1_000, execute, classifyError });

    expect(r1.ok).toBe(true);
    expect(r2.ok).toBe(true);
    expect(r3).toMatchObject({ ok: false, reason: 'room_cap' });
    expect(other.ok).toBe(true);
    expect(execute).toHaveBeenCalledTimes(3);
    expect(guard.getRoomCallCount('room-1')).toBe(2);

    guard.clearRoom('room-1');
    expect(guard.getRoomCallCount('room-1')).toBe(0);
  });

  it('enforces global rolling hourly budget across rooms without burning room quota', async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2026-06-01T00:00:00Z'));
      const guard = new BotAiGuard({ maxCallsPerRoom: 10, maxCallsPerHour: 2 });
      const execute = vi.fn(async () => 'ok');
      const classifyError = () => ({ reason: 'unexpected_error' });

      await guard.run({ roomId: 'a', timeoutMs: 1_000, execute, classifyError });
      await guard.run({ roomId: 'b', timeoutMs: 1_000, execute, classifyError });
      expect(guard.getGlobalHourlyCallCount()).toBe(2);

      const capped = await guard.run({ roomId: 'c', timeoutMs: 1_000, execute, classifyError });
      expect(capped).toMatchObject({ ok: false, reason: 'global_cap' });
      expect(guard.getRoomCallCount('c')).toBe(0);
      expect(execute).toHaveBeenCalledTimes(2);

      vi.advanceTimersByTime(3_600_001);
      expect(guard.getGlobalHourlyCallCount()).toBe(0);

      const resumed = await guard.run({ roomId: 'c', timeoutMs: 1_000, execute, classifyError });
      expect(resumed.ok).toBe(true);
      expect(execute).toHaveBeenCalledTimes(3);
    } finally {
      vi.useRealTimers();
    }
  });

  it('trips circuit breaker with exponential 429 backoff, Retry-After, and auth cooldown', async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2026-06-01T00:00:00Z'));
      const guard = new BotAiGuard({
        rateLimitBackoffMs: [60_000, 300_000, 1_800_000],
        authCooldownMs: 1_800_000,
      });

      const outcomes: Array<
        { ok: true } | { ok: false; reason: string; trip?: { kind: 'rate_limit'; retryAfterMs?: number } | { kind: 'auth_or_config' } }
      > = [
        { ok: false, reason: 'rate_limit', trip: { kind: 'rate_limit' } },
        { ok: false, reason: 'rate_limit', trip: { kind: 'rate_limit' } },
        { ok: false, reason: 'rate_limit', trip: { kind: 'rate_limit' } },
        { ok: true },
        { ok: false, reason: 'rate_limit', trip: { kind: 'rate_limit', retryAfterMs: 180_000 } },
        { ok: false, reason: 'gemini_http_401', trip: { kind: 'auth_or_config' } },
      ];

      let execCount = 0;
      const runOnce = (roomId: string) =>
        guard.run({
          roomId,
          timeoutMs: 5_000,
          execute: async () => {
            execCount += 1;
            const next = outcomes.shift()!;
            if (!next.ok) {
              throw next;
            }
            return 'ok';
          },
          classifyError: (err) => err as { reason: string; trip?: { kind: 'rate_limit'; retryAfterMs?: number } | { kind: 'auth_or_config' } },
        });

      await runOnce('r1');
      expect(execCount).toBe(1);
      expect(guard.isCircuitOpen()).toBe(true);

      // Blocked during 60s cooldown without consuming quota
      const blocked = await runOnce('r2');
      expect(blocked).toMatchObject({ ok: false, reason: 'circuit_open' });
      expect(guard.getRoomCallCount('r2')).toBe(0);

      vi.advanceTimersByTime(59_000);
      expect((await runOnce('r2')).ok).toBe(false);
      expect(execCount).toBe(1);

      // 2nd 429 -> 5m cooldown
      vi.advanceTimersByTime(1_000);
      await runOnce('r2');
      expect(execCount).toBe(2);
      vi.advanceTimersByTime(299_000);
      await runOnce('r2');
      expect(execCount).toBe(2);

      // 3rd 429 -> 30m cooldown
      vi.advanceTimersByTime(1_000);
      await runOnce('r2');
      expect(execCount).toBe(3);
      vi.advanceTimersByTime(1_799_000);
      await runOnce('r2');
      expect(execCount).toBe(3);

      // Success resets backoff ladder
      vi.advanceTimersByTime(1_000);
      const ok = await runOnce('r2');
      expect(ok.ok).toBe(true);
      expect(execCount).toBe(4);

      // Retry-After: 180s honored over 60s first step
      await runOnce('r2');
      expect(execCount).toBe(5);
      vi.advanceTimersByTime(179_000);
      await runOnce('r2');
      expect(execCount).toBe(5);

      // 401 -> 30m auth cooldown
      vi.advanceTimersByTime(1_000);
      const authErr = await runOnce('r2');
      expect(authErr).toMatchObject({ ok: false, reason: 'gemini_http_401' });
      expect(execCount).toBe(6);
      vi.advanceTimersByTime(1_799_000);
      await runOnce('r2');
      expect(execCount).toBe(6);
    } finally {
      vi.useRealTimers();
    }
  });

  it('caps concurrent in-flight calls and aborts/times out queued callers without burning quota', async () => {
    vi.useFakeTimers();
    try {
      let inFlight = 0;
      let peakInFlight = 0;
      const resolvers: Array<() => void> = [];
      const guard = new BotAiGuard({ maxConcurrent: 3, maxCallsPerRoom: 50 });

      const abortCtrl = new AbortController();
      const calls = Array.from({ length: 8 }, (_, idx) =>
        guard.run({
          roomId: 'room-burst',
          signal: idx === 5 ? abortCtrl.signal : undefined,
          timeoutMs: idx === 6 ? 25 : 5_000,
          execute: () => {
            inFlight += 1;
            peakInFlight = Math.max(peakInFlight, inFlight);
            return new Promise<string>((resolve) => {
              resolvers.push(() => {
                inFlight -= 1;
                resolve('ok');
              });
            });
          },
          classifyError: (_err, { callerSignal, timeoutSignal }) => ({
            reason: timeoutSignal.aborted && !callerSignal?.aborted ? 'timeout' : 'aborted',
          }),
        }),
      );

      await Promise.resolve();
      expect(inFlight).toBe(3);
      expect(peakInFlight).toBe(3);

      abortCtrl.abort();
      await vi.advanceTimersByTimeAsync(30);

      while (resolvers.length > 0) {
        const next = resolvers.shift()!;
        next();
        await Promise.resolve();
        await Promise.resolve();
      }

      const results = await Promise.all(calls);
      expect(peakInFlight).toBe(3);
      expect(results[5]).toMatchObject({ ok: false, reason: 'aborted' });
      expect(results[6]).toMatchObject({ ok: false, reason: 'timeout' });
      expect(guard.getRoomCallCount('room-burst')).toBe(6);
    } finally {
      vi.useRealTimers();
    }
  });
});
