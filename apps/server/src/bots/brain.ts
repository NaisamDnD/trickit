import { CLUE_MAX_LENGTH, sanitizeText, type BotDifficulty } from '@trickit/shared';
import { defaultRng, type RngFn } from '@trickit/game-engine';
import type { CardDescriptionsCatalog } from '../cards.js';
import { systemClock, type ServerClock } from '../clock.js';
import {
  DEFAULT_BOT_AI_MAX_CALLS_PER_HOUR,
  DEFAULT_BOT_AI_MAX_CALLS_PER_ROOM,
  DEFAULT_BOT_AI_MAX_CONCURRENT,
  DEFAULT_BOT_AI_MODEL,
  DEFAULT_BOT_AI_TIMEOUT_MS,
  DEFAULT_GEMINI_MODEL,
  resolveBotAiProvider,
  type BotDecisionType,
} from './defaults.js';
import { BotAiGuard } from './guard.js';
import {
  chooseClueHeuristic,
  chooseDecoysHeuristic,
  chooseVoteHeuristic,
  hasAnyDescription,
  normalizeClueForDedup,
  normalizeUsedClues,
  type BotClueChoice,
} from './heuristics/index.js';
import {
  buildCluePrompt,
  buildDecoyPrompt,
  buildVotePrompt,
  cleanAiClue,
  type BuiltPrompt,
} from './prompts.js';
import { createAnthropicProvider, type BotAnthropicClient } from './providers/anthropic.js';
import { createGeminiProvider } from './providers/gemini.js';
import type { BotAiProvider } from './providers/types.js';

const MIN_BOT_AI_REMAINING_MS = 100;

export interface ChooseClueInput {
  hand: readonly string[];
  usedClues: readonly string[];
  difficulty?: BotDifficulty;
  botName?: string;
  roomId?: string;
  signal?: AbortSignal;
  timeoutMs?: number;
}

export interface ChooseDecoysInput {
  hand: readonly string[];
  clue: string;
  count: number;
  difficulty?: BotDifficulty;
  botName?: string;
  roomId?: string;
  signal?: AbortSignal;
  timeoutMs?: number;
}

export interface ChooseVoteInput {
  candidates: readonly string[];
  clue: string;
  difficulty?: BotDifficulty;
  botName?: string;
  roomId?: string;
  signal?: AbortSignal;
  timeoutMs?: number;
}

export type BotDecisionMap = {
  clue: { input: ChooseClueInput; output: BotClueChoice };
  decoy: { input: ChooseDecoysInput; output: string[] };
  vote: { input: ChooseVoteInput; output: string };
};

export interface DecideOptions {
  deadlineAt?: number | null;
  signal?: AbortSignal;
}

export interface BotBrainOptions {
  descriptions: CardDescriptionsCatalog | null;
  apiKey?: string;
  model?: string;
  /** Google AI Studio key; preferred over Anthropic when set. */
  geminiApiKey?: string;
  geminiModel?: string;
  enabled?: boolean;
  timeoutMs?: number;
  maxAiCallsPerRoom?: number;
  maxAiCallsPerHour?: number;
  maxConcurrentAiCalls?: number;
  provider?: BotAiProvider;
  client?: BotAnthropicClient;
  guard?: BotAiGuard;
  clock?: ServerClock;
  rng?: RngFn;
  logger?: (line: string) => void;
}

export class BotBrain {
  private readonly descriptions: CardDescriptionsCatalog | null;
  private readonly model: string;
  private readonly timeoutMs: number;
  private readonly provider: BotAiProvider | null;
  private readonly guard: BotAiGuard;
  private readonly clock: ServerClock;
  private readonly rng: RngFn;
  private readonly logger: (line: string) => void;

