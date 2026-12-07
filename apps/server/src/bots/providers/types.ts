import type * as z from 'zod';

export type ProviderEffort = 'low' | 'medium';

export interface ProviderPrompt {
  system: string;
  user: string;
  effort: ProviderEffort;
}

export interface ProviderCompleteOptions {
  signal: AbortSignal;
  timeoutMs: number;
}

export type ProviderCompleteResult<T> =
  | { kind: 'ok'; data: T }
  | { kind: 'refusal' }
  | { kind: 'null_output' }
  | { kind: 'invalid_schema' };

export type CircuitTrip =
  | { kind: 'rate_limit'; retryAfterMs?: number }
  | { kind: 'auth_or_config' };

export interface ProviderErrorClassification {
  reason: string;
  trip?: CircuitTrip;
}

export interface BotAiProvider {
  readonly modelName: string;
  complete<T>(
    prompt: ProviderPrompt,
    schema: z.ZodType<T>,
    options: ProviderCompleteOptions,
  ): Promise<ProviderCompleteResult<T>>;
  classifyError(
    err: unknown,
    context: { callerSignal?: AbortSignal; timeoutSignal?: AbortSignal },
  ): ProviderErrorClassification;
}
