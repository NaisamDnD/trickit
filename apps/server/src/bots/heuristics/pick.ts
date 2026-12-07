import type { BotDifficulty } from '@trickit/shared';
import { defaultRng, pickRandom, shuffleArray, type RngFn } from '@trickit/game-engine';
import type { CardDescriptionsCatalog } from '../../cards.js';
import { getDifficultyProfile } from './difficulty.js';
import { getCardDescription, hasAnyDescription, scoreCardAgainstClue } from './scoring.js';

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
    return shuffleArray(uniqueHand, rng).slice(0, needed);
  }

  const { decoyJitter } = getDifficultyProfile(difficulty);
  const ranked = uniqueHand
    .map((cardId) => {
      const desc = getCardDescription(descriptions, cardId);
      const baseScore = desc ? scoreCardAgainstClue(desc, clue) : 0;
      return {
        cardId,
        score: baseScore + rng() * decoyJitter,
      };
    })
    .sort((a, b) => b.score - a.score);

  return ranked.slice(0, needed).map((entry) => entry.cardId);
}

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
    return pickRandom(uniqueCandidates, rng);
  }

  const { voteJitter, voteMisreadChance } = getDifficultyProfile(difficulty);
  const ranked = uniqueCandidates
    .map((cardId) => {
      const desc = getCardDescription(descriptions, cardId);
      const baseScore = desc ? scoreCardAgainstClue(desc, clue) : 0;
      return {
        cardId,
        score: baseScore + rng() * voteJitter,
      };
    })
    .sort((a, b) => b.score - a.score);

  // Heuristic clues come from the card's own themes/mood/keywords, so a perfect voter always
  // finds it and the storyteller scores 0; bots sometimes misread onto ranked[1..3] based on difficulty.
  if (ranked.length > 1 && rng() < voteMisreadChance) {
    const misreadPool = ranked.slice(1, Math.min(4, ranked.length));
    return pickRandom(misreadPool, rng).cardId;
  }
  return ranked[0]!.cardId;
}