  constructor(options: BotBrainOptions) {
    this.descriptions = options.descriptions;
    this.clock = options.clock ?? systemClock;
    this.rng = options.rng ?? defaultRng;
    this.logger = options.logger ?? ((line) => console.log(line));
    this.timeoutMs = Math.max(100, options.timeoutMs ?? DEFAULT_BOT_AI_TIMEOUT_MS);
    this.guard =
      options.guard ??
      new BotAiGuard({
        maxCallsPerRoom: options.maxAiCallsPerRoom ?? DEFAULT_BOT_AI_MAX_CALLS_PER_ROOM,
        maxCallsPerHour: options.maxAiCallsPerHour ?? DEFAULT_BOT_AI_MAX_CALLS_PER_HOUR,
        maxConcurrent: options.maxConcurrentAiCalls ?? DEFAULT_BOT_AI_MAX_CONCURRENT,
        clock: this.clock,
      });

    const enabled = options.enabled ?? true;
    const anthropicKey = options.apiKey?.trim();
    const geminiKey = options.geminiApiKey?.trim();
    const anthropicModel = options.model?.trim() || DEFAULT_BOT_AI_MODEL;
    const geminiModel = options.geminiModel?.trim() || DEFAULT_GEMINI_MODEL;

    if (!enabled) {
      this.provider = null;
      this.model =
        !options.client && !options.provider && geminiKey ? geminiModel : anthropicModel;
      return;
    }

    if (options.provider) {
      this.provider = options.provider;
      this.model = options.provider.modelName;
      return;
    }

    if (options.client) {
      this.provider = createAnthropicProvider({ client: options.client, model: anthropicModel });
      this.model = this.provider.modelName;
      return;
    }

    const providerKind = resolveBotAiProvider({
      enabled,
      geminiApiKey: geminiKey,
      anthropicApiKey: anthropicKey,
    });
    if (providerKind === 'gemini' && geminiKey) {
      this.provider = createGeminiProvider({ apiKey: geminiKey, model: geminiModel, rng: this.rng });
      this.model = this.provider.modelName;
    } else if (providerKind === 'anthropic' && anthropicKey) {
      this.provider = createAnthropicProvider({ apiKey: anthropicKey, model: anthropicModel });
      this.model = this.provider.modelName;
    } else {
      this.provider = null;
      this.model = anthropicModel;
    }
  }

  public isAiEnabled(): boolean {
    return this.provider !== null;
  }

  public get modelName(): string {
    return this.model;
  }

  public getRoomAiCallCount(roomId: string): number {
    return this.guard.getRoomCallCount(roomId);
  }

  public getGlobalHourlyAiCallCount(): number {
    return this.guard.getGlobalHourlyCallCount();
  }

  public isCircuitOpen(): boolean {
    return this.guard.isCircuitOpen();
  }

  public clearRoom(roomId: string): void {
    this.guard.clearRoom(roomId);
  }

  private logDecision(
    botName: string | undefined,
    decision: BotDecisionType,
    elapsedMs: number,
    outcome: string,
  ): void {
    const safeBot = sanitizeText(botName ?? 'bot') || 'bot';
    this.logger(
      `[bot-brain] bot=${safeBot} decision=${decision} ms=${Math.max(0, Math.round(elapsedMs))} outcome=${outcome}`,
    );
  }

  private wouldCallAi<K extends BotDecisionType>(
    kind: K,
    input: BotDecisionMap[K]['input'],
  ): boolean {
    if (!this.provider) {
      return false;
    }
    const cardIds =
      kind === 'vote'
        ? (input as ChooseVoteInput).candidates
        : (input as ChooseClueInput | ChooseDecoysInput).hand;
    return hasAnyDescription(cardIds, this.descriptions);
  }

  public fallback<K extends BotDecisionType>(
    kind: K,
    input: BotDecisionMap[K]['input'],
  ): BotDecisionMap[K]['output'] {
    if (kind === 'clue') {
      const { hand, usedClues, difficulty = 'normal' } = input as ChooseClueInput;
      return chooseClueHeuristic(
        hand,
        this.descriptions,
        usedClues,
        this.rng,
        difficulty,
      ) as BotDecisionMap[K]['output'];
    }
    if (kind === 'decoy') {
      const { hand, clue, count, difficulty = 'normal' } = input as ChooseDecoysInput;
      return chooseDecoysHeuristic(
        hand,
        clue,
        count,
        this.descriptions,
        this.rng,
        difficulty,
      ) as BotDecisionMap[K]['output'];
    }
    const { candidates, clue, difficulty = 'normal' } = input as ChooseVoteInput;
    return chooseVoteHeuristic(
      candidates,
      clue,
      this.descriptions,
      this.rng,
      difficulty,
    ) as BotDecisionMap[K]['output'];
  }

