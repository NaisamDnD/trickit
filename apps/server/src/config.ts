import { existsSync } from 'node:fs';
import { dirname, isAbsolute, resolve } from 'node:path';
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
import { REPO_ROOT, SERVER_ROOT, loadEnv } from './env.js';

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

loadEnv();

const DEFAULT_HOST_GRACE_MS = 15_000;
const DEFAULT_MAX_ACTIVE_ROOMS = 200;
const DEFAULT_MAX_ACTIVE_ROOMS_PER_IP = 5;
const DEFAULT_MAX_CONCURRENT_SOCKETS_PER_IP = 30;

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
  devUserIds: ReadonlySet<string>;
  inactiveRoomTtlMs: number;
  maxActiveRooms: number;
  maxActiveRoomsPerIp: number;
  maxConcurrentSocketsPerIp: number;
  cardRevealDelayMs: number;
  bots: BotConfig;
  cleanupIntervalMs: number;
  supabaseUrl?: string;
  supabaseServiceRoleKey?: string;
  bmlApiKey?: string;
  bmlMode: 'sandbox' | 'production';
  siteUrl: string;
}

export interface BotConfigOverrides {
  delays?: Partial<Record<BotDecisionType, BotDelayRange>> | BotDelayRange;
  deadlineBufferMs?: number;
  ai?: Partial<BotConfig['ai']>;
}

export type ServerConfigOverrides = Omit<Partial<ServerConfig>, 'bots'> & {
  bots?: BotConfigOverrides;
};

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

function parseDevUserIds(raw: string | undefined): ReadonlySet<string> {
  if (!raw) {
    return new Set();
  }
  return new Set(
    raw
      .split(',')
      .map((id) => id.trim())
      .filter((id) => id.length > 0),
  );
}

export function isDevUser(
  config: Pick<ServerConfig, 'devUserIds'>,
  userId: string | undefined,
): boolean {
  return Boolean(userId && config.devUserIds.has(userId));
}

