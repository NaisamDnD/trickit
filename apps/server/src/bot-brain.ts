import { randomInt } from 'node:crypto';
import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import * as z4 from 'zod/v4';
import { sanitizeText } from '@lick-it/shared';
import { BOT_CLUES } from './bots.js';
import type { CardDescription, CardDescriptionsCatalog } from './cards.js';
import {
  DEFAULT_BOT_AI_MAX_CALLS_PER_ROOM,
  DEFAULT_BOT_AI_MODEL,
  DEFAULT_BOT_AI_TIMEOUT_MS,
  DEFAULT_GEMINI_MODEL,
} from './config.js';

export type BotDecisionType = 'clue' | 'decoy' | 'vote';

export interface BotClueChoice {
  cardId: string;
  clue: string;
}

export interface ChooseClueInput {
  hand: readonly string[];
  usedClues: readonly string[];
  botName?: string;
  roomId?: string;
  signal?: AbortSignal;
  timeoutMs?: number;
}

export interface ChooseDecoysInput {
  hand: readonly string[];
  clue: string;
  count: number;
  usedClues?: readonly string[];
  botName?: string;
  roomId?: string;
  signal?: AbortSignal;
  timeoutMs?: number;
}

export interface ChooseVoteInput {
  candidates: readonly string[];
  clue: string;
  usedClues?: readonly string[];
  botName?: string;
  roomId?: string;
  signal?: AbortSignal;
  timeoutMs?: number;
}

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

export type RngFn = () => number;

export interface BotBrainOptions {
  descriptions: CardDescriptionsCatalog | null;
  apiKey?: string;
  model?: string;
  /** Free-tier Google AI Studio key; used only when no Anthropic key is set. */
  geminiApiKey?: string;
  geminiModel?: string;
  enabled?: boolean;
  timeoutMs?: number;
  maxAiCallsPerRoom?: number;
  client?: BotAnthropicClient;
  rng?: RngFn;
  logger?: (line: string) => void;
}

/**
 * Stable system prompt shared across all bot decisions so Anthropic prompt caching
 * can reuse it across turns, bots, and rooms.
 */
export const BOT_SYSTEM_PROMPT = `You are playing LICK IT, a Dixit-style illustrated storytelling card game, alongside human players and other bots.
You never see images directly — each card is given to you as a text catalog entry with its card ID, visual description, mood, concrete keywords, and abstract themes.

GAME RULES & SCORING:
- Each round has one Storyteller and several non-storytellers.
- Step 1 (Clue): The Storyteller secretly selects 1 card from their hand and writes a short clue for it.
- Step 2 (Decoys): Each non-storyteller selects 1 decoy card from their hand (or 2 cards in a 3-player game) that fits the clue in hopes of attracting votes.
- Step 3 (Reveal & Vote): All submitted cards are shuffled and revealed anonymously. Each non-storyteller votes for the 1 card they believe belongs to the Storyteller (never their own card).
- Scoring:
  * If ALL or NONE of the non-storytellers guess the Storyteller's card: Storyteller scores 0; every other player scores 2.
  * If SOME (at least one, but not all) guess the Storyteller's card: Storyteller scores 3 and each correct voter scores 3.
  * Every non-storyteller also earns +1 bonus point for each vote received by their decoy card(s).

STRATEGY BY DECISION:
1. STORYTELLER CLUE:
   - Aim for the sweet spot where SOME players recognize your card, but NOT everyone.
   - Never be literal: never simply name the main object, creature, or scene depicted on the card.
   - Never be completely obscure or disconnected: a thoughtful player should see why the clue fits once revealed.
   - Write 1–6 words in most cases: an evocative phrase, idiom, feeling, proverb, paradox, title, or song/film/book/myth reference.
   - Anchor your clue to a mood, secondary detail, metaphor, or conceptual resonance rather than the headline noun.
   - Choose whichever card in your hand inspires the sharpest, most human clue.
   - Never reuse or trivially rephrase any clue already used in this room.
   - Return only the clue text itself (no surrounding quotes or explanation).

2. DECOY SELECTION:
   - Pick the exact requested number of distinct cards from your hand that could convincingly pass as the Storyteller's card for the given clue.
   - Think both visually and metaphorically: match tone, irony, themes, or cultural resonance, not just surface words.
   - When picking 2 cards (3-player game), pick two strong contenders that each credibly fit the clue.

3. VOTING:
   - Pick the 1 eligible revealed card most likely to be the Storyteller's original inspiration.
   - Think like a human Storyteller: favor cards with layered thematic, emotional, or metaphorical fit over shallow single-word decoys, while avoiding wildly stretched leaps.

OUTPUT DISCIPLINE:
- Always return card IDs verbatim from the allowed list provided in the user message.
- Never invent, alter, or duplicate card IDs.
- Follow the required JSON output schema strictly.`;

