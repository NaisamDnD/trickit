import { CLUE_MAX_LENGTH, sanitizeText, type BotDifficulty } from '@trickit/shared';
import { defaultRng, pickRandom, shuffleArray, type RngFn } from '@trickit/game-engine';
import type { CardDescription, CardDescriptionsCatalog } from '../../cards.js';
import { getDifficultyProfile } from './difficulty.js';
import {
  classifyTheme,
  extractConcreteKeywords,
  extractMoodAdjectives,
  type ThemeKind,
} from './grammar.js';
import { BOT_CLUES, FALLBACK_CLUE_MODIFIERS, FALLBACK_CLUE_NOUNS } from './lexicon.js';
import { getCardDescription, hasAnyDescription } from './scoring.js';
import {
  ABSTRACT_THEME_PLURAL_KW_TEMPLATES,
  ABSTRACT_THEME_SINGULAR_KW_TEMPLATES,
  MOOD_ABSTRACT_THEME_TEMPLATES,
  MOOD_PLURAL_KEYWORD_TEMPLATES,
  MOOD_SINGULAR_KEYWORD_TEMPLATES,
  MOOD_TEMPLATES,
  PHRASE_THEME_TEMPLATES,
  PLURAL_KEYWORD_TEMPLATES,
  SINGULAR_KEYWORD_TEMPLATES,
  THEME_TEMPLATES_BY_KIND,
} from './templates.js';
import {
  hasRepeatedContentWord,
  normalizeClueForDedup,
  normalizeUsedClues,
  tokenizeAndStem,
} from './text.js';

export interface BotClueChoice {
  cardId: string;
  clue: string;
}

function containsCardKeywordVerbatim(text: string, keywords: readonly string[]): boolean {
  const lower = text.toLowerCase();
  return keywords.some((kw) => {
    const cleanKw = sanitizeText(kw).toLowerCase();
    return cleanKw.length >= 4 && lower.includes(cleanKw);
  });
}

function rankThemesBySubtlety(
  description: CardDescription,
  rng: RngFn,
  difficulty: BotDifficulty = 'normal',
): string[] {
  const { themeRanking } = getDifficultyProfile(difficulty);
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
      if (themeRanking.mode === 'literal') {
        const firstBonus = idx === 0 ? themeRanking.positionBonus : 0;
        const literalScore = literalOverlap * themeRanking.overlapWeight + firstBonus + rng() * 0.4;
        return { theme, subtletyScore: literalScore };
      }
      const nonFirstBonus = idx > 0 ? themeRanking.positionBonus : 0;
      const subtletyScore =
        -literalOverlap * themeRanking.overlapWeight + nonFirstBonus + rng() * 0.4;
      return { theme, subtletyScore };
    })
    .sort((a, b) => b.subtletyScore - a.subtletyScore);

  return scored.map((entry) => entry.theme);
}

