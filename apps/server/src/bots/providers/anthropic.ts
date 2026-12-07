import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import type * as z from 'zod';
import { DEFAULT_BOT_AI_MODEL } from '../defaults.js';
import type {
  BotAiProvider,
  CircuitTrip,
  ProviderCompleteOptions,
  ProviderCompleteResult,
  ProviderErrorClassification,
  ProviderPrompt,
} from './types.js';
import { parseRetryAfterMs } from './utils.js';

const ANTHROPIC_MAX_TOKENS = 1024;

export interface AnthropicParsedResponse<T = unknown> {
  stop_reason?: string | null;
  parsed_output?: T | null;
}

export interface BotAnthropicClient {
  messages: {
    parse: (
      params: Anthropic.Messages.MessageCreateParamsNonStreaming,
      options?: Anthropic.RequestOptions,
    ) => Promise<AnthropicParsedResponse<unknown>>;
  };
}

const outputFormatCache = new WeakMap<z.ZodType, Anthropic.Messages.JSONOutputFormat>();

function getAnthropicOutputFormat(schema: z.ZodType): Anthropic.Messages.JSONOutputFormat {
  const cached = outputFormatCache.get(schema);
  if (cached) {
    return cached;
  }
  const format = zodOutputFormat(schema);
  outputFormatCache.set(schema, format);
  return format;
}

function extractAnthropicTrip(err: unknown): CircuitTrip | undefined {
  if (err instanceof Anthropic.RateLimitError) {
    return {
      kind: 'rate_limit',
      retryAfterMs: parseRetryAfterMs(err.headers?.get?.('retry-after')),
    };
  }
  if (
    err instanceof Anthropic.AuthenticationError ||
    err instanceof Anthropic.PermissionDeniedError ||
    err instanceof Anthropic.NotFoundError ||
    err instanceof Anthropic.CredentialsError
  ) {
    return { kind: 'auth_or_config' };
  }
  if (err instanceof Anthropic.APIError) {
    if (err.status === 429) {
      return {
        kind: 'rate_limit',
        retryAfterMs: parseRetryAfterMs(err.headers?.get?.('retry-after')),
      };
    }
    if (err.status === 401 || err.status === 403 || err.status === 404) {
      return { kind: 'auth_or_config' };
    }
  }
  return undefined;
}

function classifyAnthropicReason(
  err: unknown,
  callerSignal?: AbortSignal,
  timeoutSignal?: AbortSignal,
): string {
  if (timeoutSignal?.aborted && !callerSignal?.aborted) {
    return 'timeout';
  }
  if (err instanceof Error && err.name === 'TimeoutError') {
    return 'timeout';
  }
  if (err instanceof Anthropic.APIConnectionTimeoutError) {
    return 'timeout';
  }
  if (err instanceof Anthropic.APIUserAbortError) {
    return 'aborted';
  }
  if (err instanceof Anthropic.RateLimitError) {
    return 'rate_limit';
  }
  if (err instanceof Anthropic.AuthenticationError) {
    return 'auth_error';
  }
  if (err instanceof Anthropic.PermissionDeniedError) {
    return 'permission_denied';
  }
  if (err instanceof Anthropic.BadRequestError) {
    return 'bad_request';
  }
  if (err instanceof Anthropic.NotFoundError) {
    return 'not_found';
  }
  if (err instanceof Anthropic.RequestTimeoutError) {
    return 'request_timeout';
  }
  if (err instanceof Anthropic.OverloadedError) {
    return 'overloaded';
  }
  if (err instanceof Anthropic.InternalServerError) {
    return `server_error_${err.status ?? '5xx'}`;
  }
  if (err instanceof Anthropic.APIConnectionError) {
    return 'connection_error';
  }
  if (err instanceof Anthropic.APIError) {
    return `api_error_${err.status ?? 'unknown'}`;
  }
  if (err instanceof Anthropic.CredentialsError) {
    return 'credentials_error';
  }
  if (err instanceof Anthropic.AnthropicError) {
    return 'anthropic_error';
  }
  if (callerSignal?.aborted) {
    return 'aborted';
  }
  return 'unexpected_error';
}

export interface AnthropicProviderOptions {
  apiKey?: string;
  model?: string;
  client?: BotAnthropicClient;
}

export function createAnthropicProvider(options: AnthropicProviderOptions): BotAiProvider {
  const modelName = options.model?.trim() || DEFAULT_BOT_AI_MODEL;
  const client: BotAnthropicClient =
    options.client ??
    new Anthropic({
      apiKey: options.apiKey,
      maxRetries: 0,
    });

  return {
    modelName,
    async complete<T>(
      prompt: ProviderPrompt,
      schema: z.ZodType<T>,
      completeOptions: ProviderCompleteOptions,
    ): Promise<ProviderCompleteResult<T>> {
      const response = await client.messages.parse(
        {
          model: modelName,
          max_tokens: ANTHROPIC_MAX_TOKENS,
          system: [
            {
              type: 'text',
              text: prompt.system,
              cache_control: { type: 'ephemeral' },
            },
          ],
          messages: [{ role: 'user', content: prompt.user }],
          output_config: {
            effort: prompt.effort,
            format: getAnthropicOutputFormat(schema),
          },
        },
        {
          timeout: completeOptions.timeoutMs,
          maxRetries: 0,
          signal: completeOptions.signal,
        },
      );

      if (response.stop_reason === 'refusal') {
        return { kind: 'refusal' };
      }
      if (response.parsed_output === null || response.parsed_output === undefined) {
        return { kind: 'null_output' };
      }
      const validated = schema.safeParse(response.parsed_output);
      if (!validated.success) {
        return { kind: 'invalid_schema' };
      }
      return { kind: 'ok', data: validated.data };
    },

    classifyError(err, { callerSignal, timeoutSignal }): ProviderErrorClassification {
      return {
        reason: classifyAnthropicReason(err, callerSignal, timeoutSignal),
        trip: extractAnthropicTrip(err),
      };
    },
  };
}