const CLUE_MAX_LENGTH = 140;
const AI_MAX_TOKENS = 16_000;
const AI_MAX_RETRIES = 1;
const SCORE_RANDOM_JITTER = 0.35;
const VOTE_MISREAD_CHANCE = 0.35;

const ClueOutputSchema = z4.object({
  cardId: z4.string().describe('Exact card ID selected from your hand'),
  clue: z4.string().describe('Evocative Dixit clue (typically 1-6 words, max 140 characters)'),
});

const DecoysOutputSchema = z4.object({
  cardIds: z4
    .array(z4.string())
    .describe('Exact distinct card IDs selected from your hand matching the requested count'),
});

const VoteOutputSchema = z4.object({
  cardId: z4.string().describe('Exact card ID selected from the eligible revealed cards'),
});

const CLUE_OUTPUT_FORMAT = zodOutputFormat(ClueOutputSchema);
const DECOYS_OUTPUT_FORMAT = zodOutputFormat(DecoysOutputSchema);
const VOTE_OUTPUT_FORMAT = zodOutputFormat(VoteOutputSchema);

const SYSTEM_PROMPT_BLOCKS: Anthropic.Messages.TextBlockParam[] = [
  {
    type: 'text',
    text: BOT_SYSTEM_PROMPT,
    cache_control: { type: 'ephemeral' },
  },
];

const STOP_WORDS = new Set([
  'a',
  'an',
  'the',
  'of',
  'in',
  'on',
  'at',
  'to',
  'for',
  'with',
  'by',
  'from',
  'and',
  'or',
  'but',
  'is',
  'are',
  'was',
  'were',
  'be',
  'been',
  'being',
  'that',
  'this',
  'these',
  'those',
  'it',
  'its',
  'as',
  'into',
  'onto',
  'about',
  'over',
  'under',
  'through',
  'between',
  'not',
  'no',
  'nor',
  'so',
  'too',
  'very',
  'just',
  'your',
  'my',
  'our',
  'their',
  'his',
  'her',
  'you',
  'we',
  'they',
  'he',
  'she',
  'who',
  'what',
  'where',
  'when',
  'how',
  'all',
  'some',
  'one',
  'yet',
  'still',
  'upon',
  'than',
  'then',
]);

const POETIC_THEME_TEMPLATES: readonly ((theme: string) => string)[] = [
  (t) => `Echoes of ${t}`,
  (t) => `The weight of ${t}`,
  (t) => `A whisper of ${t}`,
  (t) => `On the edge of ${t}`,
  (t) => `Shadows of ${t}`,
  (t) => `Waiting for ${t}`,
  (t) => `Where ${t} lingers`,
  (t) => `A glimpse of ${t}`,
  (t) => `The quiet art of ${t}`,
  (t) => `Under the spell of ${t}`,
  (t) => `Between memory and ${t}`,
  (t) => `Notes on ${t}`,
  (t) => `After ${t}`,
  (t) => `A map toward ${t}`,
];

const FALLBACK_CLUE_MODIFIERS = [
  'Quiet',
  'Distant',
  'Borrowed',
  'Paper',
  'Silver',
  'Velvet',
  'Forgotten',
  'Unspoken',
  'Drifting',
  'Lantern',
  'Midnight',
  'Hollow',
] as const;

const FALLBACK_CLUE_NOUNS = [
  'horizon',
  'compass',
  'lullaby',
  'threshold',
  'passage',
  'mirage',
  'keepsake',
  'harbor',
  'echo',
  'parable',
  'solstice',
  'silhouette',
] as const;

const defaultRng: RngFn = () => randomInt(0, 0x100000000) / 0x100000000;

function pickWithRng<T>(items: readonly T[], rng: RngFn): T {
  const index = Math.min(items.length - 1, Math.floor(rng() * items.length));
  return items[index]!;
}

function shuffleWithRng<T>(items: readonly T[], rng: RngFn): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = copy[i]!;
    copy[i] = copy[j]!;
    copy[j] = tmp;
  }
  return copy;
}

function getCardDescription(
  descriptions: CardDescriptionsCatalog | null,
  cardId: string,
): CardDescription | undefined {
  if (!descriptions) {
    return undefined;
  }
  return Object.prototype.hasOwnProperty.call(descriptions, cardId)
    ? descriptions[cardId]
    : undefined;
}

function hasAnyDescription(
  cardIds: readonly string[],
  descriptions: CardDescriptionsCatalog | null,
): boolean {
  if (!descriptions) {
    return false;
  }
  return cardIds.some((id) => getCardDescription(descriptions, id) !== undefined);
}

/**
 * Light English stemmer designed for matching short thematic/keyword phrases.
 */
