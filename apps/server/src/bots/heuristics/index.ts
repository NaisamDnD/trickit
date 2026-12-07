export { chooseClueHeuristic, pickUnusedFallbackClue, type BotClueChoice } from './clue.js';
export {
  DECOY_JITTER_BY_DIFFICULTY,
  DIFFICULTY_PROFILES,
  VOTE_JITTER_BY_DIFFICULTY,
  VOTE_MISREAD_CHANCE_BY_DIFFICULTY,
  getDifficultyProfile,
  type BotDifficultyProfile,
  type ClueBucketWeights,
  type ThemeRankingTuning,
} from './difficulty.js';
export {
  classifyTheme,
  extractConcreteKeywords,
  extractMoodAdjectives,
  isAbstractNounWord,
  isPluralWord,
  type ThemeKind,
} from './grammar.js';
export { BOT_CLUES } from './lexicon.js';
export { chooseDecoysHeuristic, chooseVoteHeuristic } from './pick.js';
export { getCardDescription, hasAnyDescription, scoreCardAgainstClue } from './scoring.js';
export { HEURISTIC_CLUE_TEMPLATE_COUNT } from './templates.js';
export {
  lightStem,
  normalizeClueForDedup,
  normalizeUsedClues,
  tokenizeAndStem,
} from './text.js';
