import { existsSync } from 'node:fs';
import { dirname, isAbsolute, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// Repo root is three levels above apps/server/src (or dist)
const REPO_ROOT = resolve(__dirname, '..', '..', '..');

dotenv.config({ path: resolve(REPO_ROOT, '.env') });
dotenv.config({ path: resolve(__dirname, '..', '.env') });

export const DEFAULT_BOT_AI_MODEL = 'claude-haiku-5-5';
export const DEFAULT_GEMINI_MODEL = 'gemini-3.8-flash';
export const DEFAULT_BOT_AI_TIMEOUT_MS = 25_000;
export const DEFAULT_BOT_AI_MAX_CALLS_PER_ROOM = 300;
export const DEFAULT_BOT_CLUE_DELAY_MIN_MS = 10_000;
export const DEFAULT_BOT_CLUE_DELAY_MAX_MS = 25_000;
export const DEFAULT_BOT_DECOY_DELAY_MIN_MS = 6_000;
export const DEFAULT_BOT_DECOY_DELAY_MAX_MS = 15_000;
export const DEFAULT_BOT_VOTE_DELAY_MIN_MS = 5_000;
export const DEFAULT_BOT_VOTE_DELAY_MAX_MS = 12_000;
export const DEFAULT_BOT_DEADLINE_BUFFER_MS = 5_000;
export const DEFAULT_HOST_GRACE_MS = 15_000;
export const DEFAULT_MAX_ACTIVE_ROOMS = 200;
export const DEFAULT_MAX_ACTIVE_ROOMS_PER_IP = 5;
export const DEFAULT_MAX_CONCURRENT_SOCKETS_PER_IP = 30;

export interface ServerConfig {
  port: number;
  nodeEnv: string;
  corsOrigins: string[];
  opsAdminToken?: string;
  cardManifestPath: string;
  cardDescriptionsPath: string;
  reconnectGraceMs: number;
  hostGraceMs: number;
  viewKey?: string;
  inactiveRoomTtlMs: number;
  maxActiveRooms: number;
  maxActiveRoomsPerIp: number;
  maxConcurrentSocketsPerIp: number;
  turnAfkTimeoutMs: number;
  cardRevealDelayMs: number;
  botDelayMinMs: number;
  botDelayMaxMs: number;
  botClueDelayMinMs: number;
  botClueDelayMaxMs: number;
  botDecoyDelayMinMs: number;
  botDecoyDelayMaxMs: number;
  botVoteDelayMinMs: number;
  botVoteDelayMaxMs: number;
  botDeadlineBufferMs: number;
  anthropicApiKey?: string;
  geminiApiKey?: string;
  geminiModel: string;
  botAiModel: string;
  botAiEnabled: boolean;
  botAiTimeoutMs: number;
  botAiMaxCallsPerRoom: number;
  cleanupIntervalMs: number;
  supabaseUrl?: string;
  supabaseServiceRoleKey?: string;
  bmlApiKey?: string;
  bmlMode: 'sandbox' | 'production';
  siteUrl: string;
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

function parseOptionalIntEnv(value: string | undefined, min = 0): number | undefined {
  if (!value) {
    return undefined;
  }
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed) || parsed < min) {
    return undefined;
  }
  return parsed;
}

function parseBoolEnv(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined) {
    return fallback;
  }
  const normalized = value.trim().toLowerCase();
  if (normalized === 'false' || normalized === '0' || normalized === 'no' || normalized === 'off') {
    return false;
  }
  if (normalized === 'true' || normalized === '1' || normalized === 'yes' || normalized === 'on') {
    return true;
  }
  return fallback;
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

export function resolveCardDescriptionsPath(
  manifestPath?: string,
  explicitPath?: string,
): string {
  if (explicitPath && explicitPath.trim().length > 0) {
    const trimmed = explicitPath.trim();
    if (isAbsolute(trimmed)) {
      return trimmed;
    }
    const candidates = [
      resolve(process.cwd(), trimmed),
      resolve(__dirname, '..', trimmed),
      resolve(REPO_ROOT, trimmed),
    ];
    for (const candidate of candidates) {
      if (existsSync(candidate)) {
        return candidate;
      }
    }
    return candidates[0]!;
  }

  const resolvedManifest = resolveCardManifestPath(manifestPath);
  return resolve(dirname(resolvedManifest), 'descriptions.json');
}

