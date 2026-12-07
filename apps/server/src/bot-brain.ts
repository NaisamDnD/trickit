export {
  BotBrain,
  type BotBrainOptions,
  type BotDecisionMap,
  type ChooseClueInput,
  type ChooseDecoysInput,
  type ChooseVoteInput,
  type DecideOptions,
} from './bots/brain.js';
export type { BotDecisionType } from './bots/defaults.js';
export {
  DECOY_JITTER_BY_DIFFICULTY,
  HEURISTIC_CLUE_TEMPLATE_COUNT,
  VOTE_JITTER_BY_DIFFICULTY,
  VOTE_MISREAD_CHANCE_BY_DIFFICULTY,
  chooseClueHeuristic,
  chooseDecoysHeuristic,
  chooseVoteHeuristic,
  lightStem,
  scoreCardAgainstClue,
  type BotClueChoice,
} from './bots/heuristics/index.js';
export { BOT_SYSTEM_PROMPT } from './bots/prompts.js';
export type { AnthropicParsedResponse, BotAnthropicClient } from './bots/providers/anthropic.js';
export type { BotAiProvider } from './bots/providers/types.js';
