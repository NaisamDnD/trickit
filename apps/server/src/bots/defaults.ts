export type BotDecisionType = 'clue' | 'decoy' | 'vote';

export type BotAiProviderKind = 'gemini' | 'anthropic' | 'none';

export interface BotDelayRange {
  min: number;
  max: number;
}

export interface BotConfig {
  delays: Record<BotDecisionType, BotDelayRange>;
  deadlineBufferMs: number;
  ai: {
    enabled: boolean;
    /** Provider selected by precedence: Gemini preferred when geminiApiKey is set, else Anthropic, else none. */
    provider: BotAiProviderKind;
    model: string;
    anthropicApiKey?: string;
    anthropicModel: string;
    geminiApiKey?: string;
    geminiModel: string;
    timeoutMs: number;
    maxCallsPerRoom: number;
    maxCallsPerHour: number;
    maxConcurrent: number;
  };
}

export const DEFAULT_BOT_AI_MODEL = 'claude-haiku-5-5';
export const DEFAULT_GEMINI_MODEL = 'gemini-3.8-flash';
export const DEFAULT_BOT_AI_TIMEOUT_MS = 25_000;
export const DEFAULT_BOT_AI_MAX_CALLS_PER_ROOM = 300;
export const DEFAULT_BOT_AI_MAX_CALLS_PER_HOUR = 600;
export const DEFAULT_BOT_AI_MAX_CONCURRENT = 3;

export const DEFAULT_BOT_CLUE_DELAY_MIN_MS = 10_000;
export const DEFAULT_BOT_CLUE_DELAY_MAX_MS = 25_000;
export const DEFAULT_BOT_DECOY_DELAY_MIN_MS = 6_000;
export const DEFAULT_BOT_DECOY_DELAY_MAX_MS = 15_000;
export const DEFAULT_BOT_VOTE_DELAY_MIN_MS = 5_000;
export const DEFAULT_BOT_VOTE_DELAY_MAX_MS = 12_000;
export const DEFAULT_BOT_DEADLINE_BUFFER_MS = 5_000;

export const DEFAULT_BOT_DELAYS: Readonly<Record<BotDecisionType, BotDelayRange>> = {
  clue: { min: DEFAULT_BOT_CLUE_DELAY_MIN_MS, max: DEFAULT_BOT_CLUE_DELAY_MAX_MS },
  decoy: { min: DEFAULT_BOT_DECOY_DELAY_MIN_MS, max: DEFAULT_BOT_DECOY_DELAY_MAX_MS },
  vote: { min: DEFAULT_BOT_VOTE_DELAY_MIN_MS, max: DEFAULT_BOT_VOTE_DELAY_MAX_MS },
};

/** Single provider precedence rule: Gemini is preferred when GEMINI_API_KEY is set; otherwise Anthropic. */
export function resolveBotAiProvider(params: {
  enabled: boolean;
  geminiApiKey?: string;
  anthropicApiKey?: string;
}): BotAiProviderKind {
  if (!params.enabled) {
    return 'none';
  }
  if (params.geminiApiKey?.trim()) {
    return 'gemini';
  }
  if (params.anthropicApiKey?.trim()) {
    return 'anthropic';
  }
  return 'none';
}