export function lightStem(rawWord: string): string {
  let word = rawWord.toLowerCase().trim();
  if (word.length <= 3) {
    return word;
  }

  if (word.endsWith('iness') && word.length > 6) {
    word = `${word.slice(0, -5)}y`;
  } else if (word.endsWith('ies') && word.length > 4) {
    word = `${word.slice(0, -3)}y`;
  } else if (word.endsWith('ied') && word.length > 4) {
    word = `${word.slice(0, -3)}y`;
  } else if (word.endsWith('ves') && word.length > 4) {
    word = `${word.slice(0, -3)}f`;
  } else if (word.endsWith('ing') && word.length > 5) {
    word = word.slice(0, -3);
    if (word.length >= 4 && word[word.length - 1] === word[word.length - 2]) {
      word = word.slice(0, -1);
    }
  } else if (word.endsWith('ness') && word.length > 6) {
    word = word.slice(0, -4);
  } else if (word.endsWith('ment') && word.length > 6) {
    word = word.slice(0, -4);
  } else if (word.endsWith('less') && word.length > 6) {
    word = word.slice(0, -4);
  } else if (word.endsWith('ful') && word.length > 5) {
    word = word.slice(0, -3);
  } else if (word.endsWith('ous') && word.length > 5) {
    word = word.slice(0, -3);
  } else if (word.endsWith('ive') && word.length > 5) {
    word = word.slice(0, -3);
  } else if (word.endsWith('ly') && word.length > 4) {
    word = word.slice(0, -2);
  } else if (word.endsWith('ed') && word.length > 4) {
    word = word.slice(0, -2);
    if (word.length >= 4 && word[word.length - 1] === word[word.length - 2]) {
      word = word.slice(0, -1);
    }
  } else if (word.endsWith('er') && word.length > 4) {
    word = word.slice(0, -2);
  } else if (word.endsWith('es') && word.length > 4) {
    word = word.slice(0, -2);
  } else if (word.endsWith('s') && !word.endsWith('ss') && word.length > 3) {
    word = word.slice(0, -1);
  }

  if (word.endsWith('i') && word.length > 3) {
    word = `${word.slice(0, -1)}y`;
  }
  if (word.endsWith('e') && word.length > 4) {
    word = word.slice(0, -1);
  }
  return word;
}

