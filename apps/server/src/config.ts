import { existsSync } from 'node:fs';
import { dirname, isAbsolute, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import {
  DEFAULT_BOT_AI_MAX_CALLS_PER_HOUR,
  DEFAULT_BOT_AI_MAX_CALLS_PER_ROOM,
  DEFAULT_BOT_AI_MAX_CONCURRENT,
  DEFAULT_BOT_AI_MODEL,
  DEFAULT_BOT_AI_TIMEOUT_MS,
  DEFAULT_BOT_CLUE_DELAY_MAX_MS,
  DEFAULT_BOT_CLUE_DELAY_MIN_MS,
  DEFAULT_BOT_DEADLINE_BUFFER_MS,
  DEFAULT_BOT_DECOY_DELAY_MAX_MS,
  DEFAULT_BOT_DECOY_DELAY_MIN_MS,
  DEFAULT_BOT_DELAYS,
  DEFAULT_BOT_VOTE_DELAY_MAX_MS,
  DEFAULT_BOT_VOTE_DELAY_MIN_MS,
  DEFAULT_GEMINI_MODEL,
  resolveBotAiProvider,
  type BotConfig,
  type BotDecisionType,
  type BotDelayRange,
} from './bots/defaults.js';

export {
  DEFAULT_BOT_AI_MAX_CALLS_PER_HOUR,
  DEFAULT_BOT_AI_MAX_CALLS_PER_ROOM,
  DEFAULT_BOT_AI_MAX_CONCURRENT,
  DEFAULT_BOT_AI_MODEL,
  DEFAULT_BOT_AI_TIMEOUT_MS,
  DEFAULT_BOT_CLUE_DELAY_MAX_MS,
  DEFAULT_BOT_CLUE_DELAY_MIN_MS,
  DEFAULT_BOT_DEADLINE_BUFFER_MS,
  DEFAULT_BOT_DECOY_DELAY_MAX_MS,
  DEFAULT_BOT_DECOY_DELAY_MIN_MS,
  DEFAULT_BOT_DELAYS,
  DEFAULT_BOT_VOTE_DELAY_MAX_MS,
  DEFAULT_BOT_VOTE_DELAY_MIN_MS,
  DEFAULT_GEMINI_MODEL,
  type BotConfig,
  type BotDecisionType,
  type BotDelayRange,
};

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// Repo root is three levels above apps/server/src (or dist)
const REPO_ROOT = resolve(__dirname, '..', '..', '..');

dotenv.config({ path: resolve(REPO_ROOT, '.env') });
dotenv.config({ path: resolve(__dirname, '..', '.env') });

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
  bots: BotConfig;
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
  botAiMaxCallsPerHour: number;
  botAiMaxConcurrent: number;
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

function clampDelayRange(min: number, max: number): BotDelayRange {
  const safeMin = Math.max(0, min);
  return { min: safeMin, max: Math.max(safeMin, max) };
}

function resolveBotConfig(overrides: Partial<ServerConfig>): {
  bots: BotConfig;
  botDelayMinMs: number;
  botDelayMaxMs: number;
} {
  const envDelayMin = parseOptionalIntEnv(process.env.BOT_DELAY_MIN_MS, 0);
  const envDelayMax = parseOptionalIntEnv(process.env.BOT_DELAY_MAX_MS, 0);
  const globalMin = overrides.botDelayMinMs ?? envDelayMin;
  const globalMax = overrides.botDelayMaxMs ?? envDelayMax;

  const resolvePhaseDelay = (
    kind: BotDecisionType,
    overrideMin: number | undefined,
    overrideMax: number | undefined,
  ): BotDelayRange => {
    const nested = overrides.bots?.delays?.[kind];
    const fallback = DEFAULT_BOT_DELAYS[kind];
    const min = overrideMin ?? nested?.min ?? globalMin ?? fallback.min;
    const max = overrideMax ?? nested?.max ?? globalMax ?? fallback.max;
    return clampDelayRange(min, max);
  };

  const delays: Record<BotDecisionType, BotDelayRange> = {
    clue: resolvePhaseDelay('clue', overrides.botClueDelayMinMs, overrides.botClueDelayMaxMs),
    decoy: resolvePhaseDelay('decoy', overrides.botDecoyDelayMinMs, overrides.botDecoyDelayMaxMs),
    vote: resolvePhaseDelay('vote', overrides.botVoteDelayMinMs, overrides.botVoteDelayMaxMs),
  };

  const deadlineBufferMs = Math.max(
    0,
    overrides.botDeadlineBufferMs ??
      overrides.bots?.deadlineBufferMs ??
      parseIntEnv(process.env.BOT_DEADLINE_BUFFER_MS, DEFAULT_BOT_DEADLINE_BUFFER_MS, 0),
  );

  const anthropicApiKey =
    'anthropicApiKey' in overrides
      ? overrides.anthropicApiKey
      : overrides.bots?.ai?.anthropicApiKey ?? parseOptionalString(process.env.ANTHROPIC_API_KEY);
  const geminiApiKey =
    'geminiApiKey' in overrides
      ? overrides.geminiApiKey
      : overrides.bots?.ai?.geminiApiKey ?? parseOptionalString(process.env.GEMINI_API_KEY);
  const geminiModel =
    overrides.geminiModel ??
    overrides.bots?.ai?.geminiModel ??
    parseOptionalString(process.env.GEMINI_MODEL) ??
    DEFAULT_GEMINI_MODEL;
  const anthropicModel =
    overrides.botAiModel ??
    overrides.bots?.ai?.anthropicModel ??
    parseOptionalString(process.env.BOT_AI_MODEL) ??
    DEFAULT_BOT_AI_MODEL;
  const enabled =
    overrides.botAiEnabled ??
    overrides.bots?.ai?.enabled ??
    parseBoolEnv(process.env.BOT_AI_ENABLED, true);
  const timeoutMs = Math.max(
    100,
    overrides.botAiTimeoutMs ??
      overrides.bots?.ai?.timeoutMs ??
      parseIntEnv(process.env.BOT_AI_TIMEOUT_MS, DEFAULT_BOT_AI_TIMEOUT_MS, 100),
  );
  const maxCallsPerRoom = Math.max(
    0,
    overrides.botAiMaxCallsPerRoom ??
      overrides.bots?.ai?.maxCallsPerRoom ??
      parseIntEnv(process.env.BOT_AI_MAX_CALLS_PER_ROOM, DEFAULT_BOT_AI_MAX_CALLS_PER_ROOM, 0),
  );
  const maxCallsPerHour = Math.max(
    0,
    overrides.botAiMaxCallsPerHour ??
      overrides.bots?.ai?.maxCallsPerHour ??
      parseIntEnv(process.env.BOT_AI_MAX_CALLS_PER_HOUR, DEFAULT_BOT_AI_MAX_CALLS_PER_HOUR, 0),
  );
  const maxConcurrent = Math.max(
    1,
    overrides.botAiMaxConcurrent ??
      overrides.bots?.ai?.maxConcurrent ??
      parseIntEnv(process.env.BOT_AI_MAX_CONCURRENT, DEFAULT_BOT_AI_MAX_CONCURRENT, 1),
  );

  const provider = resolveBotAiProvider({ enabled, geminiApiKey, anthropicApiKey });
  const model = provider === 'gemini' ? geminiModel : anthropicModel;
  const globalRange = clampDelayRange(
    globalMin ?? DEFAULT_BOT_VOTE_DELAY_MIN_MS,
    globalMax ?? DEFAULT_BOT_CLUE_DELAY_MAX_MS,
  );

  return {
    bots: {
      delays,
      deadlineBufferMs,
      ai: {
        enabled,
        provider,
        model,
        anthropicApiKey,
        anthropicModel,
        geminiApiKey,
        geminiModel,
        timeoutMs,
        maxCallsPerRoom,
        maxCallsPerHour,
        maxConcurrent,
      },
    },
    botDelayMinMs: globalRange.min,
    botDelayMaxMs: globalRange.max,
  };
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

  const { bots, botDelayMinMs, botDelayMaxMs } = resolveBotConfig(overrides);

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
    bots,
    botDelayMinMs,
    botDelayMaxMs,
    botClueDelayMinMs: bots.delays.clue.min,
    botClueDelayMaxMs: bots.delays.clue.max,
    botDecoyDelayMinMs: bots.delays.decoy.min,
    botDecoyDelayMaxMs: bots.delays.decoy.max,
    botVoteDelayMinMs: bots.delays.vote.min,
    botVoteDelayMaxMs: bots.delays.vote.max,
    botDeadlineBufferMs: bots.deadlineBufferMs,
    anthropicApiKey: bots.ai.anthropicApiKey,
    geminiApiKey: bots.ai.geminiApiKey,
    geminiModel: bots.ai.geminiModel,
    botAiModel: bots.ai.anthropicModel,
    botAiEnabled: bots.ai.enabled,
    botAiTimeoutMs: bots.ai.timeoutMs,
    botAiMaxCallsPerRoom: bots.ai.maxCallsPerRoom,
    botAiMaxCallsPerHour: bots.ai.maxCallsPerHour,
    botAiMaxConcurrent: bots.ai.maxConcurrent,
    cleanupIntervalMs: parseIntEnv(process.env.CLEANUP_INTERVAL_MS, 60_000, 1_000),
    supabaseUrl: parseOptionalString(process.env.SUPABASE_URL),
    supabaseServiceRoleKey: parseOptionalString(process.env.SUPABASE_SERVICE_ROLE_KEY),
    bmlApiKey: parseOptionalString(process.env.BML_API_KEY),
    bmlMode: process.env.BML_MODE?.trim() === 'production' ? 'production' : 'sandbox',
    siteUrl: (parseOptionalString(process.env.SITE_URL) ?? 'https://trickit.nrgnaisam.workers.dev').replace(/\/+$/, ''),
  };

  const merged: ServerConfig = {
    ...base,
    ...overrides,
    bots,
    botDelayMinMs,
    botDelayMaxMs,
    botClueDelayMinMs: bots.delays.clue.min,
    botClueDelayMaxMs: bots.delays.clue.max,
    botDecoyDelayMinMs: bots.delays.decoy.min,
    botDecoyDelayMaxMs: bots.delays.decoy.max,
    botVoteDelayMinMs: bots.delays.vote.min,
    botVoteDelayMaxMs: bots.delays.vote.max,
    botDeadlineBufferMs: bots.deadlineBufferMs,
    anthropicApiKey: bots.ai.anthropicApiKey,
    geminiApiKey: bots.ai.geminiApiKey,
    geminiModel: bots.ai.geminiModel,
    botAiModel: bots.ai.anthropicModel,
    botAiEnabled: bots.ai.enabled,
    botAiTimeoutMs: bots.ai.timeoutMs,
    botAiMaxCallsPerRoom: bots.ai.maxCallsPerRoom,
    botAiMaxCallsPerHour: bots.ai.maxCallsPerHour,
    botAiMaxConcurrent: bots.ai.maxConcurrent,
    cardManifestPath: resolvedManifestPath,
    cardDescriptionsPath: resolvedDescriptionsPath,
  };

  merged.hostGraceMs = Math.max(0, merged.hostGraceMs);
  merged.maxActiveRooms = Math.max(1, merged.maxActiveRooms);
  merged.maxActiveRoomsPerIp = Math.max(1, merged.maxActiveRoomsPerIp);
  merged.maxConcurrentSocketsPerIp = Math.max(1, merged.maxConcurrentSocketsPerIp);
  return merged;
}
