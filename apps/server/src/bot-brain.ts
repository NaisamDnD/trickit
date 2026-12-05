import { randomInt } from 'node:crypto';
import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import * as z4 from 'zod';
import { CLUE_MAX_LENGTH, sanitizeText, type BotDifficulty } from '@lick-it/shared';
import { getRequiredSubmissions } from '@lick-it/game-engine';
import { BOT_CLUES, normalizeClueForDedup } from './bots.js';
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
  usedClues?: readonly string[];
  difficulty?: BotDifficulty;
  botName?: string;
  roomId?: string;
  signal?: AbortSignal;
  timeoutMs?: number;
}

export interface ChooseVoteInput {
  candidates: readonly string[];
  clue: string;
  usedClues?: readonly string[];
  difficulty?: BotDifficulty;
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
  /** Google AI Studio key; preferred over Anthropic when set. */
  geminiApiKey?: string;
  geminiModel?: string;
  enabled?: boolean;
  timeoutMs?: number;
  maxAiCallsPerRoom?: number;
  maxAiCallsPerHour?: number;
  maxConcurrentAiCalls?: number;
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
- Step 2 (Decoys): Each non-storyteller selects 1 decoy card from their hand (or ${getRequiredSubmissions(3, false)} cards in a 3-player game) that fits the clue in hopes of attracting votes.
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

const AI_MAX_TOKENS = 1024;
const AI_MAX_RETRIES = 0;
const MAX_PROMPT_USED_CLUES = 30;
export const DEFAULT_BOT_AI_MAX_CALLS_PER_HOUR = 600;
export const DEFAULT_BOT_AI_MAX_CONCURRENT = 3;
const GLOBAL_BUDGET_WINDOW_MS = 3_600_000;
const CIRCUIT_RATE_LIMIT_BACKOFF_MS = [60_000, 300_000, 1_800_000] as const;
const CIRCUIT_AUTH_COOLDOWN_MS = 1_800_000;
const CIRCUIT_MAX_RETRY_AFTER_MS = 3_600_000;
const GEMINI_503_BACKOFF_MIN_MS = 500;
const GEMINI_503_BACKOFF_MAX_MS = 1_000;
export const DECOY_JITTER_BY_DIFFICULTY: Record<BotDifficulty, number> = {
  easy: 2.5,
  normal: 0.75,
  hard: 0.2,
};
export const VOTE_JITTER_BY_DIFFICULTY: Record<BotDifficulty, number> = {
  easy: 1.8,
  normal: 1.25,
  hard: 1.0,
};
export const VOTE_MISREAD_CHANCE_BY_DIFFICULTY: Record<BotDifficulty, number> = {
  easy: 0.52,
  normal: 0.42,
  hard: 0.34,
};

const ClueOutputSchema = z4.object({
  cardId: z4.string().describe('Exact card ID selected from your hand'),
  clue: z4.string().describe(`Evocative Dixit clue (typically 1-6 words, max ${CLUE_MAX_LENGTH} characters)`),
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

type ThemeKind = 'abstract' | 'countable' | 'plural' | 'gerund' | 'phrase';

function capitalizeFirst(text: string): string {
  if (!text) {
    return text;
  }
  return text[0]!.toUpperCase() + text.slice(1);
}

function indefiniteArticle(phrase: string): 'a' | 'an' {
  const firstWord = phrase.trim().split(/[\s-]+/)[0]?.toLowerCase() ?? '';
  if (!firstWord) {
    return 'a';
  }
  if (/^(?:hour|honest|honor|honour|heir|herb)/.test(firstWord)) {
    return 'an';
  }
  if (/^(?:uni|use|usu|utop|eu|one|once|ukulele|uran|uber)/.test(firstWord)) {
    return 'a';
  }
  return /^[aeiou]/.test(firstWord) ? 'an' : 'a';
}

function withArticle(phrase: string): string {
  return `${indefiniteArticle(phrase)} ${phrase}`;
}

function withCapitalizedArticle(phrase: string): string {
  return `${capitalizeFirst(indefiniteArticle(phrase))} ${phrase}`;
}

const NON_PLURAL_S_WORDS = new Set([
  'chaos',
  'cosmos',
  'ethos',
  'pathos',
  'mythos',
  'logos',
  'atlas',
  'canvas',
  'compass',
  'glass',
  'grass',
  'moss',
  'focus',
  'lotus',
  'cactus',
  'circus',
  'chorus',
  'genius',
  'radius',
  'status',
  'campus',
  'citrus',
  'walrus',
  'pegasus',
  'icarus',
  'patronus',
  'abacus',
  'octopus',
  'colossus',
  'apparatus',
  'hiatus',
  'nexus',
  'exodus',
  'versus',
  'venus',
  'iris',
  'oasis',
  'crisis',
  'thesis',
  'basis',
  'axis',
  'nemesis',
  'genesis',
  'metamorphosis',
  'paris',
  'atlantis',
  'solaris',
  'polaris',
  'chrysalis',
  'trellis',
  'metropolis',
  'mantis',
  'ibis',
  'debris',
  'news',
  'series',
  'species',
  'lens',
  'woods',
]);

const IRREGULAR_PLURALS = new Set([
  'children',
  'people',
  'men',
  'women',
  'feet',
  'teeth',
  'mice',
  'geese',
]);

function isPluralWord(rawWord: string): boolean {
  const word = rawWord.toLowerCase();
  if (IRREGULAR_PLURALS.has(word)) {
    return true;
  }
  if (word.length < 4 || !word.endsWith('s')) {
    return false;
  }
  if (NON_PLURAL_S_WORDS.has(word)) {
    return false;
  }
  if (/(?:ss|ness|less|ous|ics|sis|tus|pus|cus|mus|nus|rus|bus|gas)$/.test(word)) {
    return false;
  }
  return true;
}

const NON_GERUND_ING_WORDS = new Set([
  'thing',
  'king',
  'ring',
  'wing',
  'spring',
  'string',
  'morning',
  'evening',
  'ceiling',
  'building',
  'wedding',
  'blessing',
  'nothing',
  'everything',
  'something',
  'anything',
  'offspring',
  'darling',
  'sterling',
  'lightning',
  'sibling',
  'homecoming',
]);

const GERUND_FOLLOWING_PARTICLES = new Set([
  'up',
  'down',
  'out',
  'in',
  'on',
  'off',
  'away',
  'back',
  'go',
  'together',
  'alone',
  'within',
  'someone',
  'home',
  'still',
  'free',
  'high',
  'low',
  'forward',
  'apart',
  'closer',
]);

const TRANSITIVE_GERUNDS = new Set([
  'chasing',
  'tracking',
  'seeking',
  'carrying',
  'climbing',
  'gathering',
  'hiding',
  'counting',
  'leaving',
  'missing',
  'making',
  'keeping',
  'finding',
  'holding',
  'building',
  'breaking',
  'crossing',
  'catching',
  'losing',
  'learning',
  'forgetting',
  'remembering',
  'tending',
  'weaving',
  'planting',
  'mending',
  'sharing',
  'giving',
  'taking',
  'saving',
  'facing',
  'playing',
  'telling',
  'watching',
  'reading',
  'writing',
  'choosing',
  'laying',
  'packing',
  'protecting',
  'guarding',
  'cradling',
  'taming',
  'escaping',
  'embracing',
  'releasing',
  'navigating',
  'measuring',
  'exploring',
  'discovering',
  'rebuilding',
  'untangling',
  'preserving',
  'honoring',
  'celebrating',
  'welcoming',
  'inviting',
  'following',
  'defying',
  'accepting',
  'trusting',
  'questioning',
  'imagining',
  'forgiving',
  'witnessing',
  'balancing',
  'bridging',
  'anchoring',
  'sheltering',
  'nurturing',
  'awakening',
  'transforming',
  'outgrowing',
  'overcoming',
  'surrendering',
  'wandering',
  'daydreaming',
  'mourning',
  'worldbuilding',
]);

const ABSTRACT_NOUN_WORDS = new Set([
  'hope',
  'love',
  'peace',
  'time',
  'fate',
  'joy',
  'sorrow',
  'grief',
  'fear',
  'grace',
  'pride',
  'greed',
  'mercy',
  'magic',
  'wonder',
  'memory',
  'silence',
  'warmth',
  'wealth',
  'comfort',
  'order',
  'chaos',
  'trust',
  'faith',
  'truth',
  'beauty',
  'balance',
  'freedom',
  'wisdom',
  'safety',
  'power',
  'glory',
  'destiny',
  'mystery',
  'harmony',
  'alchemy',
  'nostalgia',
  'melancholy',
  'paranoia',
  'ephemera',
  'wanderlust',
  'teamwork',
  'hygge',
  'kintsugi',
  'survival',
  'escape',
  'patience',
  'courage',
  'marriage',
  'heritage',
  'nature',
  'pleasure',
  'leisure',
  'pressure',
  'failure',
  'rapture',
  'culture',
  'discipline',
  'solitude',
  'music',
  'weather',
  'innocence',
  'perspective',
  'legacy',
  'vanity',
  'luxury',
  'duty',
  'envy',
  'luck',
  'rest',
  'sleep',
  'play',
  'work',
  'art',
  'life',
  'death',
  'light',
  'shadow',
  'night',
  'winter',
  'summer',
  'spring',
  'autumn',
  'rain',
  'snow',
  'fire',
  'water',
  'air',
  'earth',
  'nature',
  'history',
  'poetry',
  'drama',
  'comedy',
  'tragedy',
  'irony',
  'satire',
  'myth',
  'folklore',
  'science',
  'chance',
  'knowledge',
  'adventure',
  'duality',
  'rivalry',
  'ancestry',
  'mastery',
  'discovery',
  'synesthesia',
  'suspense',
  'romance',
  'stillness',
  'longing',
  'awe',
  'triumph',
  'danger',
  'childhood',
  'news',
]);

const PROPER_OR_SPECIAL_THEMES = new Set([
  'aladdin',
  'magritte',
  'pinocchio',
  'rumpelstiltskin',
  'narnia',
  'thumbelina',
  'nevermore',
  'patronus',
  'stargate',
  'checkmate',
  'all-seeing',
  'adrift',
  'bittersweet',
  'homeward bound',
  'young at heart',
  'long distance',
  'escape reality',
  'huckleberry finn',
  'mother nature',
  'worlds apart',
  'opposites attract',
]);

const ADJECTIVE_LIKE_SUFFIX = /(?:ful|less|ous|ive|able|ible|ish|ic|ical|ed)$/;
const CLAUSE_OR_PREP_PATTERN =
  /\b(?:in|of|on|at|to|for|from|with|without|over|under|into|onto|between|through|against|above|below|behind|beyond|amid|within|across|around|after|before|out|up|down|off|about|as|by|and|or|but|that|who|where|when|than|vs|versus|is|are|was|were|be|finds|runneth|glitters|makes|takes|goes|comes|stays|keeps|never|always|all|every|no|not|your|my|our|their|you|me|us|it|someone|nothing|everything|nowhere|somewhere|too|very)\b/i;

function isAbstractNounWord(word: string): boolean {
  const lower = word.toLowerCase();
  if (ABSTRACT_NOUN_WORDS.has(lower)) {
    return true;
  }
  return /(?:tion|sion|ment|ness|ity|ance|ence|ism|ship|hood|logy|dom|tude|sis)$/.test(
    lower,
  );
}

function classifyTheme(rawTheme: string): { kind: ThemeKind; phrase: string } | null {
  const cleaned = sanitizeText(rawTheme)
    .replace(/[.!?,;:]+$/g, '')
    .trim()
    .toLowerCase();
  if (cleaned.length < 2) {
    return null;
  }

  const words = cleaned.split(/\s+/);
  const firstWord = words[0]!;
  const lastWord = words[words.length - 1]!;

  if (PROPER_OR_SPECIAL_THEMES.has(cleaned)) {
    return { kind: 'phrase', phrase: cleaned };
  }

  // Detect true gerund phrases (excluding participle-adjective + noun like "fleeting time")
  const firstIsIng =
    firstWord.length >= 5 &&
    firstWord.endsWith('ing') &&
    !NON_GERUND_ING_WORDS.has(firstWord);
  if (firstIsIng) {
    if (words.length === 1 && TRANSITIVE_GERUNDS.has(firstWord)) {
      return { kind: 'gerund', phrase: cleaned };
    }
    if (
      words.length === 2 &&
      (GERUND_FOLLOWING_PARTICLES.has(words[1]!) || TRANSITIVE_GERUNDS.has(firstWord))
    ) {
      return { kind: 'gerund', phrase: cleaned };
    }
    if (
      words.length >= 3 &&
      (CLAUSE_OR_PREP_PATTERN.test(cleaned) || TRANSITIVE_GERUNDS.has(firstWord))
    ) {
      return { kind: 'gerund', phrase: cleaned };
    }
  }

  if (
    words.length >= 3 ||
    /^(?:the|a|an)\s+/.test(cleaned) ||
    CLAUSE_OR_PREP_PATTERN.test(cleaned) ||
    cleaned.includes("'")
  ) {
    return { kind: 'phrase', phrase: cleaned };
  }

  if (isPluralWord(lastWord)) {
    return { kind: 'plural', phrase: cleaned };
  }

  if (isAbstractNounWord(lastWord)) {
    return { kind: 'abstract', phrase: cleaned };
  }

  if (ADJECTIVE_LIKE_SUFFIX.test(lastWord)) {
    return { kind: 'phrase', phrase: cleaned };
  }

  return { kind: 'countable', phrase: cleaned };
}

const SKIP_MOOD_WORDS = new Set(['fairytale', 'fairy-tale', 'longing', 'coastal', 'elemental']);

function extractMoodAdjectives(rawMood: string): string[] {
  const cleaned = sanitizeText(rawMood).toLowerCase();
  if (!cleaned) {
    return [];
  }
  if (cleaned.includes(',')) {
    return cleaned
      .split(',')
      .map((part) => part.trim())
      .filter((w) => /^[a-z]+(?:-[a-z]+)?$/.test(w) && w.length >= 3 && !SKIP_MOOD_WORDS.has(w));
  }
  const parts = cleaned.split(/\s+/).filter((w) => /^[a-z]+(?:-[a-z]+)?$/.test(w));
  const adjectives = parts.length >= 2 ? parts.slice(0, -1) : parts;
  return adjectives.filter((w) => w.length >= 3 && !SKIP_MOOD_WORDS.has(w));
}

const UNCOUNTABLE_OR_SKIP_KEYWORDS = new Set([
  'snow',
  'rain',
  'mist',
  'fog',
  'water',
  'ice',
  'sand',
  'dust',
  'grass',
  'moss',
  'fire',
  'smoke',
  'steam',
  'light',
  'sunlight',
  'moonlight',
  'starlight',
  'darkness',
  'night',
  'evening',
  'morning',
  'dawn',
  'dusk',
  'twilight',
  'winter',
  'summer',
  'autumn',
  'spring',
  'weather',
  'wind',
  'air',
  'gold',
  'silver',
  'brass',
  'copper',
  'bronze',
  'iron',
  'wood',
  'stone',
  'marble',
  'glass',
  'paper',
  'silk',
  'velvet',
  'lace',
  'wool',
  'ink',
  'paint',
  'music',
  'clockwork',
  'machinery',
  'architecture',
  'furniture',
  'treasure',
  'magic',
  'nature',
  'space',
  'time',
  'balance',
  'indigo',
  'crimson',
  'turquoise',
  'amber',
  'emerald',
  'violet',
  'glow',
  'rust',
  'marching',
  'balanced',
  'watching',
  'mechanical',
  'floating',
  'falling',
  'glowing',
  'shining',
  'standing',
  'sitting',
  'running',
  'flying',
  'walking',
  'playing',
  'sleeping',
  'heights',
  'woods',
  'venice',
  'vintage',
  'palette',
  'sky',
  'horizon',
  'silhouette',
  'atmosphere',
  'background',
  'aesthetic',
  'scenery',
  'landscape',
  'contrast',
  'symmetry',
  'reflection',
  'perspective',
  'interior',
  'exterior',
]);

function extractConcreteKeywords(
  rawKeywords: readonly string[],
): { singular: string[]; plural: string[] } {
  const singular: string[] = [];
  const plural: string[] = [];

  // Slightly prefer secondary keywords (indices >= 1) so clues feel less literal
  const ordered = rawKeywords.length > 2 ? [...rawKeywords.slice(1), rawKeywords[0]!] : [...rawKeywords];

  for (const raw of ordered) {
    const cleaned = sanitizeText(raw)
      .replace(/[.!?,;:]+$/g, '')
      .trim()
      .toLowerCase();
    if (!cleaned || cleaned.length < 3 || cleaned.includes("'") || CLAUSE_OR_PREP_PATTERN.test(cleaned)) {
      continue;
    }
    const words = cleaned.split(/\s+/);
    if (words.length > 2) {
      continue;
    }
    const lastWord = words[words.length - 1]!;
    if (
      UNCOUNTABLE_OR_SKIP_KEYWORDS.has(lastWord) ||
      UNCOUNTABLE_OR_SKIP_KEYWORDS.has(cleaned) ||
      lastWord.endsWith('ing') ||
      ADJECTIVE_LIKE_SUFFIX.test(lastWord)
    ) {
      continue;
    }
    if (isPluralWord(lastWord)) {
      plural.push(cleaned);
    } else {
      singular.push(cleaned);
    }
  }

  return { singular, plural };
}

// --- Clue template groups (234 total varied, grammatically matched templates) ---

const ABSTRACT_THEME_TEMPLATES: readonly ((t: string) => string)[] = [
  (t) => `Where ${t} goes to sleep`,
  (t) => `The weight of ${t}`,
  (t) => `A pocketful of ${t}`,
  (t) => `How ${t} sounds at night`,
  (t) => `What ${t} leaves behind`,
  (t) => `The color of ${t}`,
  (t) => `The geography of ${t}`,
  (t) => `A museum of ${t}`,
  (t) => `The quiet side of ${t}`,
  (t) => `Small doses of ${t}`,
  (t) => `Halfway to ${t}`,
  (t) => `The temperature of ${t}`,
  (t) => `A rumor of ${t}`,
  (t) => `The grammar of ${t}`,
  (t) => `The architecture of ${t}`,
  (t) => `A souvenir of ${t}`,
  (t) => `Not quite ${t}`,
  (t) => `Too much ${t}`,
  (t) => `A recipe for ${t}`,
  (t) => `Letters addressed to ${t}`,
  (t) => `An apology to ${t}`,
  (t) => `When ${t} knocks twice`,
  (t) => `What ${t} tastes like`,
  (t) => `The currency of ${t}`,
  (t) => `What remains of ${t}`,
  (t) => `The shadow cast by ${t}`,
  (t) => `Built out of ${t}`,
  (t) => `Borrowed ${t}`,
  (t) => `The weather of ${t}`,
  (t) => `Where ${t} hides`,
  (t) => `A map drawn by ${t}`,
  (t) => `When ${t} wears a disguise`,
  (t) => `The last drop of ${t}`,
  (t) => `On the far side of ${t}`,
  (t) => `In the language of ${t}`,
  (t) => `The slow bloom of ${t}`,
  (t) => `A jar of ${t}`,
  (t) => `The quiet gravity of ${t}`,
  (t) => `Unfinished ${t}`,
  (t) => `Secondhand ${t}`,
  (t) => `Sunday ${t}`,
  (t) => `Late-night ${t}`,
  (t) => `Pocket-sized ${t}`,
  (t) => `The shape of ${t}`,
];

const COUNTABLE_THEME_TEMPLATES: readonly ((t: string) => string)[] = [
  (t) => `Looking for ${withArticle(t)}`,
  (t) => `Notes toward ${withArticle(t)}`,
  (t) => `Waiting on ${withArticle(t)}`,
  (t) => `Everything inside ${withArticle(t)}`,
  (t) => `A postcard from ${withArticle(t)}`,
  (t) => `The memory of ${withArticle(t)}`,
  (t) => `Halfway through ${withArticle(t)}`,
  (t) => `The promise of ${withArticle(t)}`,
  (t) => `A sketch of ${withArticle(t)}`,
  (t) => `Dreams of ${withArticle(t)}`,
  (t) => `The ghost of ${withArticle(t)}`,
  (t) => `Built like ${withArticle(t)}`,
  (t) => `Quietly becoming ${withArticle(t)}`,
  (t) => `Instructions for ${withArticle(t)}`,
  (t) => `The making of ${withArticle(t)}`,
  (t) => `Almost ${withArticle(t)}`,
  (t) => `Every ${t} has a price`,
  (t) => `Not your ordinary ${t}`,
  (t) => `One ${t} too many`,
  (t) => `The last ${t} in town`,
  (t) => `No map to this ${t}`,
  (t) => `${withCapitalizedArticle(t)}, left unattended`,
  (t) => `${withCapitalizedArticle(t)} at midnight`,
  (t) => `That ${t} again`,
];

const PLURAL_THEME_TEMPLATES: readonly ((t: string) => string)[] = [
  (t) => `Where ${t} go to sleep`,
  (t) => `A pocketful of ${t}`,
  (t) => `All these ${t}`,
  (t) => `Too many ${t}`,
  (t) => `Count the ${t}`,
  (t) => `A drawer full of ${t}`,
  (t) => `Built out of ${t}`,
  (t) => `Leftover ${t}`,
  (t) => `Collected ${t}`,
  (t) => `Borrowed ${t}`,
  (t) => `A quiet pile of ${t}`,
  (t) => `Trading in ${t}`,
  (t) => `The weight of ${t}`,
  (t) => `After all those ${t}`,
  (t) => `A jar of ${t}`,
  (t) => `Small ${t} in the dark`,
];

const GERUND_THEME_TEMPLATES: readonly ((g: string) => string)[] = [
  (g) => `The quiet art of ${g}`,
  (g) => `A Sunday spent ${g}`,
  (g) => `Practicing ${g}`,
  (g) => `Midnight lessons in ${g}`,
  (g) => `The small courage of ${g}`,
  (g) => `Half an hour of ${g}`,
  (g) => `A quiet afternoon of ${g}`,
  (g) => `Before ${g}`,
  (g) => `Right after ${g}`,
  (g) => `Too late for ${g}`,
  (g) => `Just enough time for ${g}`,
  (g) => `The slow work of ${g}`,
  (g) => `Caught in the middle of ${g}`,
  (g) => `A field guide to ${g}`,
  (g) => `Small rituals of ${g}`,
  (g) => `No one teaches you ${g}`,
  (g) => `In praise of ${g}`,
  (g) => `An afternoon dedicated to ${g}`,
  (g) => `Almost good at ${g}`,
  (g) => `Making peace with ${g}`,
  (g) => `The hidden joy of ${g}`,
  (g) => `The strange comfort of ${g}`,
  (g) => `Still learning the knack of ${g}`,
  (g) => `The gentle habit of ${g}`,
];

const PHRASE_THEME_TEMPLATES: readonly ((p: string) => string)[] = [
  (p) => capitalizeFirst(p),
  (p) => `${capitalizeFirst(p)}, after midnight`,
  (p) => `${capitalizeFirst(p)}, quietly`,
  (p) => `${capitalizeFirst(p)}, if you look closely`,
  (p) => `${capitalizeFirst(p)} — or close enough`,
  (p) => `${capitalizeFirst(p)}, in a dream`,
  (p) => `${capitalizeFirst(p)}, before sunrise`,
  (p) => `${capitalizeFirst(p)}, all over again`,
  (p) => `${capitalizeFirst(p)}, just for tonight`,
  (p) => `${capitalizeFirst(p)}, in another life`,
  (p) => `${capitalizeFirst(p)}, at the edge of sleep`,
  (p) => `${capitalizeFirst(p)}, without a sound`,
  (p) => `${capitalizeFirst(p)}, between heartbeats`,
  (p) => `${capitalizeFirst(p)}, while nobody watches`,
  (p) => `${capitalizeFirst(p)}, when the lights go out`,
  (p) => `${capitalizeFirst(p)}, one last time`,
  (p) => `${capitalizeFirst(p)}, on a rainy afternoon`,
  (p) => `${capitalizeFirst(p)}, in slow motion`,
  (p) => `${capitalizeFirst(p)}, as remembered later`,
  (p) => `${capitalizeFirst(p)}, more or less`,
  (p) => `${capitalizeFirst(p)}, out of season`,
  (p) => `${capitalizeFirst(p)}, behind closed eyes`,
  (p) => `${capitalizeFirst(p)}, by candlelight`,
  (p) => `${capitalizeFirst(p)}, half remembered`,
  (p) => `Chapter one: ${p}`,
  (p) => `Footnote: ${p}`,
];

const MOOD_TEMPLATES: readonly ((m: string) => string)[] = [
  (m) => `${capitalizeFirst(m)} on a Sunday`,
  (m) => `A little too ${m}`,
  (m) => `Quietly ${m}`,
  (m) => `Strangely ${m}`,
  (m) => `Almost ${m}`,
  (m) => `${capitalizeFirst(m)}, in the best way`,
  (m) => `${capitalizeFirst(m)} at 2 a.m.`,
  (m) => `${capitalizeFirst(m)} weather`,
  (m) => `Something ${m} this way comes`,
  (m) => `Too ${m} for words`,
  (m) => `${withCapitalizedArticle(m)} kind of Tuesday`,
  (m) => `Feeling ${m} again`,
  (m) => `${capitalizeFirst(m)}, like an old photograph`,
  (m) => `The ${m} hour`,
  (m) => `A little bit ${m}`,
  (m) => `Unreasonably ${m}`,
  (m) => `Secretly ${m}`,
  (m) => `${capitalizeFirst(m)} without trying`,
  (m) => `${capitalizeFirst(m)} after the rain`,
  (m) => `Delightfully ${m}`,
  (m) => `Suspiciously ${m}`,
  (m) => `Softly ${m}`,
  (m) => `${capitalizeFirst(m)} before sunrise`,
  (m) => `${capitalizeFirst(m)}, as usual`,
  (m) => `Just ${m} enough`,
  (m) => `${withCapitalizedArticle(m)} detour`,
  (m) => `${withCapitalizedArticle(m)} daydream`,
  (m) => `${withCapitalizedArticle(m)} goodbye`,
  (m) => `${withCapitalizedArticle(m)} confession`,
  (m) => `${withCapitalizedArticle(m)} intermission`,
  (m) => `${withCapitalizedArticle(m)} souvenir`,
  (m) => `${capitalizeFirst(m)} in the doorway`,
  (m) => `${capitalizeFirst(m)} by candlelight`,
  (m) => `${capitalizeFirst(m)}, against all odds`,
  (m) => `${capitalizeFirst(m)} at the end of the world`,
  (m) => `Something ${m} in the air`,
];

const SINGULAR_KEYWORD_TEMPLATES: readonly ((k: string) => string)[] = [
  (k) => `What the ${k} remembers`,
  (k) => `Forgotten beside ${withArticle(k)}`,
  (k) => `If ${withArticle(k)} could speak`,
  (k) => `The secret life of ${withArticle(k)}`,
  (k) => `Left under the ${k}`,
  (k) => `A promise kept by ${withArticle(k)}`,
  (k) => `Borrowed from ${withArticle(k)}`,
  (k) => `Waiting by the ${k}`,
  (k) => `Something hiding behind the ${k}`,
  (k) => `The shadow of ${withArticle(k)}`,
  (k) => `A lullaby for ${withArticle(k)}`,
  (k) => `Never trust ${withArticle(k)}`,
  (k) => `Notes found inside ${withArticle(k)}`,
  (k) => `Just ${withArticle(k)}, nothing else`,
  (k) => `One ${k} short of a miracle`,
  (k) => `Every ${k} tells a lie`,
  (k) => `Saved by ${withArticle(k)}`,
  (k) => `The weight of ${withArticle(k)}`,
  (k) => `A letter from the ${k}`,
  (k) => `Still thinking about that ${k}`,
  (k) => `Ask the ${k}`,
  (k) => `Follow the ${k}`,
  (k) => `Keep the ${k} close`,
  (k) => `The last ${k} on earth`,
];

const PLURAL_KEYWORD_TEMPLATES: readonly ((k: string) => string)[] = [
  (k) => `What the ${k} know`,
  (k) => `Counting ${k} until morning`,
  (k) => `A pocketful of ${k}`,
  (k) => `Where the ${k} gather`,
  (k) => `Left to the ${k}`,
  (k) => `Listening to the ${k}`,
  (k) => `A trail of ${k}`,
  (k) => `Too many ${k} for one room`,
  (k) => `Between the ${k}`,
  (k) => `All the ${k} nobody noticed`,
  (k) => `A language spoken by ${k}`,
  (k) => `Before the ${k} scatter`,
  (k) => `When ${k} fall silent`,
  (k) => `The quiet conspiracy of ${k}`,
  (k) => `Chasing ${k} in the dark`,
  (k) => `Borrowed ${k}`,
  (k) => `A jar of ${k}`,
  (k) => `Follow the ${k}`,
];

const MOOD_SINGULAR_KEYWORD_TEMPLATES: readonly ((m: string, k: string) => string)[] = [
  (m, k) => withCapitalizedArticle(`${m} ${k}`),
  (m, k) => `${withCapitalizedArticle(`${m} ${k}`)} at midnight`,
  (m, k) => `Only ${withArticle(`${m} ${k}`)}`,
  (m, k) => `The ${m} ${k}`,
  (m, k) => `${capitalizeFirst(m)}, like ${withArticle(k)}`,
  (m, k) => `${withCapitalizedArticle(`${m} ${k}`)} in the distance`,
  (m, k) => `Every ${m} ${k} has a secret`,
  (m, k) => `Notes on ${withArticle(`${m} ${k}`)}`,
  (m, k) => `Portrait of ${withArticle(`${m} ${k}`)}`,
  (m, k) => `Waiting for ${withArticle(`${m} ${k}`)}`,
];

const MOOD_PLURAL_KEYWORD_TEMPLATES: readonly ((m: string, k: string) => string)[] = [
  (m, k) => `${capitalizeFirst(m)} ${k}`,
  (m, k) => `${capitalizeFirst(m)} ${k} after dark`,
  (m, k) => `Too many ${m} ${k}`,
  (m, k) => `A handful of ${m} ${k}`,
];

const MOOD_ABSTRACT_THEME_TEMPLATES: readonly ((m: string, t: string) => string)[] = [
  (m, t) => `${withCapitalizedArticle(m)} sort of ${t}`,
  (m, t) => `${capitalizeFirst(t)}, softly ${m}`,
  (m, t) => `The ${m} side of ${t}`,
  (m, t) => `${capitalizeFirst(t)} in ${withArticle(m)} key`,
];

const ABSTRACT_THEME_SINGULAR_KW_TEMPLATES: readonly ((t: string, k: string) => string)[] = [
  (t, k) => `${capitalizeFirst(t)} and the ${k}`,
  (t, k) => `${capitalizeFirst(t)} beside the ${k}`,
  (t, k) => `Between ${t} and the ${k}`,
];

const ABSTRACT_THEME_PLURAL_KW_TEMPLATES: readonly ((t: string, k: string) => string)[] = [
  (t, k) => `${capitalizeFirst(t)} among the ${k}`,
];

export const HEURISTIC_CLUE_TEMPLATE_COUNT =
  ABSTRACT_THEME_TEMPLATES.length +
  COUNTABLE_THEME_TEMPLATES.length +
  PLURAL_THEME_TEMPLATES.length +
  GERUND_THEME_TEMPLATES.length +
  PHRASE_THEME_TEMPLATES.length +
  MOOD_TEMPLATES.length +
  SINGULAR_KEYWORD_TEMPLATES.length +
  PLURAL_KEYWORD_TEMPLATES.length +
  MOOD_SINGULAR_KEYWORD_TEMPLATES.length +
  MOOD_PLURAL_KEYWORD_TEMPLATES.length +
  MOOD_ABSTRACT_THEME_TEMPLATES.length +
  ABSTRACT_THEME_SINGULAR_KW_TEMPLATES.length +
  ABSTRACT_THEME_PLURAL_KW_TEMPLATES.length;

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

// Semantic concept clusters so abstract human clues match thematically related cards instead of scoring 0.
const CONCEPT_GROUPS: readonly (readonly string[])[] = [
  ['dream', 'sleep', 'surreal', 'inception', 'labyrinth', 'maze', 'illusion', 'mirage', 'subconscious', 'spiral', 'daydream', 'slumber', 'vision', 'fantasy', 'ethereal', 'reverie'],
  ['flight', 'fly', 'wing', 'icarus', 'sky', 'cloud', 'heaven', 'stairway', 'ascend', 'climb', 'ladder', 'soar', 'bird', 'feather', 'balloon', 'height', 'angel', 'celestial', 'float', 'airy', 'hubris'],
  ['time', 'clock', 'watch', 'hourglass', 'memory', 'nostalgia', 'deja', 'past', 'history', 'fleeting', 'ephemera', 'timeless', 'undo', 'ctrl', 'rewind', 'repeat', 'loop', 'echo', 'vintage', 'ancient', 'aged'],
  ['morning', 'monday', 'dawn', 'sunrise', 'awake', 'routine', 'beginning', 'coffee', 'teacup', 'fresh'],
  ['sunset', 'dusk', 'twilight', 'golden', 'hour', 'evening', 'amber', 'glow', 'warmth', 'horizon', 'sunlight', 'radiant'],
  ['midnight', 'night', 'moon', 'star', 'dark', 'lantern', 'candle', 'lamp', 'oil', 'vigil', 'shadow', 'nocturnal', 'starlight', 'moonlight'],
  ['mask', 'disguise', 'deception', 'imposter', 'syndrome', 'trojan', 'truman', 'show', 'stage', 'theatre', 'curtain', 'spotlight', 'actor', 'performance', 'facade', 'pretend', 'secret', 'hidden', 'trap', 'ambush'],
  ['mirror', 'reflection', 'twin', 'double', 'duality', 'symmetry', 'shadow', 'opposite', 'echo', 'split', 'identity', 'self'],
  ['fate', 'destiny', 'luck', 'chance', 'fortune', 'chaos', 'murphy', 'law', 'accident', 'misfortune', 'domino', 'butterfly', 'effect', 'cascade', 'ripple', 'consequence', 'dice', 'gamble', 'unpredictable'],
  ['fragile', 'delicate', 'card', 'house', 'tower', 'collapse', 'precarious', 'balance', 'glass', 'paper', 'brittle', 'fall', 'crumble', 'ruin'],
  ['pandora', 'box', 'chest', 'curiosity', 'mystery', 'secret', 'forbidden', 'unlock', 'key', 'door', 'portal', 'threshold', 'rabbit', 'white', 'hare', 'wonderland', 'burrow', 'fairytale', 'magic', 'enchant', 'wonder', 'myth', 'riddle'],
  ['paradox', 'catch', '22', 'dilemma', 'trap', 'cage', 'puzzle', 'jigsaw', 'labyrinth', 'maze', 'impossible', 'knot', 'tangle', 'stuck', 'circle'],
  ['ship', 'theseus', 'boat', 'sailboat', 'vessel', 'sail', 'voyage', 'journey', 'ocean', 'sea', 'harbor', 'compass', 'wander', 'adventure', 'escape', 'drift', 'lighthouse', 'tide', 'wave'],
  ['bridge', 'burn', 'farewell', 'goodbye', 'leave', 'depart', 'parting', 'sever', 'cross', 'ending', 'finale', 'swan', 'elegy', 'passing', 'letting'],
  ['fire', 'flame', 'burn', 'heat', 'fry', 'pan', 'ember', 'ash', 'spark', 'peril', 'danger', 'storm', 'lightning', 'tempest', 'trial', 'fierce'],
  ['music', 'song', 'melody', 'harmony', 'rhapsody', 'bohemian', 'opera', 'symphony', 'concert', 'violin', 'piano', 'instrument', 'note', 'rhythm', 'dance', 'ballet', 'lullaby', 'voice', 'chorus', 'swan', 'art', 'poetry', 'lyrical'],
  ['hope', 'silver', 'lining', 'optimism', 'rainbow', 'gleam', 'light', 'comfort', 'sanctuary', 'shelter', 'cozy', 'home', 'warmth', 'peace', 'serene', 'tranquil', 'gentle', 'calm', 'bliss', 'joy', 'elation', 'happy', 'nine'],
  ['wind', 'second', 'breeze', 'gust', 'breath', 'renewal', 'rebirth', 'resilience', 'courage', 'strength', 'persevere', 'revival', 'bloom', 'sprout', 'spring', 'growth', 'transform', 'metamorphosis', 'rebuild'],
  ['envy', 'greener', 'grass', 'meadow', 'pasture', 'fence', 'fomo', 'longing', 'yearning', 'desire', 'missing', 'solitude', 'lonely', 'alone', 'isolated', 'wistful', 'melancholy', 'sorrow', 'bittersweet', 'poignant', 'outside', 'window', 'distant'],
  ['greed', 'temptation', 'excess', 'bite', 'chew', 'appetite', 'feast', 'hunger', 'ambition', 'overwhelm', 'burden', 'heavy', 'treasure', 'gold', 'crown', 'opulent', 'luxury'],
  ['giant', 'huge', 'colossal', 'elephant', 'room', 'tiny', 'miniature', 'small', 'scale', 'oversized', 'awkward', 'obvious', 'silence', 'quiet', 'unspoken', 'interior'],
  ['stitch', 'thread', 'sew', 'needle', 'mend', 'repair', 'weave', 'tapestry', 'ribbon', 'fabric', 'knit', 'craft', 'patience', 'careful', 'kintsugi', 'fix'],
  ['forest', 'wood', 'tree', 'oak', 'garden', 'flower', 'wildflower', 'blossom', 'petal', 'leaf', 'vine', 'moss', 'nature', 'earth', 'wild', 'meadow', 'root', 'branch'],
  ['winter', 'snow', 'ice', 'frost', 'frozen', 'cold', 'autumn', 'fall', 'rain', 'mist', 'fog', 'weather', 'season'],
  ['child', 'childhood', 'innocence', 'playful', 'toy', 'dollhouse', 'carousel', 'carnival', 'circus', 'whimsical', 'storybook', 'book', 'library', 'page', 'story', 'imagination', 'wonder', 'curious', 'dreamer'],
  ['love', 'romance', 'romantic', 'heart', 'rose', 'tender', 'intimate', 'affection', 'warm', 'embrace', 'together', 'companion', 'bond', 'devotion', 'sweet'],
];

const CONCEPT_NEIGHBORS: ReadonlyMap<string, ReadonlySet<string>> = (() => {
  const map = new Map<string, Set<string>>();
  for (const group of CONCEPT_GROUPS) {
    const stems = [...new Set(group.map((word) => lightStem(word)).filter((s) => s.length >= 2))];
    for (const stem of stems) {
      let neighbors = map.get(stem);
      if (!neighbors) {
        neighbors = new Set<string>();
        map.set(stem, neighbors);
      }
      for (const other of stems) {
        if (other !== stem) {
          neighbors.add(other);
        }
      }
    }
  }
  return map;
})();

function computeConceptOverlap(
  clueTokens: readonly string[],
  fieldTokens: readonly string[],
): number {
  if (clueTokens.length === 0 || fieldTokens.length === 0) {
    return 0;
  }
  let score = 0;
  for (const clueToken of clueTokens) {
    if (tokenMatchStrength(clueToken, fieldTokens) >= 1) {
      continue;
    }
    const neighbors = CONCEPT_NEIGHBORS.get(clueToken);
    if (!neighbors) {
      continue;
    }
    let hits = 0;
    for (const target of fieldTokens) {
      if (neighbors.has(target)) {
        hits += 1;
      }
    }
    if (hits > 0) {
      // Cap per clue token so a broad concept cluster cannot outscore a direct match
      score += Math.min(1, 0.55 + (hits - 1) * 0.2);
    }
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

  score += computeConceptOverlap(clueTokens, themeTokens) * 0.9;
  score += computeConceptOverlap(clueTokens, moodTokens) * 0.7;
  score += computeConceptOverlap(clueTokens, keywordTokens) * 0.5;
  score += computeConceptOverlap(clueTokens, descTokens) * 0.25;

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
    const cleaned = normalizeClueForDedup(clue);
    if (cleaned.length > 0) {
      used.add(cleaned);
    }
  }
  return used;
}

function containsCardKeywordVerbatim(text: string, keywords: readonly string[]): boolean {
  const lower = text.toLowerCase();
  return keywords.some((kw) => {
    const cleanKw = sanitizeText(kw).toLowerCase();
    return cleanKw.length >= 4 && lower.includes(cleanKw);
  });
}

function buildCandidateCluesForCard(
  desc: CardDescription,
  rng: RngFn,
  difficulty: BotDifficulty = 'normal',
): string[] {
  const rankedThemes = rankThemesBySubtlety(desc, rng, difficulty);
  const classifiedThemesAll = rankedThemes
    .map((raw) => classifyTheme(raw))
    .filter((item): item is { kind: ThemeKind; phrase: string } => item !== null);
  const nonLiteralThemes = classifiedThemesAll.filter(
    (item) => !containsCardKeywordVerbatim(item.phrase, desc.keywords),
  );
  // On hard/normal, prefer themes that don't echo a concrete card keyword verbatim when alternatives exist
  const classifiedThemes =
    difficulty !== 'easy' && nonLiteralThemes.length > 0 ? nonLiteralThemes : classifiedThemesAll;

  const moodsAll = shuffleWithRng(extractMoodAdjectives(desc.mood), rng);
  const nonLiteralMoods = moodsAll.filter((m) => !containsCardKeywordVerbatim(m, desc.keywords));
  const moods = difficulty === 'hard' && nonLiteralMoods.length > 0 ? nonLiteralMoods : moodsAll;
  const { singular: singularKws, plural: pluralKws } = extractConcreteKeywords(desc.keywords);

  const weightedBuckets: Array<{ items: string[]; weight: number }> = [];

  // Bucket 1: Theme-driven clues using grammar-matched templates
  const themeClues: string[] = [];
  for (const { kind, phrase } of classifiedThemes) {
    const primaryTemplates =
      kind === 'abstract'
        ? ABSTRACT_THEME_TEMPLATES
        : kind === 'countable'
          ? COUNTABLE_THEME_TEMPLATES
          : kind === 'plural'
            ? PLURAL_THEME_TEMPLATES
            : kind === 'gerund'
              ? GERUND_THEME_TEMPLATES
              : PHRASE_THEME_TEMPLATES;

    // Combine matched templates with a shuffled slice of universal phrase templates
    const combined =
      kind === 'phrase'
        ? shuffleWithRng(PHRASE_THEME_TEMPLATES, rng)
        : shuffleWithRng([...primaryTemplates, ...PHRASE_THEME_TEMPLATES.slice(0, 6)], rng);

    for (const build of combined) {
      themeClues.push(build(phrase));
    }
  }

  // Bucket 2: Mood-driven clues
  const moodClues: string[] = [];
  for (const mood of moods) {
    for (const build of shuffleWithRng(MOOD_TEMPLATES, rng)) {
      moodClues.push(build(mood));
    }
  }

  // Bucket 3: Pure mood + abstract theme combos (no concrete keywords)
  const moodThemeClues: string[] = [];
  const abstractThemes = classifiedThemes
    .filter((t) => t.kind === 'abstract')
    .map((t) => t.phrase);
  for (const mood of moods) {
    for (const theme of abstractThemes.slice(0, 2)) {
      if (!theme.includes(mood)) {
        for (const build of shuffleWithRng(MOOD_ABSTRACT_THEME_TEMPLATES, rng)) {
          moodThemeClues.push(build(mood, theme));
        }
      }
    }
  }

  // Bucket 4: Keyword-embedding combos (used on easy, rarely on normal, never on hard)
  const keywordComboClues: string[] = [];
  const singleWordSingularKws = singularKws.filter((kw) => !kw.includes(' '));
  const singleWordPluralKws = pluralKws.filter((kw) => !kw.includes(' '));
  if (difficulty !== 'hard') {
    for (const mood of moods) {
      for (const kw of shuffleWithRng(singleWordSingularKws, rng).slice(0, 3)) {
        if (!kw.includes(mood)) {
          for (const build of shuffleWithRng(MOOD_SINGULAR_KEYWORD_TEMPLATES, rng)) {
            keywordComboClues.push(build(mood, kw));
          }
        }
      }
      for (const kw of shuffleWithRng(singleWordPluralKws, rng).slice(0, 2)) {
        if (!kw.includes(mood)) {
          for (const build of shuffleWithRng(MOOD_PLURAL_KEYWORD_TEMPLATES, rng)) {
            keywordComboClues.push(build(mood, kw));
          }
        }
      }
    }
    for (const theme of abstractThemes.slice(0, 2)) {
      for (const kw of shuffleWithRng(singularKws, rng).slice(0, 2)) {
        if (!theme.includes(kw) && !kw.includes(theme)) {
          for (const build of shuffleWithRng(ABSTRACT_THEME_SINGULAR_KW_TEMPLATES, rng)) {
            keywordComboClues.push(build(theme, kw));
          }
        }
      }
      for (const kw of shuffleWithRng(pluralKws, rng).slice(0, 2)) {
        if (!theme.includes(kw) && !kw.includes(theme)) {
          for (const build of shuffleWithRng(ABSTRACT_THEME_PLURAL_KW_TEMPLATES, rng)) {
            keywordComboClues.push(build(theme, kw));
          }
        }
      }
    }
  }

  // Bucket 5: Oblique concrete keyword clues (used on easy, down-weighted on normal, excluded on hard)
  const keywordClues: string[] = [];
  if (difficulty !== 'hard') {
    for (const kw of shuffleWithRng(singularKws, rng).slice(0, 3)) {
      for (const build of shuffleWithRng(SINGULAR_KEYWORD_TEMPLATES, rng)) {
        keywordClues.push(build(kw));
      }
    }
    for (const kw of shuffleWithRng(pluralKws, rng).slice(0, 2)) {
      for (const build of shuffleWithRng(PLURAL_KEYWORD_TEMPLATES, rng)) {
        keywordClues.push(build(kw));
      }
    }
  }

  const weights =
    difficulty === 'easy'
      ? { theme: 0.3, mood: 0.15, moodTheme: 0.05, keywordCombo: 0.25, keyword: 0.25 }
      : difficulty === 'hard'
        ? { theme: 0.48, mood: 0.32, moodTheme: 0.2, keywordCombo: 0, keyword: 0 }
        : { theme: 0.52, mood: 0.3, moodTheme: 0.14, keywordCombo: 0.02, keyword: 0.02 };

  // Pair each non-empty bucket directly with its own weight so missing buckets never shift weights
  const pushBucket = (items: string[], weight: number) => {
    if (items.length > 0 && weight > 0) {
      weightedBuckets.push({ items, weight });
    }
  };
  pushBucket(themeClues, weights.theme);
  pushBucket(moodClues, weights.mood);
  pushBucket(shuffleWithRng(moodThemeClues, rng), weights.moodTheme);
  pushBucket(shuffleWithRng(keywordComboClues, rng), weights.keywordCombo);
  pushBucket(shuffleWithRng(keywordClues, rng), weights.keyword);

  // Pick the leading bucket by weighted draw so variety across rounds feels natural
  const shuffledBuckets = shuffleWithRng(weightedBuckets, rng);
  const weightedOrder: string[][] = [];
  const totalWeight = shuffledBuckets.reduce((sum, b) => sum + b.weight, 0);
  let pickRoll = rng() * totalWeight;
  let primaryIdx = 0;
  for (let i = 0; i < shuffledBuckets.length; i += 1) {
    pickRoll -= shuffledBuckets[i]!.weight;
    if (pickRoll <= 0) {
      primaryIdx = i;
      break;
    }
  }
  if (shuffledBuckets.length > 0) {
    weightedOrder.push(shuffledBuckets[primaryIdx]!.items);
    for (let i = 0; i < shuffledBuckets.length; i += 1) {
      if (i !== primaryIdx) {
        weightedOrder.push(shuffledBuckets[i]!.items);
      }
    }
  }

  return weightedOrder.flat();
}

function rankThemesBySubtlety(
  description: CardDescription,
  rng: RngFn,
  difficulty: BotDifficulty = 'normal',
): string[] {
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
      if (difficulty === 'easy') {
        // Easy prefers more literal, headline themes
        const firstBonus = idx === 0 ? 0.6 : 0;
        const literalScore = literalOverlap * 1.5 + firstBonus + rng() * 0.4;
        return { theme, subtletyScore: literalScore };
      }
      const overlapPenalty = difficulty === 'hard' ? 5 : 3.5;
      const nonFirstBonus = idx > 0 ? (difficulty === 'hard' ? 1.0 : 0.6) : 0;
      const subtletyScore = -literalOverlap * overlapPenalty + nonFirstBonus + rng() * 0.4;
      return { theme, subtletyScore };
    })
    .sort((a, b) => b.subtletyScore - a.subtletyScore);

  return scored.map((entry) => entry.theme);
}

function pickUnusedFallbackClue(usedSet: ReadonlySet<string>, rng: RngFn): string {
  const freshBuiltins = BOT_CLUES.filter((c) => !usedSet.has(normalizeClueForDedup(c)));
  if (freshBuiltins.length > 0) {
    return pickWithRng(freshBuiltins, rng);
  }

  // Synthesize fresh evocative combinations if all built-in clues have been used
  const modifiers = shuffleWithRng(FALLBACK_CLUE_MODIFIERS, rng);
  const nouns = shuffleWithRng(FALLBACK_CLUE_NOUNS, rng);
  for (const mod of modifiers) {
    for (const noun of nouns) {
      const candidate = `${mod} ${noun}`;
      if (!usedSet.has(normalizeClueForDedup(candidate))) {
        return candidate;
      }
    }
  }

  for (let i = 1; i <= 10_000; i += 1) {
    const candidate = `Whispered tale #${i}`;
    if (!usedSet.has(normalizeClueForDedup(candidate))) {
      return candidate;
    }
  }
  return `Unspoken story ${Date.now()}`;
}

function hasRepeatedContentWord(clue: string): boolean {
  const words = clue
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(/\s+/);
  const seen = new Set<string>();
  for (const w of words) {
    if (w.length < 4 || STOP_WORDS.has(w)) {
      continue;
    }
    const stem = lightStem(w);
    if (seen.has(stem)) {
      return true;
    }
    seen.add(stem);
  }
  return false;
}

/**
 * Pure heuristic clue selector: builds an evocative, grammatically natural clue from a card's
 * themes, mood, or keywords without repeating any used clue. Falls back to built-in random
 * clues when descriptions are missing.
 */
export function chooseClueHeuristic(
  hand: readonly string[],
  descriptions: CardDescriptionsCatalog | null,
  usedClues: readonly string[],
  rng: RngFn = defaultRng,
  difficulty: BotDifficulty = 'normal',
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
      return (
        desc !== undefined &&
        (desc.themes.length > 0 || desc.mood.trim().length > 0 || desc.keywords.length > 0)
      );
    }),
    rng,
  );

  for (const cardId of describedCards) {
    const desc = getCardDescription(descriptions, cardId)!;
    const candidates = buildCandidateCluesForCard(desc, rng, difficulty);

    for (const rawCandidate of candidates) {
      const candidate = sanitizeText(rawCandidate);
      if (
        candidate.length >= 1 &&
        candidate.length <= CLUE_MAX_LENGTH &&
        !hasRepeatedContentWord(candidate) &&
        !usedSet.has(normalizeClueForDedup(candidate))
      ) {
        return { cardId, clue: candidate };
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
 * plus difficulty-scaled randomness. Falls back to random selection when descriptions are missing.
 */
export function chooseDecoysHeuristic(
  hand: readonly string[],
  clue: string,
  count: number,
  descriptions: CardDescriptionsCatalog | null,
  rng: RngFn = defaultRng,
  difficulty: BotDifficulty = 'normal',
): string[] {
  if (count <= 0 || hand.length === 0) {
    return [];
  }

  const uniqueHand = [...new Set(hand)];
  const needed = Math.min(count, uniqueHand.length);

  if (!hasAnyDescription(uniqueHand, descriptions)) {
    return shuffleWithRng(uniqueHand, rng).slice(0, needed);
  }

  const jitter = DECOY_JITTER_BY_DIFFICULTY[difficulty] ?? DECOY_JITTER_BY_DIFFICULTY.normal;
  const ranked = uniqueHand
    .map((cardId) => {
      const desc = getCardDescription(descriptions, cardId);
      const baseScore = desc ? scoreCardAgainstClue(desc, clue) : 0;
      return {
        cardId,
        score: baseScore + rng() * jitter,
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
  difficulty: BotDifficulty = 'normal',
): string {
  if (candidates.length === 0) {
    throw new Error('Cannot choose a vote from empty candidates.');
  }

  const uniqueCandidates = [...new Set(candidates)];
  if (!hasAnyDescription(uniqueCandidates, descriptions)) {
    return pickWithRng(uniqueCandidates, rng);
  }

  const jitter = VOTE_JITTER_BY_DIFFICULTY[difficulty] ?? VOTE_JITTER_BY_DIFFICULTY.normal;
  const ranked = uniqueCandidates
    .map((cardId) => {
      const desc = getCardDescription(descriptions, cardId);
      const baseScore = desc ? scoreCardAgainstClue(desc, clue) : 0;
      return {
        cardId,
        score: baseScore + rng() * jitter,
      };
    })
    .sort((a, b) => b.score - a.score);

  // Heuristic clues come from the card's own themes/mood/keywords, so a perfect voter always
  // finds it and the storyteller scores 0; bots sometimes misread onto ranked[1..3] based on difficulty.
  const misreadChance =
    VOTE_MISREAD_CHANCE_BY_DIFFICULTY[difficulty] ?? VOTE_MISREAD_CHANCE_BY_DIFFICULTY.normal;
  if (ranked.length > 1 && rng() < misreadChance) {
    const misreadPool = ranked.slice(1, Math.min(4, ranked.length));
    return pickWithRng(misreadPool, rng).cardId;
  }
  return ranked[0]!.cardId;
}

function difficultyGuidanceLine(
  decision: BotDecisionType,
  difficulty: BotDifficulty = 'normal',
): string {
  if (decision === 'clue') {
    if (difficulty === 'easy') {
      return 'Difficulty: Easy — give a more literal, straightforward clue that is easier for players to connect to your card.';
    }
    if (difficulty === 'hard') {
      return 'Difficulty: Hard — craft a subtle, layered clue that rewards careful interpretation without giving the card away.';
    }
    return 'Difficulty: Normal — aim for a balanced clue that some players can connect without making it obvious to everyone.';
  }
  if (decision === 'decoy') {
    if (difficulty === 'easy') {
      return 'Difficulty: Easy — pick a straightforward, surface-level decoy without overthinking subtle metaphors.';
    }
    if (difficulty === 'hard') {
      return 'Difficulty: Hard — pick the craftiest, most deceptive decoy that mirrors the clue’s deeper theme to draw votes.';
    }
    return 'Difficulty: Normal — pick a plausible decoy that naturally echoes the clue’s imagery or mood.';
  }
  if (difficulty === 'easy') {
    return 'Difficulty: Easy — vote casually on first impression rather than carefully dissecting every card.';
  }
  if (difficulty === 'hard') {
    return 'Difficulty: Hard — vote very carefully, look past obvious decoys, and pinpoint the Storyteller’s true inspiration.';
  }
  return 'Difficulty: Normal — weigh the clue thoughtfully and pick the card that feels most like the Storyteller’s.';
}

function buildCardAliases(
  cardIds: readonly string[],
  rng: RngFn,
  shuffleOrder: boolean,
): {
  entries: Array<{ alias: string; cardId: string }>;
  aliasToCardId: Map<string, string>;
} {
  const ordered = shuffleOrder ? shuffleWithRng(cardIds, rng) : [...cardIds];
  const entries: Array<{ alias: string; cardId: string }> = [];
  const aliasToCardId = new Map<string, string>();
  for (let i = 0; i < ordered.length; i += 1) {
    const alias = String(i + 1);
    const cardId = ordered[i]!;
    entries.push({ alias, cardId });
    aliasToCardId.set(alias, cardId);
  }
  return { entries, aliasToCardId };
}

function formatCardsForPrompt(
  entries: readonly { alias: string; cardId: string }[],
  descriptions: CardDescriptionsCatalog | null,
): string {
  return entries
    .map(({ alias, cardId }) => {
      const desc = getCardDescription(descriptions, cardId);
      if (!desc) {
        return `- ${alias}: (no description available)`;
      }
      return [
        `- ${alias}:`,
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
  return usedClues
    .slice(-MAX_PROMPT_USED_CLUES)
    .map((clue) => `- ${sanitizeText(clue)}`)
    .join('\n');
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
  constructor(
    public readonly reason: string,
    public readonly status?: number,
    public readonly retryAfterMs?: number,
  ) {
    super(reason);
  }
}

function parseRetryAfterMs(headerValue: string | null | undefined): number | undefined {
  if (!headerValue) {
    return undefined;
  }
  const trimmed = headerValue.trim();
  if (!trimmed) {
    return undefined;
  }
  if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
    const seconds = Number(trimmed);
    return Number.isFinite(seconds) ? Math.max(0, Math.round(seconds * 1000)) : undefined;
  }
  const parsedDate = Date.parse(trimmed);
  if (Number.isFinite(parsedDate)) {
    return Math.max(0, parsedDate - Date.now());
  }
  return undefined;
}

function stripMarkdownJsonFence(raw: string): string {
  const trimmed = raw.trim();
  const match = /^```(?:json)?\s*\r?\n?([\s\S]*?)\r?\n?```$/i.exec(trimmed);
  return match ? match[1]!.trim() : trimmed;
}

function createTimeoutAbortSignal(ms: number): { signal: AbortSignal; clear: () => void } {
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort(new DOMException('The operation was aborted due to timeout', 'TimeoutError'));
  }, ms);
  timer.unref?.();
  return {
    signal: controller.signal,
    clear: () => clearTimeout(timer),
  };
}

function sleepWithSignal(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) {
    return Promise.reject(signal.reason ?? new DOMException('Aborted', 'AbortError'));
  }
  return new Promise<void>((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal.reason ?? new DOMException('Aborted', 'AbortError'));
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

class ConcurrencySemaphore {
  private inFlight = 0;
  private readonly waiters: Array<() => void> = [];

  constructor(private readonly maxConcurrent: number) {}

  public async acquire(signal: AbortSignal): Promise<() => void> {
    if (signal.aborted) {
      throw signal.reason ?? new DOMException('Aborted', 'AbortError');
    }
    if (this.inFlight < this.maxConcurrent) {
      this.inFlight += 1;
      return this.createRelease();
    }
    await new Promise<void>((resolve, reject) => {
      const onGrant = () => {
        signal.removeEventListener('abort', onAbort);
        resolve();
      };
      const onAbort = () => {
        const idx = this.waiters.indexOf(onGrant);
        if (idx !== -1) {
          this.waiters.splice(idx, 1);
        }
        reject(signal.reason ?? new DOMException('Aborted', 'AbortError'));
      };
      signal.addEventListener('abort', onAbort, { once: true });
      this.waiters.push(onGrant);
    });
    return this.createRelease();
  }

  private createRelease(): () => void {
    let released = false;
    return () => {
      if (released) {
        return;
      }
      released = true;
      const next = this.waiters.shift();
      if (next) {
        // Transfer the in-flight slot atomically to the next queued caller
        next();
      } else {
        this.inFlight = Math.max(0, this.inFlight - 1);
      }
    };
  }
}

/** Gemini's OpenAI-compatible endpoint, shaped like `messages.parse` so the bot brain stays provider-agnostic. */
export function createGeminiClient(
  apiKey: string,
  fetchImpl: typeof fetch = fetch,
  rng: RngFn = defaultRng,
): BotAnthropicClient {
  return {
    messages: {
      parse: async (params, options) => {
        const system = Array.isArray(params.system)
          ? params.system.map((block) => block.text).join('\n')
          : (params.system ?? '');
        const format = params.output_config?.format;
        const timeout = createTimeoutAbortSignal(options?.timeout ?? DEFAULT_BOT_AI_TIMEOUT_MS);
        const combinedSignal = options?.signal
          ? AbortSignal.any([timeout.signal, options.signal])
          : timeout.signal;

        try {
          const init: RequestInit = {
            method: 'POST',
            headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
            body: JSON.stringify({
              model: params.model,
              max_tokens: params.max_tokens,
              messages: [{ role: 'system', content: system }, ...params.messages],
              reasoning_effort: params.output_config?.effort === 'medium' ? 'medium' : 'low',
              ...(format
                ? { response_format: { type: 'json_schema', json_schema: { name: 'decision', schema: format.schema } } }
                : {}),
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
          const rawContent = choice?.message?.content;
          const cleanedContent =
            typeof rawContent === 'string' ? stripMarkdownJsonFence(rawContent) : '';
          let parsedOutput: unknown = null;
          if (cleanedContent.length > 0) {
            try {
              parsedOutput = JSON.parse(cleanedContent) as unknown;
            } catch {
              throw new GeminiError('invalid_json');
            }
          }
          return {
            stop_reason: choice?.finish_reason === 'content_filter' ? 'refusal' : 'end_turn',
            parsed_output: parsedOutput,
          };
        } finally {
          timeout.clear();
        }
      },
    },
  };
}

type CircuitTrip =
  | { kind: 'rate_limit'; retryAfterMs?: number }
  | { kind: 'auth_or_config' };

function extractCircuitTrip(err: unknown): CircuitTrip | null {
  if (err instanceof GeminiError) {
    if (err.status === 429 || err.reason === 'rate_limit') {
      return { kind: 'rate_limit', retryAfterMs: err.retryAfterMs };
    }
    if (err.status === 401 || err.status === 403 || err.status === 404) {
      return { kind: 'auth_or_config' };
    }
    return null;
  }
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
  return null;
}

function classifyAnthropicError(
  err: unknown,
  callerSignal?: AbortSignal,
  timeoutSignal?: AbortSignal,
): string {
  if (err instanceof GeminiError) {
    return err.reason;
  }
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

export class BotBrain {
  private readonly descriptions: CardDescriptionsCatalog | null;
  private readonly model: string;
  private readonly timeoutMs: number;
  private readonly maxAiCallsPerRoom: number;
  private readonly maxAiCallsPerHour: number;
  private readonly client: BotAnthropicClient | null;
  private readonly rng: RngFn;
  private readonly logger: (line: string) => void;
  private readonly aiCallsByRoom = new Map<string, number>();
  private readonly recentGlobalCallTimestamps: number[] = [];
  private readonly semaphore: ConcurrencySemaphore;
  private circuitOpenUntil = 0;
  private consecutiveRateLimits = 0;

  constructor(options: BotBrainOptions) {
    this.descriptions = options.descriptions;
    const anthropicKey = options.apiKey?.trim();
    const geminiKey = options.geminiApiKey?.trim();
    const useGemini = !options.client && Boolean(geminiKey);
    this.model = useGemini
      ? options.geminiModel?.trim() || DEFAULT_GEMINI_MODEL
      : options.model?.trim() || DEFAULT_BOT_AI_MODEL;
    this.timeoutMs = Math.max(100, options.timeoutMs ?? DEFAULT_BOT_AI_TIMEOUT_MS);
    this.maxAiCallsPerRoom = Math.max(
      0,
      options.maxAiCallsPerRoom ?? DEFAULT_BOT_AI_MAX_CALLS_PER_ROOM,
    );
    this.maxAiCallsPerHour = Math.max(
      0,
      options.maxAiCallsPerHour ?? DEFAULT_BOT_AI_MAX_CALLS_PER_HOUR,
    );
    this.semaphore = new ConcurrencySemaphore(
      Math.max(1, options.maxConcurrentAiCalls ?? DEFAULT_BOT_AI_MAX_CONCURRENT),
    );
    this.rng = options.rng ?? defaultRng;
    this.logger = options.logger ?? ((line) => console.log(line));

    const enabled = options.enabled ?? true;
    if (!enabled) {
      this.client = null;
    } else if (options.client) {
      this.client = options.client;
    } else if (useGemini && geminiKey) {
      this.client = createGeminiClient(geminiKey, fetch, this.rng);
    } else if (anthropicKey) {
      this.client = new Anthropic({
        apiKey: anthropicKey,
        maxRetries: AI_MAX_RETRIES,
      });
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

  public getGlobalHourlyAiCallCount(): number {
    this.pruneGlobalBudget(Date.now());
    return this.recentGlobalCallTimestamps.length;
  }

  public isCircuitOpen(): boolean {
    return Date.now() < this.circuitOpenUntil;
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

  public chooseClueFallback(
    hand: readonly string[],
    usedClues: readonly string[],
    difficulty: BotDifficulty = 'normal',
  ): BotClueChoice {
    return chooseClueHeuristic(hand, this.descriptions, usedClues, this.rng, difficulty);
  }

  public chooseDecoysFallback(
    hand: readonly string[],
    clue: string,
    count: number,
    difficulty: BotDifficulty = 'normal',
  ): string[] {
    return chooseDecoysHeuristic(hand, clue, count, this.descriptions, this.rng, difficulty);
  }

  public chooseVoteFallback(
    candidates: readonly string[],
    clue: string,
    difficulty: BotDifficulty = 'normal',
  ): string {
    return chooseVoteHeuristic(candidates, clue, this.descriptions, this.rng, difficulty);
  }

  private pruneGlobalBudget(now: number): void {
    const cutoff = now - GLOBAL_BUDGET_WINDOW_MS;
    let firstValid = 0;
    while (
      firstValid < this.recentGlobalCallTimestamps.length &&
      this.recentGlobalCallTimestamps[firstValid]! <= cutoff
    ) {
      firstValid += 1;
    }
    if (firstValid > 0) {
      this.recentGlobalCallTimestamps.splice(0, firstValid);
    }
  }

  private checkQuota(roomId: string | undefined, now: number): 'ok' | 'global_cap' | 'room_cap' {
    this.pruneGlobalBudget(now);
    if (this.recentGlobalCallTimestamps.length >= this.maxAiCallsPerHour) {
      return 'global_cap';
    }
    if (roomId) {
      const used = this.aiCallsByRoom.get(roomId) ?? 0;
      if (used >= this.maxAiCallsPerRoom) {
        return 'room_cap';
      }
    } else if (this.maxAiCallsPerRoom <= 0) {
      return 'room_cap';
    }
    return 'ok';
  }

  private consumeQuota(roomId: string | undefined, now: number): void {
    this.recentGlobalCallTimestamps.push(now);
    if (roomId) {
      this.aiCallsByRoom.set(roomId, (this.aiCallsByRoom.get(roomId) ?? 0) + 1);
    }
  }

  private tripCircuit(trip: CircuitTrip, now: number): void {
    if (trip.kind === 'rate_limit') {
      const idx = Math.min(this.consecutiveRateLimits, CIRCUIT_RATE_LIMIT_BACKOFF_MS.length - 1);
      const stepMs = CIRCUIT_RATE_LIMIT_BACKOFF_MS[idx]!;
      this.consecutiveRateLimits += 1;
      const retryAfterMs =
        trip.retryAfterMs !== undefined
          ? Math.min(trip.retryAfterMs, CIRCUIT_MAX_RETRY_AFTER_MS)
          : 0;
      const cooldownMs = Math.max(stepMs, retryAfterMs);
      this.circuitOpenUntil = Math.max(this.circuitOpenUntil, now + cooldownMs);
      return;
    }
    this.circuitOpenUntil = Math.max(this.circuitOpenUntil, now + CIRCUIT_AUTH_COOLDOWN_MS);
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

    const now = Date.now();
    if (now < this.circuitOpenUntil) {
      return { ok: false, reason: 'circuit_open', elapsedMs: 0 };
    }
    const preQuota = this.checkQuota(args.roomId, now);
    if (preQuota !== 'ok') {
      return { ok: false, reason: preQuota, elapsedMs: 0 };
    }

    const startedAt = now;
    const requestTimeout =
      args.timeoutMs !== undefined ? Math.max(1, args.timeoutMs) : this.timeoutMs;
    const timeout = createTimeoutAbortSignal(requestTimeout);
    const combinedSignal = args.signal
      ? AbortSignal.any([timeout.signal, args.signal])
      : timeout.signal;

    let release: (() => void) | null = null;
    try {
      release = await this.semaphore.acquire(combinedSignal);

      const postAcquireNow = Date.now();
      if (postAcquireNow < this.circuitOpenUntil) {
        return { ok: false, reason: 'circuit_open', elapsedMs: postAcquireNow - startedAt };
      }

      const remainingTimeout = requestTimeout - (postAcquireNow - startedAt);
      if (remainingTimeout <= 0 || combinedSignal.aborted) {
        return {
          ok: false,
          reason: args.signal?.aborted ? 'aborted' : 'timeout',
          elapsedMs: postAcquireNow - startedAt,
        };
      }

      const postQuota = this.checkQuota(args.roomId, postAcquireNow);
      if (postQuota !== 'ok') {
        return { ok: false, reason: postQuota, elapsedMs: postAcquireNow - startedAt };
      }
      this.consumeQuota(args.roomId, postAcquireNow);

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
          timeout: remainingTimeout,
          maxRetries: AI_MAX_RETRIES,
          signal: combinedSignal,
        },
      );

      this.consecutiveRateLimits = 0;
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
      const errNow = Date.now();
      const trip = extractCircuitTrip(err);
      if (trip) {
        this.tripCircuit(trip, errNow);
      }
      return {
        ok: false,
        reason: classifyAnthropicError(err, args.signal, timeout.signal),
        elapsedMs: errNow - startedAt,
      };
    } finally {
      timeout.clear();
      release?.();
    }
  }

  public async chooseClue(input: ChooseClueInput): Promise<BotClueChoice> {
    const { hand, usedClues, difficulty = 'normal', botName, roomId, signal, timeoutMs } = input;
    if (hand.length === 0) {
      throw new Error('Cannot choose a clue from an empty hand.');
    }

    if (!this.client || !hasAnyDescription(hand, this.descriptions)) {
      return this.chooseClueFallback(hand, usedClues, difficulty);
    }

    const { entries, aliasToCardId } = buildCardAliases(hand, this.rng, false);
    const userPrompt = [
      'Decision: STORYTELLER CLUE',
      'Choose 1 card from your hand and write one evocative Dixit clue for it.',
      difficultyGuidanceLine('clue', difficulty),
      '',
      'Your hand (allowed cardId values):',
      formatCardsForPrompt(entries, this.descriptions),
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
      return this.chooseClueFallback(hand, usedClues, difficulty);
    }

    const mappedCardId = aliasToCardId.get(result.data.cardId.trim());
    if (!mappedCardId) {
      this.logDecision(botName, 'clue', result.elapsedMs, 'fallback:invalid_card_id');
      return this.chooseClueFallback(hand, usedClues, difficulty);
    }

    const cleanedClue = cleanAiClue(result.data.clue);
    if (cleanedClue.length === 0 || cleanedClue.length > CLUE_MAX_LENGTH) {
      this.logDecision(botName, 'clue', result.elapsedMs, 'fallback:invalid_clue');
      return this.chooseClueFallback(hand, usedClues, difficulty);
    }

    const usedSet = normalizeUsedClues(usedClues);
    if (usedSet.has(normalizeClueForDedup(cleanedClue))) {
      this.logDecision(botName, 'clue', result.elapsedMs, 'fallback:duplicate_clue');
      return this.chooseClueFallback(hand, usedClues, difficulty);
    }

    this.logDecision(botName, 'clue', result.elapsedMs, 'ok');
    return {
      cardId: mappedCardId,
      clue: cleanedClue,
    };
  }

  public async chooseDecoys(input: ChooseDecoysInput): Promise<string[]> {
    const {
      hand,
      clue,
      count,
      difficulty = 'normal',
      botName,
      roomId,
      signal,
      timeoutMs,
    } = input;
    if (count <= 0 || hand.length === 0) {
      return [];
    }

    const uniqueHand = [...new Set(hand)];
    const needed = Math.min(count, uniqueHand.length);

    if (!this.client || !hasAnyDescription(uniqueHand, this.descriptions)) {
      return this.chooseDecoysFallback(uniqueHand, clue, needed, difficulty);
    }

    const { entries, aliasToCardId } = buildCardAliases(uniqueHand, this.rng, true);
    const userPrompt = [
      'Decision: CHOOSE DECOY CARDS',
      `The Storyteller's clue is: "${sanitizeText(clue)}"`,
      `Choose exactly ${needed} distinct card${needed === 1 ? '' : 's'} from your hand that best fit this clue to attract votes.`,
      difficultyGuidanceLine('decoy', difficulty),
      '',
      'Your hand (allowed cardId values):',
      formatCardsForPrompt(entries, this.descriptions),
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
      return this.chooseDecoysFallback(uniqueHand, clue, needed, difficulty);
    }

    const mapped = result.data.cardIds
      .map((alias) => aliasToCardId.get(alias.trim()))
      .filter((id): id is string => id !== undefined);
    const isValid =
      result.data.cardIds.length === needed &&
      mapped.length === needed &&
      new Set(mapped).size === needed;

    if (!isValid) {
      this.logDecision(botName, 'decoy', result.elapsedMs, 'fallback:invalid_card_ids');
      return this.chooseDecoysFallback(uniqueHand, clue, needed, difficulty);
    }

    this.logDecision(botName, 'decoy', result.elapsedMs, 'ok');
    return mapped;
  }

  public async chooseVote(input: ChooseVoteInput): Promise<string> {
    const {
      candidates,
      clue,
      difficulty = 'normal',
      botName,
      roomId,
      signal,
      timeoutMs,
    } = input;
    if (candidates.length === 0) {
      throw new Error('Cannot choose a vote from empty candidates.');
    }

    const uniqueCandidates = [...new Set(candidates)];

    if (!this.client || !hasAnyDescription(uniqueCandidates, this.descriptions)) {
      return this.chooseVoteFallback(uniqueCandidates, clue, difficulty);
    }

    const { entries, aliasToCardId } = buildCardAliases(uniqueCandidates, this.rng, true);
    const userPrompt = [
      "Decision: VOTE FOR THE STORYTELLER'S CARD",
      `The Storyteller's clue is: "${sanitizeText(clue)}"`,
      "Choose the 1 card from the eligible revealed cards below that is most likely the Storyteller's card.",
      difficultyGuidanceLine('vote', difficulty),
      '',
      'Eligible revealed cards (allowed cardId values; your own submissions are excluded):',
      formatCardsForPrompt(entries, this.descriptions),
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
      return this.chooseVoteFallback(uniqueCandidates, clue, difficulty);
    }

    const mappedCardId = aliasToCardId.get(result.data.cardId.trim());
    if (!mappedCardId) {
      this.logDecision(botName, 'vote', result.elapsedMs, 'fallback:invalid_card_id');
      return this.chooseVoteFallback(uniqueCandidates, clue, difficulty);
    }

    this.logDecision(botName, 'vote', result.elapsedMs, 'ok');
    return mappedCardId;
  }
}
