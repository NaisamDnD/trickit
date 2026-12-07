import Anthropic from '@anthropic-ai/sdk';
import { describe, expect, it, vi } from 'vitest';
import { BOT_SYSTEM_PROMPT, ClueOutputSchema, VoteOutputSchema } from './prompts.js';
import { createAnthropicProvider, type BotAnthropicClient } from './providers/anthropic.js';
import { createGeminiProvider } from './providers/gemini.js';

describe('createGeminiProvider', () => {
  it('sends OpenAI-compatible JSON-schema requests and strips markdown fences', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [{ finish_reason: 'stop', message: { content: '{"cardId":"2","clue":"Before dawn"}' } }],
          }),
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [{ finish_reason: 'stop', message: { content: '```json\n{"cardId":"2"}\n```' } }],
          }),
        ),
      );

    const provider = createGeminiProvider({ apiKey: 'free-key', fetchImpl: fetchMock });
    const signal = new AbortController().signal;

    const clueRes = await provider.complete(
      { system: BOT_SYSTEM_PROMPT, user: 'pick clue', effort: 'medium' },
      ClueOutputSchema,
      { signal, timeoutMs: 5_000 },
    );
    expect(clueRes).toEqual({ kind: 'ok', data: { cardId: '2', clue: 'Before dawn' } });

    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toContain('generativelanguage.googleapis.com');
    expect((init?.headers as Record<string, string>).authorization).toBe('Bearer free-key');
    const body = JSON.parse(String(init?.body));
    expect(body.max_tokens).toBe(1024);
    expect(body.reasoning_effort).toBe('medium');
    expect(body.messages[0]).toEqual({ role: 'system', content: BOT_SYSTEM_PROMPT });
    expect(body.response_format.type).toBe('json_schema');

    const voteRes = await provider.complete(
      { system: BOT_SYSTEM_PROMPT, user: 'vote', effort: 'low' },
      VoteOutputSchema,
      { signal, timeoutMs: 5_000 },
    );
    expect(voteRes).toEqual({ kind: 'ok', data: { cardId: '2' } });
  });

  it('retries once on HTTP 503 after cancelling first body and jittered backoff', async () => {
    vi.useFakeTimers();
    try {
      const firstResponse = new Response('busy', { status: 503 });
      const cancelSpy = vi.spyOn(firstResponse.body!, 'cancel');
      const timestamps: number[] = [];
      const fetchMock = vi.fn<typeof fetch>().mockImplementation(async () => {
        timestamps.push(Date.now());
        if (timestamps.length === 1) {
          return firstResponse;
        }
        return new Response(JSON.stringify({ choices: [{ message: { content: '{"cardId":"2"}' } }] }));
      });

      const provider = createGeminiProvider({ apiKey: 'k', fetchImpl: fetchMock, rng: () => 0.5 });
      const promise = provider.complete(
        { system: 'sys', user: 'vote', effort: 'low' },
        VoteOutputSchema,
        { signal: new AbortController().signal, timeoutMs: 5_000 },
      );

      await vi.advanceTimersByTimeAsync(1_000);
      const res = await promise;
      expect(res).toEqual({ kind: 'ok', data: { cardId: '2' } });
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(cancelSpy).toHaveBeenCalledTimes(1);
      const gap = timestamps[1]! - timestamps[0]!;
      expect(gap).toBeGreaterThanOrEqual(500);
      expect(gap).toBeLessThanOrEqual(1_000);
    } finally {
      vi.useRealTimers();
    }
  });

  it('classifies HTTP 429, 401/404, and invalid JSON cleanly', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response('quota', { status: 429, headers: { 'retry-after': '120' } }))
      .mockResolvedValueOnce(new Response('not found', { status: 404 }))
      .mockResolvedValueOnce(new Response('<html>502</html>', { status: 200 }));

    const provider = createGeminiProvider({ apiKey: 'k', fetchImpl: fetchMock });
    const signal = new AbortController().signal;

    await expect(
      provider.complete({ system: 's', user: 'u', effort: 'low' }, VoteOutputSchema, { signal, timeoutMs: 5_000 }),
    ).rejects.toSatisfy((err: unknown) => {
      const cls = provider.classifyError(err, {});
      return cls.reason === 'rate_limit' && cls.trip?.kind === 'rate_limit' && cls.trip.retryAfterMs === 120_000;
    });

    await expect(
      provider.complete({ system: 's', user: 'u', effort: 'low' }, VoteOutputSchema, { signal, timeoutMs: 5_000 }),
    ).rejects.toSatisfy((err: unknown) => {
      const cls = provider.classifyError(err, {});
      return cls.reason === 'gemini_http_404' && cls.trip?.kind === 'auth_or_config';
    });

    await expect(
      provider.complete({ system: 's', user: 'u', effort: 'low' }, VoteOutputSchema, { signal, timeoutMs: 5_000 }),
    ).rejects.toSatisfy((err: unknown) => {
      const cls = provider.classifyError(err, {});
      return cls.reason === 'invalid_json' && cls.trip === undefined;
    });
  });
});

describe('createAnthropicProvider', () => {
  it('sends cached system prompt, json_schema format, max_tokens=1024, maxRetries=0 and classifies SDK errors', async () => {
    const parseMock = vi.fn<BotAnthropicClient['messages']['parse']>().mockResolvedValueOnce({
      stop_reason: 'end_turn',
      parsed_output: { cardId: '2', clue: 'Before dawn' },
    });

    const provider = createAnthropicProvider({
      model: 'claude-opus-5-5',
      client: { messages: { parse: parseMock } },
    });

    const signal = new AbortController().signal;
    const res = await provider.complete(
      { system: BOT_SYSTEM_PROMPT, user: 'prompt', effort: 'medium' },
      ClueOutputSchema,
      { signal, timeoutMs: 12_000 },
    );

    expect(res).toEqual({ kind: 'ok', data: { cardId: '2', clue: 'Before dawn' } });
    const [params, opts] = parseMock.mock.calls[0]!;
    expect(params.model).toBe('claude-opus-5-5');
    expect(params.max_tokens).toBe(1024);
    expect(params.output_config?.effort).toBe('medium');
    expect(params.output_config?.format?.type).toBe('json_schema');
    expect(params.system).toEqual([
      { type: 'text', text: BOT_SYSTEM_PROMPT, cache_control: { type: 'ephemeral' } },
    ]);
    expect(opts).toMatchObject({ maxRetries: 0, timeout: 12_000, signal });

    expect(
      provider.classifyError(
        new Anthropic.RateLimitError(429, { error: 'rl' }, 'Too many', new Headers({ 'retry-after': '90' })),
        {},
      ),
    ).toEqual({ reason: 'rate_limit', trip: { kind: 'rate_limit', retryAfterMs: 90_000 } });

    expect(
      provider.classifyError(new Anthropic.AuthenticationError(401, {}, 'bad key', new Headers()), {}),
    ).toEqual({ reason: 'auth_error', trip: { kind: 'auth_or_config' } });
  });
});