  private dispatchDecision<K extends BotDecisionType>(
    kind: K,
    input: BotDecisionMap[K]['input'],
  ): Promise<BotDecisionMap[K]['output']> {
    if (kind === 'clue') {
      return this.chooseClue(input as ChooseClueInput) as Promise<BotDecisionMap[K]['output']>;
    }
    if (kind === 'decoy') {
      return this.chooseDecoys(input as ChooseDecoysInput) as Promise<BotDecisionMap[K]['output']>;
    }
    return this.chooseVote(input as ChooseVoteInput) as Promise<BotDecisionMap[K]['output']>;
  }

  /**
   * Resolves a bot decision by `deadlineAt`, falling back to heuristics if too little time
   * remains or if the AI provider does not finish in time.
   */
  public async decide<K extends BotDecisionType>(
    kind: K,
    input: BotDecisionMap[K]['input'],
    options: DecideOptions = {},
  ): Promise<BotDecisionMap[K]['output']> {
    const remainingMs =
      options.deadlineAt !== undefined && options.deadlineAt !== null
        ? Math.max(0, options.deadlineAt - this.clock.now())
        : null;

    if (remainingMs !== null && remainingMs <= MIN_BOT_AI_REMAINING_MS) {
      if (this.wouldCallAi(kind, input)) {
        this.logDecision(input.botName, kind, 0, 'fallback:deadline');
      }
      return this.fallback(kind, input);
    }

    const effectiveTimeoutMs =
      remainingMs !== null ? Math.min(this.timeoutMs, remainingMs) : this.timeoutMs;
    const deadlineController = new AbortController();
    const combinedSignal = options.signal
      ? AbortSignal.any([options.signal, deadlineController.signal])
      : deadlineController.signal;

    const inputWithBudget = {
      ...input,
      timeoutMs: effectiveTimeoutMs,
      signal: combinedSignal,
    } as BotDecisionMap[K]['input'];

    if (remainingMs === null) {
      return this.dispatchDecision(kind, inputWithBudget);
    }

    const startedAt = this.clock.now();
    return new Promise<BotDecisionMap[K]['output']>((resolve, reject) => {
      let settled = false;
      const onCallerAbort = () => {
        this.clock.clearTimeout(timer);
      };
      const cleanup = () => {
        this.clock.clearTimeout(timer);
        options.signal?.removeEventListener('abort', onCallerAbort);
      };

      const timer = this.clock.setTimeout(() => {
        if (settled) {
          return;
        }
        settled = true;
        cleanup();
        deadlineController.abort(new DOMException('Bot decision deadline reached', 'TimeoutError'));
        if (this.wouldCallAi(kind, input)) {
          this.logDecision(input.botName, kind, this.clock.now() - startedAt, 'fallback:deadline');
        }
        resolve(this.fallback(kind, input));
      }, remainingMs);
      timer.unref?.();

      options.signal?.addEventListener('abort', onCallerAbort, { once: true });

      this.dispatchDecision(kind, inputWithBudget).then(
        (result) => {
          if (settled) {
            return;
          }
          settled = true;
          cleanup();
          resolve(result);
        },
        (err) => {
          if (settled) {
            return;
          }
          settled = true;
          cleanup();
          reject(err);
        },
      );
    });
  }

  private async runAiDecision<TOutput, TResult>(args: {
    decision: BotDecisionType;
    cardIds: readonly string[];
    botName?: string;
    roomId?: string;
    signal?: AbortSignal;
    timeoutMs?: number;
    buildPrompt: () => BuiltPrompt<TOutput>;
    validate: (
      data: TOutput,
      aliasToCardId: ReadonlyMap<string, string>,
    ) => { ok: true; value: TResult } | { ok: false; reason: string };
    fallback: () => TResult;
  }): Promise<TResult> {
    if (!this.provider || !hasAnyDescription(args.cardIds, this.descriptions)) {
      return args.fallback();
    }

    const provider = this.provider;
    const { prompt, schema, aliasToCardId } = args.buildPrompt();
    const requestTimeoutMs =
      args.timeoutMs !== undefined ? Math.max(1, args.timeoutMs) : this.timeoutMs;

    const guarded = await this.guard.run({
      roomId: args.roomId,
      signal: args.signal,
      timeoutMs: requestTimeoutMs,
      execute: ({ signal, remainingTimeoutMs }) =>
        provider.complete(prompt, schema, { signal, timeoutMs: remainingTimeoutMs }),
      classifyError: (err, ctx) => provider.classifyError(err, ctx),
    });

    if (!guarded.ok) {
      if (!args.signal?.aborted) {
        this.logDecision(args.botName, args.decision, guarded.elapsedMs, `fallback:${guarded.reason}`);
      }
      return args.fallback();
    }

    if (guarded.value.kind !== 'ok') {
      this.logDecision(
        args.botName,
        args.decision,
        guarded.elapsedMs,
        `fallback:${guarded.value.kind}`,
      );
      return args.fallback();
    }

    const mapped = args.validate(guarded.value.data, aliasToCardId);
    if (!mapped.ok) {
      this.logDecision(args.botName, args.decision, guarded.elapsedMs, `fallback:${mapped.reason}`);
      return args.fallback();
    }

    this.logDecision(args.botName, args.decision, guarded.elapsedMs, 'ok');
    return mapped.value;
  }

