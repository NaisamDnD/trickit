import type { NextFunction, Request, Response } from 'express';

export interface RateLimitRule {
  limit: number;
  windowMs: number;
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterMs: number;
}

export const RATE_LIMIT_RULES = {
  httpApi: { limit: 120, windowMs: 60_000 },
  roomCreate: { limit: 10, windowMs: 60_000 },
  roomJoin: { limit: 30, windowMs: 60_000 },
  chat: { limit: 12, windowMs: 10_000 },
  gameAction: { limit: 40, windowMs: 10_000 },
  botManage: { limit: 20, windowMs: 10_000 },
} as const satisfies Record<string, RateLimitRule>;

/**
 * Sliding-window in-memory rate limiter suitable for HTTP endpoints and Socket.IO events.
 */
export class SlidingWindowRateLimiter {
  private readonly buckets = new Map<string, number[]>();

  consume(
    key: string,
    limit: number,
    windowMs: number,
    now: number = Date.now(),
  ): RateLimitResult {
    const cutoff = now - windowMs;
    const existing = this.buckets.get(key) ?? [];

    // Drop timestamps outside the sliding window
    let firstValidIdx = 0;
    while (firstValidIdx < existing.length && existing[firstValidIdx]! <= cutoff) {
      firstValidIdx += 1;
    }
    const active = firstValidIdx > 0 ? existing.slice(firstValidIdx) : existing;

    if (active.length >= limit) {
      const oldest = active[0] ?? now;
      const retryAfterMs = Math.max(1, oldest + windowMs - now);
      this.buckets.set(key, active);
      return {
        allowed: false,
        remaining: 0,
        retryAfterMs,
      };
    }

    active.push(now);
    this.buckets.set(key, active);

    return {
      allowed: true,
      remaining: Math.max(0, limit - active.length),
      retryAfterMs: 0,
    };
  }

  /**
   * Prunes stale buckets to prevent unbounded memory growth.
   */
  cleanup(maxWindowMs = 60_000, now: number = Date.now()): void {
    const cutoff = now - maxWindowMs;
    for (const [key, timestamps] of this.buckets.entries()) {
      const latest = timestamps[timestamps.length - 1];
      if (latest === undefined || latest <= cutoff) {
        this.buckets.delete(key);
      }
    }
  }

  reset(key?: string): void {
    if (key !== undefined) {
      this.buckets.delete(key);
    } else {
      this.buckets.clear();
    }
  }
}

export function createHttpRateLimitMiddleware(
  limiter: SlidingWindowRateLimiter,
  rule: RateLimitRule = RATE_LIMIT_RULES.httpApi,
) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const result = limiter.consume(`http:${ip}`, rule.limit, rule.windowMs);

    res.setHeader('X-RateLimit-Limit', String(rule.limit));
    res.setHeader('X-RateLimit-Remaining', String(result.remaining));

    if (!result.allowed) {
      res.setHeader('Retry-After', String(Math.ceil(result.retryAfterMs / 1000)));
      res.status(429).json({
        error: 'Too many requests. Please slow down.',
        code: 'RATE_LIMITED',
      });
      return;
    }

    next();
  };
}
