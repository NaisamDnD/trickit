import type { BotDifficulty } from '@trickit/shared';
import type { BotDecisionType } from '../defaults.js';

export interface ClueBucketWeights {
  theme: number;
  mood: number;
  moodTheme: number;
  keywordCombo: number;
  keyword: number;
}

export interface ThemeRankingTuning {
  mode: 'literal' | 'subtle';
  overlapWeight: number;
  positionBonus: number;
}

export interface BotDifficultyProfile {
  decoyJitter: number;
  voteJitter: number;
  voteMisreadChance: number;
  preferNonLiteralThemes: boolean;
  preferNonLiteralMoods: boolean;
  allowKeywordClues: boolean;
  clueWeights: ClueBucketWeights;
  themeRanking: ThemeRankingTuning;
  promptGuidance: Record<BotDecisionType, string>;
}

export const DIFFICULTY_PROFILES: Readonly<Record<BotDifficulty, BotDifficultyProfile>> = {
  easy: {
    decoyJitter: 2.5,
    voteJitter: 1.8,
    voteMisreadChance: 0.52,
    preferNonLiteralThemes: false,
    preferNonLiteralMoods: false,
    allowKeywordClues: true,
    clueWeights: { theme: 0.3, mood: 0.15, moodTheme: 0.05, keywordCombo: 0.25, keyword: 0.25 },
    themeRanking: { mode: 'literal', overlapWeight: 1.5, positionBonus: 0.6 },
    promptGuidance: {
      clue: 'Difficulty: Easy — give a more literal, straightforward clue that is easier for players to connect to your card.',
      decoy: 'Difficulty: Easy — pick a straightforward, surface-level decoy without overthinking subtle metaphors.',
      vote: 'Difficulty: Easy — vote casually on first impression rather than carefully dissecting every card.',
    },
  },
  normal: {
    decoyJitter: 0.75,
    voteJitter: 1.25,
    voteMisreadChance: 0.42,
    preferNonLiteralThemes: true,
    preferNonLiteralMoods: false,
    allowKeywordClues: true,
    clueWeights: { theme: 0.52, mood: 0.3, moodTheme: 0.14, keywordCombo: 0.02, keyword: 0.02 },
    themeRanking: { mode: 'subtle', overlapWeight: 3.5, positionBonus: 0.6 },
    promptGuidance: {
      clue: 'Difficulty: Normal — aim for a balanced clue that some players can connect without making it obvious to everyone.',
      decoy: 'Difficulty: Normal — pick a plausible decoy that naturally echoes the clue’s imagery or mood.',
      vote: 'Difficulty: Normal — weigh the clue thoughtfully and pick the card that feels most like the Storyteller’s.',
    },
  },
  hard: {
    decoyJitter: 0.2,
    voteJitter: 1.0,
    voteMisreadChance: 0.34,
    preferNonLiteralThemes: true,
    preferNonLiteralMoods: true,
    allowKeywordClues: false,
    clueWeights: { theme: 0.48, mood: 0.32, moodTheme: 0.2, keywordCombo: 0, keyword: 0 },
    themeRanking: { mode: 'subtle', overlapWeight: 5, positionBonus: 1.0 },
    promptGuidance: {
      clue: 'Difficulty: Hard — craft a subtle, layered clue that rewards careful interpretation without giving the card away.',
      decoy: 'Difficulty: Hard — pick the craftiest, most deceptive decoy that mirrors the clue’s deeper theme to draw votes.',
      vote: 'Difficulty: Hard — vote very carefully, look past obvious decoys, and pinpoint the Storyteller’s true inspiration.',
    },
  },
};

export function getDifficultyProfile(difficulty: BotDifficulty = 'normal'): BotDifficultyProfile {
  return DIFFICULTY_PROFILES[difficulty] ?? DIFFICULTY_PROFILES.normal;
}

export const DECOY_JITTER_BY_DIFFICULTY: Readonly<Record<BotDifficulty, number>> = {
  easy: DIFFICULTY_PROFILES.easy.decoyJitter,
  normal: DIFFICULTY_PROFILES.normal.decoyJitter,
  hard: DIFFICULTY_PROFILES.hard.decoyJitter,
};

export const VOTE_JITTER_BY_DIFFICULTY: Readonly<Record<BotDifficulty, number>> = {
  easy: DIFFICULTY_PROFILES.easy.voteJitter,
  normal: DIFFICULTY_PROFILES.normal.voteJitter,
  hard: DIFFICULTY_PROFILES.hard.voteJitter,
};

export const VOTE_MISREAD_CHANCE_BY_DIFFICULTY: Readonly<Record<BotDifficulty, number>> = {
  easy: DIFFICULTY_PROFILES.easy.voteMisreadChance,
  normal: DIFFICULTY_PROFILES.normal.voteMisreadChance,
  hard: DIFFICULTY_PROFILES.hard.voteMisreadChance,
};
