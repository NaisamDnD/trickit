import { createHash, timingSafeEqual } from 'node:crypto';
import type { IncomingHttpHeaders } from 'node:http';
import type { NextFunction, Request, Response } from 'express';
import {
  RATE_LIMIT_RULES,
  type RateLimitRule,
  type SlidingWindowRateLimiter,
} from './rate-limiter.js';

/**
 * Constant-time token comparison that hashes both sides first so secret length is not leaked.
 */
export function timingSafeTokenMatch(expected: string, provided: string): boolean {
  const expectedHash = createHash('sha256').update(expected, 'utf8').digest();
  const providedHash = createHash('sha256').update(provided, 'utf8').digest();
  return timingSafeEqual(expectedHash, providedHash);
}

/**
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

interface SocketLike {
  id: string;
  handshake: {
    headers: IncomingHttpHeaders | Record<string, string | string[] | undefined>;
    address?: string;
  };
}

const socketClientIps = new WeakMap<object, string>();

export function setSocketClientIp(socket: object, ip: string): void {
  socketClientIps.set(socket, ip);
}

export function getSocketClientIp(socket: SocketLike): string {
  const cached = socketClientIps.get(socket);
  if (cached !== undefined) {
    return cached;
  }
  const ip = getClientIpFromHeaders(
    socket.handshake.headers,
    socket.handshake.address,
    socket.id,
  );
  socketClientIps.set(socket, ip);
  return ip;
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