export function tokenizeAndStem(text: string): string[] {
  const cleaned = text
    .toLowerCase()
    .replace(/['’]s\b/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

  if (!cleaned) {
    return [];
  }

  const tokens: string[] = [];
  for (const part of cleaned.split(/\s+/)) {
    if (part.length < 2 || STOP_WORDS.has(part)) {
      continue;
    }
    const stemmed = lightStem(part);
    if (stemmed.length >= 2 && !STOP_WORDS.has(stemmed)) {
      tokens.push(stemmed);
    }
  }
  return tokens;
}

function tokenMatchStrength(clueToken: string, fieldTokens: readonly string[]): number {
  let best = 0;
  for (const target of fieldTokens) {
    if (clueToken === target) {
      return 1;
    }
    if (clueToken.length >= 4 && target.length >= 4) {
      const shorter = clueToken.length <= target.length ? clueToken : target;
      const longer = clueToken.length <= target.length ? target : clueToken;
      if (longer.startsWith(shorter) && shorter.length / longer.length >= 0.5) {
        best = Math.max(best, 0.6);
      }
    }
  }
  return best;
}

function computeFieldOverlap(
  clueTokens: readonly string[],
  fieldTokens: readonly string[],
): number {
  if (clueTokens.length === 0 || fieldTokens.length === 0) {
    return 0;
  }
  let score = 0;
  for (const clueToken of clueTokens) {
    score += tokenMatchStrength(clueToken, fieldTokens);
  }
  return score;
}

/**
 * Scores how well a card's description matches a clue (deterministic base score without jitter).
 */
export function scoreCardAgainstClue(description: CardDescription, clue: string): number {
  const clueTokens = [...new Set(tokenizeAndStem(clue))];
  if (clueTokens.length === 0) {
    return 0;
  }

  const normalizedClue = sanitizeText(clue).toLowerCase();
  const themeTokens = [...new Set(description.themes.flatMap((t) => tokenizeAndStem(t)))];
  const moodTokens = [...new Set(tokenizeAndStem(description.mood))];
  const keywordTokens = [...new Set(description.keywords.flatMap((k) => tokenizeAndStem(k)))];
  const descTokens = [...new Set(tokenizeAndStem(description.description))];

  let score = 0;
  score += computeFieldOverlap(clueTokens, themeTokens) * 3.0;
  score += computeFieldOverlap(clueTokens, moodTokens) * 2.2;
  score += computeFieldOverlap(clueTokens, keywordTokens) * 2.0;
  score += computeFieldOverlap(clueTokens, descTokens) * 1.0;

  // Direct phrase match against a theme or mood gets a strong bonus
  for (const theme of description.themes) {
    const cleanTheme = sanitizeText(theme).toLowerCase();
    if (
      cleanTheme.length >= 3 &&
      (normalizedClue.includes(cleanTheme) || cleanTheme.includes(normalizedClue))
    ) {
      score += 2.5;
      break;
    }
  }

  const cleanMood = sanitizeText(description.mood).toLowerCase();
  if (
    cleanMood.length >= 3 &&
    (normalizedClue.includes(cleanMood) || cleanMood.includes(normalizedClue))
  ) {
    score += 1.5;
  }

  return score;
}

function normalizeUsedClues(usedClues: readonly string[]): Set<string> {
  const used = new Set<string>();
  for (const clue of usedClues) {
    const cleaned = sanitizeText(clue).toLowerCase();
    if (cleaned.length > 0) {
      used.add(cleaned);
    }
  }
  return used;
}

function cleanThemeForTemplate(rawTheme: string): string {
  const sanitized = sanitizeText(rawTheme).replace(/[.!?,;:]+$/g, '').trim();
  const withoutArticle = sanitized.replace(/^(?:the|a|an)\s+/i, '').trim();
  const base = withoutArticle.length >= 2 ? withoutArticle : sanitized;
  return base.toLowerCase();
}

function rankThemesBySubtlety(description: CardDescription, rng: RngFn): string[] {
  const concreteTokens = new Set([
    ...description.keywords.flatMap((k) => tokenizeAndStem(k)),
    ...tokenizeAndStem(description.description),
  ]);

  const scored = description.themes
    .map((theme, idx) => {
      const tokens = tokenizeAndStem(theme);
      let literalOverlap = 0;
      for (const token of tokens) {
        if (concreteTokens.has(token)) {
          literalOverlap += 1;
        }
      }
      // Prefer themes with less literal overlap with concrete keywords/description,
      // and gently prefer non-first themes (less obvious associations).
      const nonFirstBonus = idx > 0 ? 0.6 : 0;
      const subtletyScore = -literalOverlap * 2 + nonFirstBonus + rng() * 0.4;
      return { theme, subtletyScore };
    })
    .sort((a, b) => b.subtletyScore - a.subtletyScore);

  return scored.map((entry) => entry.theme);
}

function pickUnusedFallbackClue(usedSet: ReadonlySet<string>, rng: RngFn): string {
  const freshBuiltins = BOT_CLUES.filter((c) => !usedSet.has(c.trim().toLowerCase()));
  if (freshBuiltins.length > 0) {
    return pickWithRng(freshBuiltins, rng);
  }

  // Synthesize fresh evocative combinations if all built-in clues have been used
  const modifiers = shuffleWithRng(FALLBACK_CLUE_MODIFIERS, rng);
  const nouns = shuffleWithRng(FALLBACK_CLUE_NOUNS, rng);
  for (const mod of modifiers) {
    for (const noun of nouns) {
      const candidate = `${mod} ${noun}`;
      if (!usedSet.has(candidate.toLowerCase())) {
        return candidate;
      }
    }
  }

  for (let i = 1; i <= 10_000; i += 1) {
    const candidate = `Whispered tale #${i}`;
    if (!usedSet.has(candidate.toLowerCase())) {
      return candidate;
    }
  }
  return `Unspoken story ${Date.now()}`;
}

/**
 * Pure heuristic clue selector: builds a poetic clue from a less-obvious theme of a card
 * in hand without repeating any used clue. Falls back to built-in random clues when
 * descriptions are missing.
 */
export function chooseClueHeuristic(
  hand: readonly string[],
  descriptions: CardDescriptionsCatalog | null,
  usedClues: readonly string[],
  rng: RngFn = defaultRng,
): BotClueChoice {
  if (hand.length === 0) {
    throw new Error('Cannot choose a clue from an empty hand.');
  }

  const usedSet = normalizeUsedClues(usedClues);

  if (!hasAnyDescription(hand, descriptions)) {
    return {
      cardId: pickWithRng(hand, rng),
      clue: pickUnusedFallbackClue(usedSet, rng),
    };
  }

  const describedCards = shuffleWithRng(
    hand.filter((id) => {
      const desc = getCardDescription(descriptions, id);
      return desc !== undefined && desc.themes.length > 0;
    }),
    rng,
  );

  for (const cardId of describedCards) {
    const desc = getCardDescription(descriptions, cardId)!;
    const rankedThemes = rankThemesBySubtlety(desc, rng);

    for (const rawTheme of rankedThemes) {
      const themePhrase = cleanThemeForTemplate(rawTheme);
      if (!themePhrase) {
        continue;
      }
      const templates = shuffleWithRng(POETIC_THEME_TEMPLATES, rng);
      for (const build of templates) {
        const candidate = sanitizeText(build(themePhrase));
        if (
          candidate.length >= 1 &&
          candidate.length <= CLUE_MAX_LENGTH &&
          !usedSet.has(candidate.toLowerCase())
        ) {
          return { cardId, clue: candidate };
        }
      }
    }
  }

  // Fallback if every template across all cards in hand was already used
  const fallbackCardId =
    describedCards[0] ?? pickWithRng(hand, rng);
  return {
    cardId: fallbackCardId,
    clue: pickUnusedFallbackClue(usedSet, rng),
  };
}

/**
 * Pure heuristic decoy selector: ranks cards in hand by keyword/theme overlap with the clue
 * plus light randomness. Falls back to random selection when descriptions are missing.
 */
export function chooseDecoysHeuristic(
  hand: readonly string[],
  clue: string,
  count: number,
  descriptions: CardDescriptionsCatalog | null,
  rng: RngFn = defaultRng,
): string[] {
  if (count <= 0 || hand.length === 0) {
    return [];
  }

  const uniqueHand = [...new Set(hand)];
  const needed = Math.min(count, uniqueHand.length);

  if (!hasAnyDescription(uniqueHand, descriptions)) {
    return shuffleWithRng(uniqueHand, rng).slice(0, needed);
  }

  const ranked = uniqueHand
    .map((cardId) => {
      const desc = getCardDescription(descriptions, cardId);
      const baseScore = desc ? scoreCardAgainstClue(desc, clue) : 0;
      return {
        cardId,
        score: baseScore + rng() * SCORE_RANDOM_JITTER,
      };
    })
    .sort((a, b) => b.score - a.score);

  return ranked.slice(0, needed).map((entry) => entry.cardId);
}

/**
 * Pure heuristic voter: picks the eligible revealed card with highest thematic/keyword
 * overlap with the clue plus light randomness. Falls back to random when descriptions are missing.
 */
export function chooseVoteHeuristic(
  candidates: readonly string[],
  clue: string,
  descriptions: CardDescriptionsCatalog | null,
  rng: RngFn = defaultRng,
): string {
  if (candidates.length === 0) {
    throw new Error('Cannot choose a vote from empty candidates.');
  }

  const uniqueCandidates = [...new Set(candidates)];
  if (!hasAnyDescription(uniqueCandidates, descriptions)) {
    return pickWithRng(uniqueCandidates, rng);
  }

  const ranked = uniqueCandidates
    .map((cardId) => {
      const desc = getCardDescription(descriptions, cardId);
      const baseScore = desc ? scoreCardAgainstClue(desc, clue) : 0;
      return {
        cardId,
        score: baseScore + rng() * SCORE_RANDOM_JITTER,
      };
    })
    .sort((a, b) => b.score - a.score);

  // Heuristic clues come from the card's own themes, so a perfect voter always finds it and
  // the storyteller scores 0; bots sometimes misread the clue like a human would.
  const pick = ranked.length > 1 && rng() < VOTE_MISREAD_CHANCE ? ranked[1]! : ranked[0]!;
  return pick.cardId;
}

function formatCardsForPrompt(
  cardIds: readonly string[],
  descriptions: CardDescriptionsCatalog | null,
): string {
  return cardIds
    .map((cardId) => {
      const desc = getCardDescription(descriptions, cardId);
      if (!desc) {
        return `- ${cardId}: (no description available)`;
      }
      return [
        `- ${cardId}:`,
        `  Description: ${desc.description}`,
        `  Mood: ${desc.mood}`,
        `  Keywords: ${desc.keywords.join(', ')}`,
        `  Themes: ${desc.themes.join(', ')}`,
      ].join('\n');
    })
    .join('\n');
}

function formatUsedCluesForPrompt(usedClues: readonly string[] | undefined): string {
  if (!usedClues || usedClues.length === 0) {
    return '(none yet)';
  }
  return usedClues.map((clue) => `- ${sanitizeText(clue)}`).join('\n');
}

function cleanAiClue(rawClue: string): string {
  let text = sanitizeText(rawClue);
  if (
    (text.startsWith('"') && text.endsWith('"')) ||
    (text.startsWith('“') && text.endsWith('”')) ||
    (text.startsWith("'") && text.endsWith("'"))
  ) {
    const inner = sanitizeText(text.slice(1, -1));
    if (inner.length > 0) {
      text = inner;
    }
  }
  return text;
}

const GEMINI_CHAT_URL = 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions';

class GeminiError extends Error {
  constructor(public readonly reason: string) {
    super(reason);
  }
}

/** Gemini's OpenAI-compatible endpoint, shaped like `messages.parse` so the bot brain stays provider-agnostic. */
export function createGeminiClient(apiKey: string, fetchImpl: typeof fetch = fetch): BotAnthropicClient {
  return {
    messages: {
      parse: async (params, options) => {
        const system = Array.isArray(params.system)
          ? params.system.map((block) => block.text).join('\n')
          : (params.system ?? '');
        const format = params.output_config?.format;
        const signals = [AbortSignal.timeout(options?.timeout ?? DEFAULT_BOT_AI_TIMEOUT_MS)];
        if (options?.signal) signals.push(options.signal);

        const init: RequestInit = {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
          body: JSON.stringify({
            model: params.model,
            messages: [{ role: 'system', content: system }, ...params.messages],
            reasoning_effort: params.output_config?.effort === 'medium' ? 'medium' : 'low',
            ...(format
              ? { response_format: { type: 'json_schema', json_schema: { name: 'decision', schema: format.schema } } }
              : {}),
          }),
          signal: AbortSignal.any(signals),
        };
        let res = await fetchImpl(GEMINI_CHAT_URL, init);
        // 503 means Gemini is briefly overloaded; one retry within the same deadline usually lands.
        if (res.status === 503) res = await fetchImpl(GEMINI_CHAT_URL, init);
        if (!res.ok) {
          throw new GeminiError(res.status === 429 ? 'rate_limit' : `gemini_http_${res.status}`);
        }
        const body = (await res.json()) as {
          choices?: { finish_reason?: string; message?: { content?: string | null } }[];
        };
        const choice = body.choices?.[0];
        const content = choice?.message?.content;
        return {
          stop_reason: choice?.finish_reason === 'content_filter' ? 'refusal' : 'end_turn',
          parsed_output: content ? (JSON.parse(content) as unknown) : null,
        };
      },
    },
  };
}

function classifyAnthropicError(err: unknown, signal?: AbortSignal): string {
  if (err instanceof GeminiError) {
    return err.reason;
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
  if (signal?.aborted) {
    return 'aborted';
  }
  return 'unexpected_error';
}

export class BotBrain {
  private readonly descriptions: CardDescriptionsCatalog | null;
  private readonly model: string;
  private readonly timeoutMs: number;
  private readonly maxAiCallsPerRoom: number;
  private readonly client: BotAnthropicClient | null;
  private readonly rng: RngFn;
  private readonly logger: (line: string) => void;
  private readonly aiCallsByRoom = new Map<string, number>();

  constructor(options: BotBrainOptions) {
    this.descriptions = options.descriptions;
    const anthropicKey = options.apiKey?.trim();
    const geminiKey = options.geminiApiKey?.trim();
    const useGemini = !options.client && !anthropicKey && Boolean(geminiKey);
    this.model = useGemini
      ? options.geminiModel?.trim() || DEFAULT_GEMINI_MODEL
      : options.model?.trim() || DEFAULT_BOT_AI_MODEL;
    this.timeoutMs = Math.max(100, options.timeoutMs ?? DEFAULT_BOT_AI_TIMEOUT_MS);
    this.maxAiCallsPerRoom = Math.max(
      0,
      options.maxAiCallsPerRoom ?? DEFAULT_BOT_AI_MAX_CALLS_PER_ROOM,
    );
    this.rng = options.rng ?? defaultRng;
    this.logger = options.logger ?? ((line) => console.log(line));

    const enabled = options.enabled ?? true;
    if (!enabled) {
      this.client = null;
    } else if (options.client) {
      this.client = options.client;
    } else if (anthropicKey) {
      this.client = new Anthropic({
        apiKey: anthropicKey,
        maxRetries: AI_MAX_RETRIES,
      });
    } else if (useGemini && geminiKey) {
      this.client = createGeminiClient(geminiKey);
    } else {
      this.client = null;
    }
  }

  public isAiEnabled(): boolean {
    return this.client !== null;
  }

  public get modelName(): string {
    return this.model;
  }

  public hasDescriptions(): boolean {
    return this.descriptions !== null && Object.keys(this.descriptions).length > 0;
  }

  public getRoomAiCallCount(roomId: string): number {
    return this.aiCallsByRoom.get(roomId) ?? 0;
  }

  public clearRoom(roomId: string): void {
    this.aiCallsByRoom.delete(roomId);
  }

  public logDecision(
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

  public chooseClueFallback(hand: readonly string[], usedClues: readonly string[]): BotClueChoice {
    return chooseClueHeuristic(hand, this.descriptions, usedClues, this.rng);
  }

  public chooseDecoysFallback(hand: readonly string[], clue: string, count: number): string[] {
    return chooseDecoysHeuristic(hand, clue, count, this.descriptions, this.rng);
  }

  public chooseVoteFallback(candidates: readonly string[], clue: string): string {
    return chooseVoteHeuristic(candidates, clue, this.descriptions, this.rng);
  }

  private tryConsumeRoomQuota(
    roomId: string | undefined,
    botName: string | undefined,
    decision: BotDecisionType,
  ): boolean {
    if (!roomId) {
      return this.maxAiCallsPerRoom > 0;
    }
    const used = this.aiCallsByRoom.get(roomId) ?? 0;
    if (used >= this.maxAiCallsPerRoom) {
      this.logDecision(botName, decision, 0, 'fallback:room_cap');
      return false;
    }
    this.aiCallsByRoom.set(roomId, used + 1);
    return true;
  }

  private async runStructuredCall<T>(args: {
    decision: BotDecisionType;
    botName?: string;
    roomId?: string;
    effort: 'low' | 'medium';
    format: Anthropic.Messages.JSONOutputFormat;
    schema: z4.ZodType<T>;
    userPrompt: string;
    signal?: AbortSignal;
    timeoutMs?: number;
  }): Promise<{ ok: true; data: T; elapsedMs: number } | { ok: false; reason: string; elapsedMs: number }> {
    if (!this.client) {
      return { ok: false, reason: 'disabled', elapsedMs: 0 };
    }

    const startedAt = Date.now();
    const requestTimeout = Math.max(100, args.timeoutMs ?? this.timeoutMs);

    try {
      const response = await this.client.messages.parse(
        {
          model: this.model,
          max_tokens: AI_MAX_TOKENS,
          system: SYSTEM_PROMPT_BLOCKS,
          messages: [{ role: 'user', content: args.userPrompt }],
          output_config: {
            effort: args.effort,
            format: args.format,
          },
        },
        {
          timeout: requestTimeout,
          maxRetries: AI_MAX_RETRIES,
          ...(args.signal ? { signal: args.signal } : {}),
        },
      );

      const elapsedMs = Date.now() - startedAt;

      if (response.stop_reason === 'refusal') {
        return { ok: false, reason: 'refusal', elapsedMs };
      }

      if (response.parsed_output === null || response.parsed_output === undefined) {
        return { ok: false, reason: 'null_output', elapsedMs };
      }

      const validated = args.schema.safeParse(response.parsed_output);
      if (!validated.success) {
        return { ok: false, reason: 'invalid_schema', elapsedMs };
      }

      return { ok: true, data: validated.data, elapsedMs };
    } catch (err) {
      const elapsedMs = Date.now() - startedAt;
      return {
        ok: false,
        reason: classifyAnthropicError(err, args.signal),
        elapsedMs,
      };
    }
  }

  public async chooseClue(input: ChooseClueInput): Promise<BotClueChoice> {
    const { hand, usedClues, botName, roomId, signal, timeoutMs } = input;
    if (hand.length === 0) {
      throw new Error('Cannot choose a clue from an empty hand.');
    }

    if (!this.client || !hasAnyDescription(hand, this.descriptions)) {
      return this.chooseClueFallback(hand, usedClues);
    }

    if (!this.tryConsumeRoomQuota(roomId, botName, 'clue')) {
      return this.chooseClueFallback(hand, usedClues);
    }

    const userPrompt = [
      'Decision: STORYTELLER CLUE',
      'Choose 1 card from your hand and write one evocative Dixit clue for it.',
      '',
      'Your hand (allowed cardId values):',
      formatCardsForPrompt(hand, this.descriptions),
      '',
      'Clues already used in this room (do NOT repeat or closely duplicate any of these):',
      formatUsedCluesForPrompt(usedClues),
    ].join('\n');

    const result = await this.runStructuredCall({
      decision: 'clue',
      botName,
      roomId,
      effort: 'medium',
      format: CLUE_OUTPUT_FORMAT,
      schema: ClueOutputSchema,
      userPrompt,
      signal,
      timeoutMs,
    });

    if (!result.ok) {
      if (!signal?.aborted) {
        this.logDecision(botName, 'clue', result.elapsedMs, `fallback:${result.reason}`);
      }
      return this.chooseClueFallback(hand, usedClues);
    }

    const allowedHand = new Set(hand);
    if (!allowedHand.has(result.data.cardId)) {
      this.logDecision(botName, 'clue', result.elapsedMs, 'fallback:invalid_card_id');
      return this.chooseClueFallback(hand, usedClues);
    }

    const cleanedClue = cleanAiClue(result.data.clue);
    if (cleanedClue.length === 0 || cleanedClue.length > CLUE_MAX_LENGTH) {
      this.logDecision(botName, 'clue', result.elapsedMs, 'fallback:invalid_clue');
      return this.chooseClueFallback(hand, usedClues);
    }

    const usedSet = normalizeUsedClues(usedClues);
    if (usedSet.has(cleanedClue.toLowerCase())) {
      this.logDecision(botName, 'clue', result.elapsedMs, 'fallback:duplicate_clue');
      return this.chooseClueFallback(hand, usedClues);
    }

    this.logDecision(botName, 'clue', result.elapsedMs, 'ok');
    return {
      cardId: result.data.cardId,
      clue: cleanedClue,
    };
  }

  public async chooseDecoys(input: ChooseDecoysInput): Promise<string[]> {
    const { hand, clue, count, usedClues, botName, roomId, signal, timeoutMs } = input;
    if (count <= 0 || hand.length === 0) {
      return [];
    }

    const uniqueHand = [...new Set(hand)];
    const needed = Math.min(count, uniqueHand.length);

    if (!this.client || !hasAnyDescription(uniqueHand, this.descriptions)) {
      return this.chooseDecoysFallback(uniqueHand, clue, needed);
    }

    if (!this.tryConsumeRoomQuota(roomId, botName, 'decoy')) {
      return this.chooseDecoysFallback(uniqueHand, clue, needed);
    }

    const userPrompt = [
      'Decision: CHOOSE DECOY CARDS',
      `The Storyteller's clue is: "${sanitizeText(clue)}"`,
      `Choose exactly ${needed} distinct card${needed === 1 ? '' : 's'} from your hand that best fit this clue to attract votes.`,
      '',
      'Your hand (allowed cardId values):',
      formatCardsForPrompt(uniqueHand, this.descriptions),
      ...(usedClues && usedClues.length > 0
        ? ['', 'Past clues in this room (for context):', formatUsedCluesForPrompt(usedClues)]
        : []),
    ].join('\n');

    const result = await this.runStructuredCall({
      decision: 'decoy',
      botName,
      roomId,
      effort: 'low',
      format: DECOYS_OUTPUT_FORMAT,
      schema: DecoysOutputSchema,
      userPrompt,
      signal,
      timeoutMs,
    });

    if (!result.ok) {
      if (!signal?.aborted) {
        this.logDecision(botName, 'decoy', result.elapsedMs, `fallback:${result.reason}`);
      }
      return this.chooseDecoysFallback(uniqueHand, clue, needed);
    }

    const allowedHand = new Set(uniqueHand);
    const chosen = result.data.cardIds;
    const isValid =
      chosen.length === needed &&
      new Set(chosen).size === needed &&
      chosen.every((id) => allowedHand.has(id));

    if (!isValid) {
      this.logDecision(botName, 'decoy', result.elapsedMs, 'fallback:invalid_card_ids');
      return this.chooseDecoysFallback(uniqueHand, clue, needed);
    }

    this.logDecision(botName, 'decoy', result.elapsedMs, 'ok');
    return [...chosen];
  }

  public async chooseVote(input: ChooseVoteInput): Promise<string> {
    const { candidates, clue, usedClues, botName, roomId, signal, timeoutMs } = input;
    if (candidates.length === 0) {
      throw new Error('Cannot choose a vote from empty candidates.');
    }

    const uniqueCandidates = [...new Set(candidates)];

    if (!this.client || !hasAnyDescription(uniqueCandidates, this.descriptions)) {
      return this.chooseVoteFallback(uniqueCandidates, clue);
    }

    if (!this.tryConsumeRoomQuota(roomId, botName, 'vote')) {
      return this.chooseVoteFallback(uniqueCandidates, clue);
    }

    const userPrompt = [
      "Decision: VOTE FOR THE STORYTELLER'S CARD",
      `The Storyteller's clue is: "${sanitizeText(clue)}"`,
      "Choose the 1 card from the eligible revealed cards below that is most likely the Storyteller's card.",
      '',
      'Eligible revealed cards (allowed cardId values; your own submissions are excluded):',
      formatCardsForPrompt(uniqueCandidates, this.descriptions),
      ...(usedClues && usedClues.length > 0
        ? ['', 'Past clues in this room (for context):', formatUsedCluesForPrompt(usedClues)]
        : []),
    ].join('\n');

    const result = await this.runStructuredCall({
      decision: 'vote',
      botName,
      roomId,
      effort: 'low',
      format: VOTE_OUTPUT_FORMAT,
      schema: VoteOutputSchema,
      userPrompt,
      signal,
      timeoutMs,
    });

    if (!result.ok) {
      if (!signal?.aborted) {
        this.logDecision(botName, 'vote', result.elapsedMs, `fallback:${result.reason}`);
      }
      return this.chooseVoteFallback(uniqueCandidates, clue);
    }

    const allowedCandidates = new Set(uniqueCandidates);
    if (!allowedCandidates.has(result.data.cardId)) {
      this.logDecision(botName, 'vote', result.elapsedMs, 'fallback:invalid_card_id');
      return this.chooseVoteFallback(uniqueCandidates, clue);
    }

    this.logDecision(botName, 'vote', result.elapsedMs, 'ok');
    return result.data.cardId;
  }
}
