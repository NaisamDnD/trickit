import { existsSync } from 'node:fs';
import { dirname, isAbsolute, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// Repo root is three levels above apps/server/src (or dist)
const REPO_ROOT = resolve(__dirname, '..', '..', '..');

// Load .env from repo root first, then apps/server/.env if present (without overriding existing process.env)
dotenv.config({ path: resolve(REPO_ROOT, '.env') });
dotenv.config({ path: resolve(__dirname, '..', '.env') });

export interface ServerConfig {
  port: number;
  nodeEnv: string;
  corsOrigins: string[];
  opsAdminToken?: string;
  cardManifestPath: string;
  reconnectGraceMs: number;
  inactiveRoomTtlMs: number;
  turnAfkTimeoutMs: number;
  cardRevealDelayMs: number;
  botDelayMinMs: number;
  botDelayMaxMs: number;
  cleanupIntervalMs: number;
  supabaseUrl?: string;
  supabaseServiceRoleKey?: string;
}

function parseIntEnv(value: string | undefined, fallback: number, min = 0): number {
  if (!value) {
    return fallback;
  }
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed) || parsed < min) {
    return fallback;
  }
  return parsed;
}

function parseCorsOrigins(raw: string | undefined): string[] {
  const source = raw?.trim() || 'http://localhost:3000';
  return source
    .split(',')
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0);
}

function parseOptionalString(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : undefined;
}

export function resolveCardManifestPath(rawPath?: string): string {
  const candidates: string[] = [];

  if (rawPath && rawPath.trim().length > 0) {
    const trimmed = rawPath.trim();
    if (isAbsolute(trimmed)) {
      candidates.push(trimmed);
    } else {
      candidates.push(resolve(process.cwd(), trimmed));
      candidates.push(resolve(__dirname, '..', trimmed));
      candidates.push(resolve(REPO_ROOT, trimmed));
    }
  }

  candidates.push(resolve(REPO_ROOT, 'assets', 'cards', 'manifest.json'));
  candidates.push(resolve(process.cwd(), 'assets', 'cards', 'manifest.json'));

  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      return candidate;
    }
  }

  // Return default repo root path so error message is informative
  return candidates[0] ?? resolve(REPO_ROOT, 'assets', 'cards', 'manifest.json');
}

export function loadConfig(overrides: Partial<ServerConfig> = {}): ServerConfig {
  const base: ServerConfig = {
    port: parseIntEnv(process.env.PORT, 4000, 0),
    nodeEnv: process.env.NODE_ENV?.trim() || 'development',
    corsOrigins: parseCorsOrigins(process.env.CORS_ORIGIN),
    opsAdminToken: parseOptionalString(process.env.OPS_ADMIN_TOKEN),
    cardManifestPath: resolveCardManifestPath(process.env.CARD_MANIFEST_PATH),
    reconnectGraceMs: parseIntEnv(process.env.RECONNECT_GRACE_MS, 90_000, 50),
    inactiveRoomTtlMs: parseIntEnv(process.env.INACTIVE_ROOM_TTL_MS, 1_800_000, 1_000),
    turnAfkTimeoutMs: parseIntEnv(process.env.TURN_AFK_TIMEOUT_MS, 120_000, 50),
    cardRevealDelayMs: parseIntEnv(process.env.CARD_REVEAL_DELAY_MS, 2_500, 0),
    botDelayMinMs: parseIntEnv(process.env.BOT_DELAY_MIN_MS, 1_500, 0),
    botDelayMaxMs: parseIntEnv(process.env.BOT_DELAY_MAX_MS, 4_000, 0),
    cleanupIntervalMs: parseIntEnv(process.env.CLEANUP_INTERVAL_MS, 60_000, 1_000),
    supabaseUrl: parseOptionalString(process.env.SUPABASE_URL),
    supabaseServiceRoleKey: parseOptionalString(process.env.SUPABASE_SERVICE_ROLE_KEY),
  };

  const merged = {
    ...base,
    ...overrides,
    cardManifestPath: overrides.cardManifestPath
      ? resolveCardManifestPath(overrides.cardManifestPath)
      : base.cardManifestPath,
  };
  merged.botDelayMinMs = Math.max(0, merged.botDelayMinMs);
  merged.botDelayMaxMs = Math.max(merged.botDelayMinMs, merged.botDelayMaxMs);
  return merged;
}