export function loadConfig(overrides: Partial<ServerConfig> = {}): ServerConfig {
  const resolvedManifestPath = overrides.cardManifestPath
    ? resolveCardManifestPath(overrides.cardManifestPath)
    : resolveCardManifestPath(process.env.CARD_MANIFEST_PATH);

  const resolvedDescriptionsPath =
    overrides.cardDescriptionsPath !== undefined
      ? resolveCardDescriptionsPath(resolvedManifestPath, overrides.cardDescriptionsPath)
      : overrides.cardManifestPath !== undefined
        ? resolveCardDescriptionsPath(resolvedManifestPath)
        : resolveCardDescriptionsPath(resolvedManifestPath, process.env.CARD_DESCRIPTIONS_PATH);

  const envDelayMin = parseOptionalIntEnv(process.env.BOT_DELAY_MIN_MS, 0);
  const envDelayMax = parseOptionalIntEnv(process.env.BOT_DELAY_MAX_MS, 0);
  const hasExplicitGlobalDelay =
    overrides.botDelayMinMs !== undefined ||
    overrides.botDelayMaxMs !== undefined ||
    envDelayMin !== undefined ||
    envDelayMax !== undefined;

  const globalMin = overrides.botDelayMinMs ?? envDelayMin;
  const globalMax = overrides.botDelayMaxMs ?? envDelayMax;

  const base: ServerConfig = {
    port: parseIntEnv(process.env.PORT, 4000, 0),
    nodeEnv: process.env.NODE_ENV?.trim() || 'development',
    corsOrigins: parseCorsOrigins(process.env.CORS_ORIGIN),
    opsAdminToken: parseOptionalString(process.env.OPS_ADMIN_TOKEN),
    cardManifestPath: resolvedManifestPath,
    cardDescriptionsPath: resolvedDescriptionsPath,
    reconnectGraceMs: parseIntEnv(process.env.RECONNECT_GRACE_MS, 90_000, 50),
    hostGraceMs: parseIntEnv(process.env.HOST_GRACE_MS, DEFAULT_HOST_GRACE_MS, 0),
    viewKey: parseOptionalString(process.env.VIEW_KEY),
    inactiveRoomTtlMs: parseIntEnv(process.env.INACTIVE_ROOM_TTL_MS, 1_800_000, 1_000),
    maxActiveRooms: parseIntEnv(process.env.MAX_ACTIVE_ROOMS, DEFAULT_MAX_ACTIVE_ROOMS, 1),
    maxActiveRoomsPerIp: parseIntEnv(
      process.env.MAX_ACTIVE_ROOMS_PER_IP,
      DEFAULT_MAX_ACTIVE_ROOMS_PER_IP,
      1,
    ),
    maxConcurrentSocketsPerIp: parseIntEnv(
      process.env.MAX_CONCURRENT_SOCKETS_PER_IP,
      DEFAULT_MAX_CONCURRENT_SOCKETS_PER_IP,
      1,
    ),
    turnAfkTimeoutMs: parseIntEnv(process.env.TURN_AFK_TIMEOUT_MS, 120_000, 50),
    cardRevealDelayMs: parseIntEnv(process.env.CARD_REVEAL_DELAY_MS, 2_500, 0),
    botDelayMinMs: globalMin ?? DEFAULT_BOT_VOTE_DELAY_MIN_MS,
    botDelayMaxMs: globalMax ?? DEFAULT_BOT_CLUE_DELAY_MAX_MS,
    botClueDelayMinMs:
      overrides.botClueDelayMinMs ??
      (hasExplicitGlobalDelay
        ? (globalMin ?? DEFAULT_BOT_CLUE_DELAY_MIN_MS)
        : DEFAULT_BOT_CLUE_DELAY_MIN_MS),
    botClueDelayMaxMs:
      overrides.botClueDelayMaxMs ??
      (hasExplicitGlobalDelay
        ? (globalMax ?? DEFAULT_BOT_CLUE_DELAY_MAX_MS)
        : DEFAULT_BOT_CLUE_DELAY_MAX_MS),
    botDecoyDelayMinMs:
      overrides.botDecoyDelayMinMs ??
      (hasExplicitGlobalDelay
        ? (globalMin ?? DEFAULT_BOT_DECOY_DELAY_MIN_MS)
        : DEFAULT_BOT_DECOY_DELAY_MIN_MS),
    botDecoyDelayMaxMs:
      overrides.botDecoyDelayMaxMs ??
      (hasExplicitGlobalDelay
        ? (globalMax ?? DEFAULT_BOT_DECOY_DELAY_MAX_MS)
        : DEFAULT_BOT_DECOY_DELAY_MAX_MS),
    botVoteDelayMinMs:
      overrides.botVoteDelayMinMs ??
      (hasExplicitGlobalDelay
        ? (globalMin ?? DEFAULT_BOT_VOTE_DELAY_MIN_MS)
        : DEFAULT_BOT_VOTE_DELAY_MIN_MS),
    botVoteDelayMaxMs:
      overrides.botVoteDelayMaxMs ??
      (hasExplicitGlobalDelay
        ? (globalMax ?? DEFAULT_BOT_VOTE_DELAY_MAX_MS)
        : DEFAULT_BOT_VOTE_DELAY_MAX_MS),
    botDeadlineBufferMs: parseIntEnv(
      process.env.BOT_DEADLINE_BUFFER_MS,
      DEFAULT_BOT_DEADLINE_BUFFER_MS,
      0,
    ),
    anthropicApiKey: parseOptionalString(process.env.ANTHROPIC_API_KEY),
    geminiApiKey: parseOptionalString(process.env.GEMINI_API_KEY),
    geminiModel: parseOptionalString(process.env.GEMINI_MODEL) ?? DEFAULT_GEMINI_MODEL,
    botAiModel: parseOptionalString(process.env.BOT_AI_MODEL) ?? DEFAULT_BOT_AI_MODEL,
    botAiEnabled: parseBoolEnv(process.env.BOT_AI_ENABLED, true),
    botAiTimeoutMs: parseIntEnv(process.env.BOT_AI_TIMEOUT_MS, DEFAULT_BOT_AI_TIMEOUT_MS, 100),
    botAiMaxCallsPerRoom: parseIntEnv(
      process.env.BOT_AI_MAX_CALLS_PER_ROOM,
      DEFAULT_BOT_AI_MAX_CALLS_PER_ROOM,
      0,
    ),
    cleanupIntervalMs: parseIntEnv(process.env.CLEANUP_INTERVAL_MS, 60_000, 1_000),
    supabaseUrl: parseOptionalString(process.env.SUPABASE_URL),
    supabaseServiceRoleKey: parseOptionalString(process.env.SUPABASE_SERVICE_ROLE_KEY),
    bmlApiKey: parseOptionalString(process.env.BML_API_KEY),
    bmlMode: process.env.BML_MODE?.trim() === 'production' ? 'production' : 'sandbox',
    siteUrl: (parseOptionalString(process.env.SITE_URL) ?? 'https://lick-it.nrgnaisam.workers.dev').replace(/\/+$/, ''),
  };

  const merged: ServerConfig = {
    ...base,
    ...overrides,
    cardManifestPath: resolvedManifestPath,
    cardDescriptionsPath: resolvedDescriptionsPath,
  };

  merged.botDelayMinMs = Math.max(0, merged.botDelayMinMs);
  merged.botDelayMaxMs = Math.max(merged.botDelayMinMs, merged.botDelayMaxMs);
  merged.botClueDelayMinMs = Math.max(0, merged.botClueDelayMinMs);
  merged.botClueDelayMaxMs = Math.max(merged.botClueDelayMinMs, merged.botClueDelayMaxMs);
  merged.botDecoyDelayMinMs = Math.max(0, merged.botDecoyDelayMinMs);
  merged.botDecoyDelayMaxMs = Math.max(merged.botDecoyDelayMinMs, merged.botDecoyDelayMaxMs);
  merged.botVoteDelayMinMs = Math.max(0, merged.botVoteDelayMinMs);
  merged.botVoteDelayMaxMs = Math.max(merged.botVoteDelayMinMs, merged.botVoteDelayMaxMs);
  merged.botDeadlineBufferMs = Math.max(0, merged.botDeadlineBufferMs);
  merged.botAiTimeoutMs = Math.max(100, merged.botAiTimeoutMs);
  merged.botAiMaxCallsPerRoom = Math.max(0, merged.botAiMaxCallsPerRoom);
  merged.hostGraceMs = Math.max(0, merged.hostGraceMs);
  merged.maxActiveRooms = Math.max(1, merged.maxActiveRooms);
  merged.maxActiveRoomsPerIp = Math.max(1, merged.maxActiveRoomsPerIp);
  merged.maxConcurrentSocketsPerIp = Math.max(1, merged.maxConcurrentSocketsPerIp);
  return merged;
}
