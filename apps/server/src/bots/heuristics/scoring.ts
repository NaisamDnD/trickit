import { sanitizeText } from '@trickit/shared';
import type { CardDescription, CardDescriptionsCatalog } from '../../cards.js';
import { CONCEPT_GROUPS } from './lexicon.js';
import { lightStem, tokenizeAndStem } from './text.js';

export function getCardDescription(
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

export function hasAnyDescription(
  cardIds: readonly string[],
  descriptions: CardDescriptionsCatalog | null,
): boolean {
  if (!descriptions) {
    return false;
  }
  return cardIds.some((id) => getCardDescription(descriptions, id) !== undefined);
}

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
