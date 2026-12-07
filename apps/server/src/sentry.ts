import * as Sentry from '@sentry/node';
import { loadEnv } from './env.js';

let initialized = false;
let enabled = false;

export function initSentry(): boolean {
  if (initialized) {
    return enabled;
  }
  initialized = true;

  loadEnv();

  const dsn = process.env.SENTRY_DSN?.trim();
  if (!dsn) {
    return false;
  }

  Sentry.init({
    dsn,
    environment:
      process.env.SENTRY_ENVIRONMENT?.trim() || process.env.NODE_ENV?.trim() || 'development',
    tracesSampleRate: 0.1,
  });

  enabled = true;
  return true;
}

export function captureServerException(err: unknown): void {
  if (!enabled) {
    return;
  }
  Sentry.captureException(err);
}

export async function flushSentry(timeoutMs = 2_000): Promise<void> {
  if (!enabled) {
    return;
  }
  await Sentry.flush(timeoutMs);
}