function buildCandidateCluesForCard(
  desc: CardDescription,
  rng: RngFn,
  difficulty: BotDifficulty = 'normal',
): string[] {
  const profile = getDifficultyProfile(difficulty);
  const rankedThemes = rankThemesBySubtlety(desc, rng, difficulty);
  const classifiedThemesAll = rankedThemes
    .map((raw) => classifyTheme(raw))
    .filter((item): item is { kind: ThemeKind; phrase: string } => item !== null);
  const nonLiteralThemes = classifiedThemesAll.filter(
    (item) => !containsCardKeywordVerbatim(item.phrase, desc.keywords),
  );
  const classifiedThemes =
    profile.preferNonLiteralThemes && nonLiteralThemes.length > 0
      ? nonLiteralThemes
      : classifiedThemesAll;

  const moodsAll = shuffleArray(extractMoodAdjectives(desc.mood), rng);
  const nonLiteralMoods = moodsAll.filter((m) => !containsCardKeywordVerbatim(m, desc.keywords));
  const moods =
    profile.preferNonLiteralMoods && nonLiteralMoods.length > 0 ? nonLiteralMoods : moodsAll;
  const { singular: singularKws, plural: pluralKws } = extractConcreteKeywords(desc.keywords);

  const weightedBuckets: Array<{ items: string[]; weight: number }> = [];

  const themeClues: string[] = [];
  for (const { kind, phrase } of classifiedThemes) {
    const primaryTemplates = THEME_TEMPLATES_BY_KIND[kind];
    const combined =
      kind === 'phrase'
        ? shuffleArray(PHRASE_THEME_TEMPLATES, rng)
        : shuffleArray([...primaryTemplates, ...PHRASE_THEME_TEMPLATES.slice(0, 6)], rng);

    for (const build of combined) {
      themeClues.push(build(phrase));
    }
  }

  const moodClues: string[] = [];
  for (const mood of moods) {
    for (const build of shuffleArray(MOOD_TEMPLATES, rng)) {
      moodClues.push(build(mood));
    }
  }

  const moodThemeClues: string[] = [];
  const abstractThemes = classifiedThemes
    .filter((t) => t.kind === 'abstract')
    .map((t) => t.phrase);
  for (const mood of moods) {
    for (const theme of abstractThemes.slice(0, 2)) {
      if (!theme.includes(mood)) {
        for (const build of shuffleArray(MOOD_ABSTRACT_THEME_TEMPLATES, rng)) {
          moodThemeClues.push(build(mood, theme));
        }
      }
    }
  }

  const keywordComboClues: string[] = [];
  const singleWordSingularKws = singularKws.filter((kw) => !kw.includes(' '));
  const singleWordPluralKws = pluralKws.filter((kw) => !kw.includes(' '));
  if (profile.allowKeywordClues) {
    for (const mood of moods) {
      for (const kw of shuffleArray(singleWordSingularKws, rng).slice(0, 3)) {
        if (!kw.includes(mood)) {
          for (const build of shuffleArray(MOOD_SINGULAR_KEYWORD_TEMPLATES, rng)) {
            keywordComboClues.push(build(mood, kw));
          }
        }
      }
      for (const kw of shuffleArray(singleWordPluralKws, rng).slice(0, 2)) {
        if (!kw.includes(mood)) {
          for (const build of shuffleArray(MOOD_PLURAL_KEYWORD_TEMPLATES, rng)) {
            keywordComboClues.push(build(mood, kw));
          }
        }
      }
    }
    for (const theme of abstractThemes.slice(0, 2)) {
      for (const kw of shuffleArray(singularKws, rng).slice(0, 2)) {
        if (!theme.includes(kw) && !kw.includes(theme)) {
          for (const build of shuffleArray(ABSTRACT_THEME_SINGULAR_KW_TEMPLATES, rng)) {
            keywordComboClues.push(build(theme, kw));
          }
        }
      }
      for (const kw of shuffleArray(pluralKws, rng).slice(0, 2)) {
        if (!theme.includes(kw) && !kw.includes(theme)) {
          for (const build of shuffleArray(ABSTRACT_THEME_PLURAL_KW_TEMPLATES, rng)) {
            keywordComboClues.push(build(theme, kw));
          }
        }
      }
    }
  }

  const keywordClues: string[] = [];
  if (profile.allowKeywordClues) {
    for (const kw of shuffleArray(singularKws, rng).slice(0, 3)) {
      for (const build of shuffleArray(SINGULAR_KEYWORD_TEMPLATES, rng)) {
        keywordClues.push(build(kw));
      }
    }
    for (const kw of shuffleArray(pluralKws, rng).slice(0, 2)) {
      for (const build of shuffleArray(PLURAL_KEYWORD_TEMPLATES, rng)) {
        keywordClues.push(build(kw));
      }
    }
  }

  const weights = profile.clueWeights;

  // Pair each non-empty bucket directly with its own weight so missing buckets never shift weights
  const pushBucket = (items: string[], weight: number) => {
    if (items.length > 0 && weight > 0) {
      weightedBuckets.push({ items, weight });
    }
  };
  pushBucket(themeClues, weights.theme);
  pushBucket(moodClues, weights.mood);
  pushBucket(shuffleArray(moodThemeClues, rng), weights.moodTheme);
  pushBucket(shuffleArray(keywordComboClues, rng), weights.keywordCombo);
  pushBucket(shuffleArray(keywordClues, rng), weights.keyword);

  // Pick the leading bucket by weighted draw so variety across rounds feels natural
  const shuffledBuckets = shuffleArray(weightedBuckets, rng);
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

export function pickUnusedFallbackClue(usedSet: ReadonlySet<string>, rng: RngFn): string {
  const freshBuiltins = BOT_CLUES.filter((c) => !usedSet.has(normalizeClueForDedup(c)));
  if (freshBuiltins.length > 0) {
    return pickRandom(freshBuiltins, rng);
  }

  const modifiers = shuffleArray(FALLBACK_CLUE_MODIFIERS, rng);
  const nouns = shuffleArray(FALLBACK_CLUE_NOUNS, rng);
  for (const mod of modifiers) {
    for (const noun of nouns) {
      const candidate = `${mod} ${noun}`;
      if (!usedSet.has(normalizeClueForDedup(candidate))) {
        return candidate;
      }
    }
  }

  return `Unspoken story ${Date.now()}`;
}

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
      cardId: pickRandom(hand, rng),
      clue: pickUnusedFallbackClue(usedSet, rng),
    };
  }

  const describedCards = shuffleArray(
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

  const fallbackCardId = describedCards[0] ?? pickRandom(hand, rng);
  return {
    cardId: fallbackCardId,
    clue: pickUnusedFallbackClue(usedSet, rng),
  };
}
