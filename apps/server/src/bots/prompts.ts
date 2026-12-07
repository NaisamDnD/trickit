import * as z from 'zod';
import { CLUE_MAX_LENGTH, sanitizeText, type BotDifficulty } from '@trickit/shared';
import { getRequiredSubmissions, shuffleArray, type RngFn } from '@trickit/game-engine';
import type { CardDescriptionsCatalog } from '../cards.js';
import { getDifficultyProfile } from './heuristics/difficulty.js';
import { getCardDescription } from './heuristics/scoring.js';
import type { ProviderPrompt } from './providers/types.js';

const MAX_PROMPT_USED_CLUES = 30;

/**
 * Stable system prompt shared across all bot decisions so Anthropic prompt caching
 * can reuse it across turns, bots, and rooms.
 */
export const BOT_SYSTEM_PROMPT = `You are playing Trick It, a Dixit-style illustrated storytelling card game, alongside human players and other bots.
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

export const ClueOutputSchema = z.object({
  cardId: z.string().describe('Exact card ID selected from your hand'),
  clue: z
    .string()
    .describe(`Evocative Dixit clue (typically 1-6 words, max ${CLUE_MAX_LENGTH} characters)`),
});

export const DecoysOutputSchema = z.object({
  cardIds: z
    .array(z.string())
    .describe('Exact distinct card IDs selected from your hand matching the requested count'),
});

export const VoteOutputSchema = z.object({
  cardId: z.string().describe('Exact card ID selected from the eligible revealed cards'),
});

export interface BuiltPrompt<T> {
  prompt: ProviderPrompt;
  schema: z.ZodType<T>;
  aliasToCardId: ReadonlyMap<string, string>;
}

function buildCardAliases(
  cardIds: readonly string[],
  rng: RngFn,
  shuffleOrder: boolean,
): {
  entries: Array<{ alias: string; cardId: string }>;
  aliasToCardId: Map<string, string>;
} {
  const ordered = shuffleOrder ? shuffleArray(cardIds, rng) : [...cardIds];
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

export function cleanAiClue(rawClue: string): string {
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

export function buildCluePrompt(
  hand: readonly string[],
  usedClues: readonly string[],
  descriptions: CardDescriptionsCatalog | null,
  difficulty: BotDifficulty,
  rng: RngFn,
): BuiltPrompt<z.infer<typeof ClueOutputSchema>> {
  const { entries, aliasToCardId } = buildCardAliases(hand, rng, false);
  const user = [
    'Decision: STORYTELLER CLUE',
    'Choose 1 card from your hand and write one evocative Dixit clue for it.',
    getDifficultyProfile(difficulty).promptGuidance.clue,
    '',
    'Your hand (allowed cardId values):',
    formatCardsForPrompt(entries, descriptions),
    '',
    'Clues already used in this room (do NOT repeat or closely duplicate any of these):',
    formatUsedCluesForPrompt(usedClues),
  ].join('\n');

  return {
    prompt: { system: BOT_SYSTEM_PROMPT, user, effort: 'medium' },
    schema: ClueOutputSchema,
    aliasToCardId,
  };
}

export function buildDecoyPrompt(
  hand: readonly string[],
  clue: string,
  needed: number,
  descriptions: CardDescriptionsCatalog | null,
  difficulty: BotDifficulty,
  rng: RngFn,
): BuiltPrompt<z.infer<typeof DecoysOutputSchema>> {
  const { entries, aliasToCardId } = buildCardAliases(hand, rng, true);
  const user = [
    'Decision: CHOOSE DECOY CARDS',
    `The Storyteller's clue is: "${sanitizeText(clue)}"`,
    `Choose exactly ${needed} distinct card${needed === 1 ? '' : 's'} from your hand that best fit this clue to attract votes.`,
    getDifficultyProfile(difficulty).promptGuidance.decoy,
    '',
    'Your hand (allowed cardId values):',
    formatCardsForPrompt(entries, descriptions),
  ].join('\n');

  return {
    prompt: { system: BOT_SYSTEM_PROMPT, user, effort: 'low' },
    schema: DecoysOutputSchema,
    aliasToCardId,
  };
}

export function buildVotePrompt(
  candidates: readonly string[],
  clue: string,
  descriptions: CardDescriptionsCatalog | null,
  difficulty: BotDifficulty,
  rng: RngFn,
): BuiltPrompt<z.infer<typeof VoteOutputSchema>> {
  const { entries, aliasToCardId } = buildCardAliases(candidates, rng, true);
  const user = [
    "Decision: VOTE FOR THE STORYTELLER'S CARD",
    `The Storyteller's clue is: "${sanitizeText(clue)}"`,
    "Choose the 1 card from the eligible revealed cards below that is most likely the Storyteller's card.",
    getDifficultyProfile(difficulty).promptGuidance.vote,
    '',
    'Eligible revealed cards (allowed cardId values; your own submissions are excluded):',
    formatCardsForPrompt(entries, descriptions),
  ].join('\n');

  return {
    prompt: { system: BOT_SYSTEM_PROMPT, user, effort: 'low' },
    schema: VoteOutputSchema,
    aliasToCardId,
  };
}
