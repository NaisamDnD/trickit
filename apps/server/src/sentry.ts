import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import * as Sentry from '@sentry/node';
import type { Express } from 'express';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const REPO_ROOT = resolve(__dirname, '..', '..', '..');

let initialized = false;
let enabled = false;

/**
 * Initialize Sentry on the server when SENTRY_DSN is set.
 * Complete no-op when SENTRY_DSN is unset or empty.
 */
export function initSentry(): boolean {
  if (initialized) {
    return enabled;
  }
  initialized = true;

  // Load .env files (without overriding existing process.env) so local dev
  // SENTRY_DSN works even though initSentry() runs before config.ts is imported.
  dotenv.config({ path: resolve(REPO_ROOT, '.env') });
  dotenv.config({ path: resolve(__dirname, '..', '.env') });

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

export function isSentryEnabled(): boolean {
  return enabled;
}

export function setupSentryExpressErrorHandler(app: Express): void {
  if (!enabled) {
    return;
  }
  Sentry.setupExpressErrorHandler(app);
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
