import * as z from 'zod';
import { defaultRng, type RngFn } from '@trickit/game-engine';
import { DEFAULT_GEMINI_MODEL } from '../defaults.js';
import type {
  BotAiProvider,
  CircuitTrip,
  ProviderCompleteOptions,
  ProviderCompleteResult,
  ProviderErrorClassification,
  ProviderPrompt,
} from './types.js';
import { createTimeoutAbortSignal, parseRetryAfterMs, sleepWithSignal } from './utils.js';

const GEMINI_CHAT_URL = 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions';
const GEMINI_MAX_TOKENS = 1024;
const GEMINI_503_BACKOFF_MIN_MS = 500;
const GEMINI_503_BACKOFF_MAX_MS = 1_000;

export class GeminiError extends Error {
  constructor(
    public readonly reason: string,
    public readonly status?: number,
    public readonly retryAfterMs?: number,
  ) {
    super(reason);
    this.name = 'GeminiError';
  }
}

function stripMarkdownJsonFence(raw: string): string {
  const trimmed = raw.trim();
  const match = /^```(?:json)?\s*\r?\n?([\s\S]*?)\r?\n?```$/i.exec(trimmed);
  return match ? match[1]!.trim() : trimmed;
}

const jsonSchemaCache = new WeakMap<z.ZodType, Record<string, unknown>>();

function toGeminiJsonSchema(schema: z.ZodType): Record<string, unknown> {
  const cached = jsonSchemaCache.get(schema);
  if (cached) {
    return cached;
  }
  const raw = z.toJSONSchema(schema) as Record<string, unknown>;
  const { $schema: _ignored, ...rest } = raw;
  jsonSchemaCache.set(schema, rest);
  return rest;
}

function extractGeminiTrip(err: GeminiError): CircuitTrip | undefined {
  if (err.status === 429 || err.reason === 'rate_limit') {
    return { kind: 'rate_limit', retryAfterMs: err.retryAfterMs };
  }
  if (err.status === 401 || err.status === 403 || err.status === 404) {
    return { kind: 'auth_or_config' };
  }
  return undefined;
}

export interface GeminiProviderOptions {
  apiKey: string;
  model?: string;
  fetchImpl?: typeof fetch;
  rng?: RngFn;
}

export function createGeminiProvider(options: GeminiProviderOptions): BotAiProvider {
  const { apiKey, fetchImpl = fetch, rng = defaultRng } = options;
  const modelName = options.model?.trim() || DEFAULT_GEMINI_MODEL;

  return {
    modelName,
    async complete<T>(
      prompt: ProviderPrompt,
      schema: z.ZodType<T>,
      completeOptions: ProviderCompleteOptions,
    ): Promise<ProviderCompleteResult<T>> {
      const timeout = createTimeoutAbortSignal(completeOptions.timeoutMs);
      const combinedSignal = AbortSignal.any([timeout.signal, completeOptions.signal]);

      try {
        const init: RequestInit = {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
          body: JSON.stringify({
            model: modelName,
            max_tokens: GEMINI_MAX_TOKENS,
            messages: [
              { role: 'system', content: prompt.system },
              { role: 'user', content: prompt.user },
            ],
            reasoning_effort: prompt.effort,
            response_format: {
              type: 'json_schema',
              json_schema: { name: 'decision', schema: toGeminiJsonSchema(schema) },
            },
          }),
          signal: combinedSignal,
        };

        let res = await fetchImpl(GEMINI_CHAT_URL, init);
        // 503 means Gemini is briefly overloaded; cancel the first body and retry once after short jittered backoff.
        if (res.status === 503) {
          await res.body?.cancel().catch(() => {});
          const backoffMs =
            GEMINI_503_BACKOFF_MIN_MS +
            Math.floor(rng() * (GEMINI_503_BACKOFF_MAX_MS - GEMINI_503_BACKOFF_MIN_MS + 1));
          await sleepWithSignal(backoffMs, combinedSignal);
          res = await fetchImpl(GEMINI_CHAT_URL, init);
        }

        if (!res.ok) {
          const retryAfterMs = parseRetryAfterMs(res.headers.get('retry-after'));
          await res.body?.cancel().catch(() => {});
          throw new GeminiError(
            res.status === 429 ? 'rate_limit' : `gemini_http_${res.status}`,
            res.status,
            retryAfterMs,
          );
        }

        let body: {
          choices?: { finish_reason?: string; message?: { content?: string | null } }[];
        };
        try {
          body = (await res.json()) as typeof body;
        } catch {
          throw new GeminiError('invalid_json');
        }

        const choice = body.choices?.[0];
        if (choice?.finish_reason === 'content_filter') {
          return { kind: 'refusal' };
        }

        const rawContent = choice?.message?.content;
        const cleanedContent =
          typeof rawContent === 'string' ? stripMarkdownJsonFence(rawContent) : '';
        if (cleanedContent.length === 0) {
          return { kind: 'null_output' };
        }

        let parsedOutput: unknown;
        try {
          parsedOutput = JSON.parse(cleanedContent) as unknown;
        } catch {
          throw new GeminiError('invalid_json');
        }

        const validated = schema.safeParse(parsedOutput);
        if (!validated.success) {
          return { kind: 'invalid_schema' };
        }
        return { kind: 'ok', data: validated.data };
      } finally {
        timeout.clear();
      }
    },

    classifyError(err, { callerSignal, timeoutSignal }): ProviderErrorClassification {
      if (err instanceof GeminiError) {
        return { reason: err.reason, trip: extractGeminiTrip(err) };
      }
      if (timeoutSignal?.aborted && !callerSignal?.aborted) {
        return { reason: 'timeout' };
      }
      if (err instanceof Error && err.name === 'TimeoutError') {
        return { reason: 'timeout' };
      }
      if (callerSignal?.aborted) {
        return { reason: 'aborted' };
      }
      return { reason: 'unexpected_error' };
    },
  };
}
