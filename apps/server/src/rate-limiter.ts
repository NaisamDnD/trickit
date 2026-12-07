import { systemClock, type ServerClock } from './clock.js';

export interface RateLimitRule {
  limit: number;
  windowMs: number;
}

interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterMs: number;
}

const DEFAULT_MAX_RATE_LIMIT_BUCKETS = 10_000;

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

interface RateLimitBucket {
  timestamps: number[];
  windowMs: number;
}

export class SlidingWindowRateLimiter {
  private readonly buckets = new Map<string, RateLimitBucket>();
  private readonly maxBuckets: number;
  private readonly clock: Pick<ServerClock, 'now'>;

  constructor(
    maxBuckets: number = DEFAULT_MAX_RATE_LIMIT_BUCKETS,
    clock: Pick<ServerClock, 'now'> = systemClock,
  ) {
    this.maxBuckets = Math.max(1, Math.floor(maxBuckets));
    this.clock = clock;
  }

  consume(
    key: string,
    limit: number,
    windowMs: number,
    now: number = this.clock.now(),
  ): RateLimitResult {
    const cutoff = now - windowMs;
    const existing = this.buckets.get(key);
    const timestamps = existing?.timestamps ?? [];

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

  isLimited(
    key: string,
    limit: number,
    windowMs: number,
    now: number = this.clock.now(),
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

  cleanup(maxWindowMs?: number, now: number = this.clock.now()): void {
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

  private setBucket(key: string, bucket: RateLimitBucket): void {
    // Re-insert to maintain LRU eviction order when maxBuckets is reached.
    this.buckets.delete(key);
    this.buckets.set(key, bucket);
  }
}
