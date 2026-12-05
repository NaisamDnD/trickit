import { createHash, timingSafeEqual } from 'node:crypto';
import type { IncomingHttpHeaders } from 'node:http';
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

export const DEFAULT_MAX_RATE_LIMIT_BUCKETS = 10_000;

export const RATE_LIMIT_RULES = {
  httpApi: { limit: 120, windowMs: 60_000 },
  socketConnect: { limit: 60, windowMs: 60_000 },
  roomCreate: { limit: 10, windowMs: 60_000 },
  roomJoin: { limit: 30, windowMs: 60_000 },
  roomLeave: { limit: 20, windowMs: 10_000 },
  roomListPublic: { limit: 30, windowMs: 10_000 },
  chat: { limit: 12, windowMs: 10_000 },
  chatIp: { limit: 60, windowMs: 10_000 },
  gameAction: { limit: 40, windowMs: 10_000 },
  gameActionIp: { limit: 200, windowMs: 10_000 },
  botManage: { limit: 20, windowMs: 10_000 },
  botManageIp: { limit: 60, windowMs: 10_000 },
  viewKeyFailed: { limit: 10, windowMs: 60_000 },
} as const satisfies Record<string, RateLimitRule>;

/**
 * Constant-time token comparison that hashes both sides first so secret length is not leaked.
 */
export function timingSafeTokenMatch(expected: string, provided: string): boolean {
  const expectedHash = createHash('sha256').update(expected, 'utf8').digest();
  const providedHash = createHash('sha256').update(provided, 'utf8').digest();
  return timingSafeEqual(expectedHash, providedHash);
}

/**
 * Resolves the real client IP consistently across HTTP requests and Socket.IO handshakes.
 * Render sits behind Cloudflare (which overwrites cf-connecting-ip); X-Forwarded-For's first entry
 * is client-controlled, so only the last proxy-appended hop is trusted.
 */
export function getClientIpFromHeaders(
  headers: IncomingHttpHeaders | Record<string, string | string[] | undefined>,
  remoteAddress?: string | null,
  fallback = 'unknown',
): string {
  const cfRaw = headers['cf-connecting-ip'];
  const cfIp = Array.isArray(cfRaw) ? cfRaw[0] : cfRaw;
  if (typeof cfIp === 'string' && cfIp.trim()) {
    return cfIp.trim();
  }

  const fwdRaw = headers['x-forwarded-for'];
  const forwarded = Array.isArray(fwdRaw) ? fwdRaw.at(-1) : fwdRaw;
  if (typeof forwarded === 'string' && forwarded.trim()) {
    const parts = forwarded
      .split(',')
      .map((part) => part.trim())
      .filter((part) => part.length > 0);
    const lastHop = parts.at(-1);
    if (lastHop) {
      return lastHop;
    }
  }

  if (typeof remoteAddress === 'string' && remoteAddress.trim()) {
    return remoteAddress.trim();
  }

  return fallback;
}

interface RateLimitBucket {
  timestamps: number[];
  windowMs: number;
}

/**
 * Sliding-window in-memory rate limiter with bounded bucket count for HTTP and Socket.IO.
 */
export class SlidingWindowRateLimiter {
  private readonly buckets = new Map<string, RateLimitBucket>();
  private readonly maxBuckets: number;

  constructor(maxBuckets: number = DEFAULT_MAX_RATE_LIMIT_BUCKETS) {
    this.maxBuckets = Math.max(1, Math.floor(maxBuckets));
  }

  consume(
    key: string,
    limit: number,
    windowMs: number,
    now: number = Date.now(),
  ): RateLimitResult {
    const cutoff = now - windowMs;
    const existing = this.buckets.get(key);
    const timestamps = existing?.timestamps ?? [];

    // Drop timestamps outside the sliding window
    let firstValidIdx = 0;
    while (firstValidIdx < timestamps.length && timestamps[firstValidIdx]! <= cutoff) {
      firstValidIdx += 1;
    }
    const active = firstValidIdx > 0 ? timestamps.slice(firstValidIdx) : timestamps;

    if (!existing && this.buckets.size >= this.maxBuckets) {
      this.cleanup(undefined, now);
      while (this.buckets.size >= this.maxBuckets) {
        const oldestKey = this.buckets.keys().next().value;
        if (oldestKey === undefined) {
          break;
        }
        this.buckets.delete(oldestKey);
      }
    }

    if (active.length >= limit) {
      const oldest = active[0] ?? now;
      const retryAfterMs = Math.max(1, oldest + windowMs - now);
      this.setBucket(key, { timestamps: active, windowMs });
      return {
        allowed: false,
        remaining: 0,
        retryAfterMs,
      };
    }

    active.push(now);
    this.setBucket(key, { timestamps: active, windowMs });

    return {
      allowed: true,
      remaining: Math.max(0, limit - active.length),
      retryAfterMs: 0,
    };
  }

  /**
   * Read-only check for whether a bucket is currently at or over its limit without consuming a slot.
   */
  isLimited(
    key: string,
    limit: number,
    windowMs: number,
    now: number = Date.now(),
  ): boolean {
    const existing = this.buckets.get(key);
    if (!existing) {
      return false;
    }
    const cutoff = now - windowMs;
    let firstValidIdx = 0;
    while (
      firstValidIdx < existing.timestamps.length &&
      existing.timestamps[firstValidIdx]! <= cutoff
    ) {
      firstValidIdx += 1;
    }
    const activeCount = existing.timestamps.length - firstValidIdx;
    if (activeCount === 0) {
      this.buckets.delete(key);
      return false;
    }
    if (firstValidIdx > 0) {
      existing.timestamps = existing.timestamps.slice(firstValidIdx);
    }
    return activeCount >= limit;
  }

  /**
   * Prunes stale buckets to prevent unbounded memory growth.
   */
  cleanup(maxWindowMs?: number, now: number = Date.now()): void {
    for (const [key, bucket] of this.buckets.entries()) {
      const windowToUse = maxWindowMs ?? bucket.windowMs;
      const cutoff = now - windowToUse;
      const latest = bucket.timestamps[bucket.timestamps.length - 1];
      if (latest === undefined || latest <= cutoff) {
        this.buckets.delete(key);
      }
    }
  }

  getBucketCount(): number {
    return this.buckets.size;
  }

  reset(key?: string): void {
    if (key !== undefined) {
      this.buckets.delete(key);
    } else {
      this.buckets.clear();
    }
  }

  private setBucket(key: string, bucket: RateLimitBucket): void {
    // Re-insert to maintain LRU eviction order when maxBuckets is reached.
    this.buckets.delete(key);
    this.buckets.set(key, bucket);
  }
}

export function createHttpRateLimitMiddleware(
  limiter: SlidingWindowRateLimiter,
  rule: RateLimitRule = RATE_LIMIT_RULES.httpApi,
) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const ip = getClientIpFromHeaders(
      req.headers,
      req.socket.remoteAddress || req.ip,
      'unknown',
    );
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