  public async chooseClue(input: ChooseClueInput): Promise<BotClueChoice> {
    const { hand, usedClues, difficulty = 'normal', botName, roomId, signal, timeoutMs } = input;
    if (hand.length === 0) {
      throw new Error('Cannot choose a clue from an empty hand.');
    }

    return this.runAiDecision({
      decision: 'clue',
      cardIds: hand,
      botName,
      roomId,
      signal,
      timeoutMs,
      buildPrompt: () => buildCluePrompt(hand, usedClues, this.descriptions, difficulty, this.rng),
      validate: (data, aliasToCardId) => {
        const mappedCardId = aliasToCardId.get(data.cardId.trim());
        if (!mappedCardId) {
          return { ok: false, reason: 'invalid_card_id' };
        }
        const cleanedClue = cleanAiClue(data.clue);
        if (cleanedClue.length === 0 || cleanedClue.length > CLUE_MAX_LENGTH) {
          return { ok: false, reason: 'invalid_clue' };
        }
        if (normalizeUsedClues(usedClues).has(normalizeClueForDedup(cleanedClue))) {
          return { ok: false, reason: 'duplicate_clue' };
        }
        return { ok: true, value: { cardId: mappedCardId, clue: cleanedClue } };
      },
      fallback: () =>
        chooseClueHeuristic(hand, this.descriptions, usedClues, this.rng, difficulty),
    });
  }

  public async chooseDecoys(input: ChooseDecoysInput): Promise<string[]> {
    const { hand, clue, count, difficulty = 'normal', botName, roomId, signal, timeoutMs } = input;
    if (count <= 0 || hand.length === 0) {
      return [];
    }

    const uniqueHand = [...new Set(hand)];
    const needed = Math.min(count, uniqueHand.length);

    return this.runAiDecision({
      decision: 'decoy',
      cardIds: uniqueHand,
      botName,
      roomId,
      signal,
      timeoutMs,
      buildPrompt: () =>
        buildDecoyPrompt(uniqueHand, clue, needed, this.descriptions, difficulty, this.rng),
      validate: (data, aliasToCardId) => {
        const mapped = data.cardIds
          .map((alias) => aliasToCardId.get(alias.trim()))
          .filter((id): id is string => id !== undefined);
        const isValid =
          data.cardIds.length === needed &&
          mapped.length === needed &&
          new Set(mapped).size === needed;
        return isValid ? { ok: true, value: mapped } : { ok: false, reason: 'invalid_card_ids' };
      },
      fallback: () =>
        chooseDecoysHeuristic(uniqueHand, clue, needed, this.descriptions, this.rng, difficulty),
    });
  }

  public async chooseVote(input: ChooseVoteInput): Promise<string> {
    const { candidates, clue, difficulty = 'normal', botName, roomId, signal, timeoutMs } = input;
    if (candidates.length === 0) {
      throw new Error('Cannot choose a vote from empty candidates.');
    }

    const uniqueCandidates = [...new Set(candidates)];

    return this.runAiDecision({
      decision: 'vote',
      cardIds: uniqueCandidates,
      botName,
      roomId,
      signal,
      timeoutMs,
      buildPrompt: () =>
        buildVotePrompt(uniqueCandidates, clue, this.descriptions, difficulty, this.rng),
      validate: (data, aliasToCardId) => {
        const mappedCardId = aliasToCardId.get(data.cardId.trim());
        return mappedCardId
          ? { ok: true, value: mappedCardId }
          : { ok: false, reason: 'invalid_card_id' };
      },
      fallback: () =>
        chooseVoteHeuristic(uniqueCandidates, clue, this.descriptions, this.rng, difficulty),
    });
  }
}