export function resolveCardManifestPath(rawPath?: string): string {
  const candidates: string[] = [];

  if (rawPath && rawPath.trim().length > 0) {
    const trimmed = rawPath.trim();
    if (isAbsolute(trimmed)) {
      candidates.push(trimmed);
    } else {
      candidates.push(resolve(process.cwd(), trimmed));
      candidates.push(resolve(SERVER_ROOT, trimmed));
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
      resolve(SERVER_ROOT, trimmed),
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

function isUniformDelayRange(
  delays: BotConfigOverrides['delays'],
): delays is BotDelayRange {
  return delays !== undefined && 'min' in delays && 'max' in delays;
}

function resolveBotConfig(overrides: BotConfigOverrides | undefined): BotConfig {
  const envDelayMin = parseOptionalIntEnv(process.env.BOT_DELAY_MIN_MS, 0);
  const envDelayMax = parseOptionalIntEnv(process.env.BOT_DELAY_MAX_MS, 0);
  const uniformOverride = isUniformDelayRange(overrides?.delays) ? overrides.delays : undefined;
  const perPhaseOverride =
    overrides?.delays && !isUniformDelayRange(overrides.delays) ? overrides.delays : undefined;

  const resolvePhaseDelay = (kind: BotDecisionType): BotDelayRange => {
    const fallback = DEFAULT_BOT_DELAYS[kind];
    const override = perPhaseOverride?.[kind] ?? uniformOverride;
    const min = override?.min ?? envDelayMin ?? fallback.min;
    const max = override?.max ?? envDelayMax ?? fallback.max;
    return clampDelayRange(min, max);
  };

  const delays: Record<BotDecisionType, BotDelayRange> = {
    clue: resolvePhaseDelay('clue'),
    decoy: resolvePhaseDelay('decoy'),
    vote: resolvePhaseDelay('vote'),
  };

  const deadlineBufferMs = Math.max(
    0,
    overrides?.deadlineBufferMs ??
      parseIntEnv(process.env.BOT_DEADLINE_BUFFER_MS, DEFAULT_BOT_DEADLINE_BUFFER_MS, 0),
  );

  const ai = overrides?.ai;
  const anthropicApiKey =
    ai && 'anthropicApiKey' in ai
      ? ai.anthropicApiKey
      : parseOptionalString(process.env.ANTHROPIC_API_KEY);
  const geminiApiKey =
    ai && 'geminiApiKey' in ai
      ? ai.geminiApiKey
      : parseOptionalString(process.env.GEMINI_API_KEY);
  const geminiModel =
    ai?.geminiModel ?? parseOptionalString(process.env.GEMINI_MODEL) ?? DEFAULT_GEMINI_MODEL;
  const anthropicModel =
    ai?.anthropicModel ?? parseOptionalString(process.env.BOT_AI_MODEL) ?? DEFAULT_BOT_AI_MODEL;
  const enabled = ai?.enabled ?? parseBoolEnv(process.env.BOT_AI_ENABLED, true);
  const timeoutMs = Math.max(
    100,
    ai?.timeoutMs ?? parseIntEnv(process.env.BOT_AI_TIMEOUT_MS, DEFAULT_BOT_AI_TIMEOUT_MS, 100),
  );
  const maxCallsPerRoom = Math.max(
    0,
    ai?.maxCallsPerRoom ??
      parseIntEnv(process.env.BOT_AI_MAX_CALLS_PER_ROOM, DEFAULT_BOT_AI_MAX_CALLS_PER_ROOM, 0),
  );
  const maxCallsPerHour = Math.max(
    0,
    ai?.maxCallsPerHour ??
      parseIntEnv(process.env.BOT_AI_MAX_CALLS_PER_HOUR, DEFAULT_BOT_AI_MAX_CALLS_PER_HOUR, 0),
  );
  const maxConcurrent = Math.max(
    1,
    ai?.maxConcurrent ??
      parseIntEnv(process.env.BOT_AI_MAX_CONCURRENT, DEFAULT_BOT_AI_MAX_CONCURRENT, 1),
  );

  const provider = resolveBotAiProvider({ enabled, geminiApiKey, anthropicApiKey });
  const model = provider === 'gemini' ? geminiModel : anthropicModel;

  return {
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
  };
}

export function loadConfig(overrides: ServerConfigOverrides = {}): ServerConfig {
  const { bots: botOverrides, ...scalarOverrides } = overrides;

  const resolvedManifestPath = scalarOverrides.cardManifestPath
    ? resolveCardManifestPath(scalarOverrides.cardManifestPath)
    : resolveCardManifestPath(process.env.CARD_MANIFEST_PATH);

  const resolvedDescriptionsPath =
    scalarOverrides.cardDescriptionsPath !== undefined
      ? resolveCardDescriptionsPath(resolvedManifestPath, scalarOverrides.cardDescriptionsPath)
      : scalarOverrides.cardManifestPath !== undefined
        ? resolveCardDescriptionsPath(resolvedManifestPath)
        : resolveCardDescriptionsPath(resolvedManifestPath, process.env.CARD_DESCRIPTIONS_PATH);

  const bots = resolveBotConfig(botOverrides);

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
    devUserIds: parseDevUserIds(process.env.DEV_USER_IDS),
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
    cardRevealDelayMs: parseIntEnv(process.env.CARD_REVEAL_DELAY_MS, 2_500, 0),
    bots,
    cleanupIntervalMs: parseIntEnv(process.env.CLEANUP_INTERVAL_MS, 60_000, 1_000),
    supabaseUrl: parseOptionalString(process.env.SUPABASE_URL),
    supabaseServiceRoleKey: parseOptionalString(process.env.SUPABASE_SERVICE_ROLE_KEY),
    bmlApiKey: parseOptionalString(process.env.BML_API_KEY),
    bmlMode: process.env.BML_MODE?.trim() === 'production' ? 'production' : 'sandbox',
    siteUrl: (
      parseOptionalString(process.env.SITE_URL) ?? 'https://trickit.nrgnaisam.workers.dev'
    ).replace(/\/+$/, ''),
  };

  const merged: ServerConfig = {
    ...base,
    ...scalarOverrides,
    bots,
    cardManifestPath: resolvedManifestPath,
    cardDescriptionsPath: resolvedDescriptionsPath,
  };

  merged.hostGraceMs = Math.max(0, merged.hostGraceMs);
  merged.maxActiveRooms = Math.max(1, merged.maxActiveRooms);
  merged.maxActiveRoomsPerIp = Math.max(1, merged.maxActiveRoomsPerIp);
  merged.maxConcurrentSocketsPerIp = Math.max(1, merged.maxConcurrentSocketsPerIp);
  return merged;
}
