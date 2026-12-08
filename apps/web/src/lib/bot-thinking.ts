import { isSeated, type GamePhase, type PlayerPublicState } from '@trickit/shared';

export type BotThinkingPlayer = Pick<
  PlayerPublicState,
  'id' | 'isBot' | 'hasSubmitted' | 'hasVoted' | 'isSpectator' | 'isWatcher'
>;

/**
 * Pure predicate: determines whether a player is a bot that still needs to act
 * in the current gameplay phase.
 *
 * - CLUE_SUBMISSION: storyteller bot
 * - CARD_SUBMISSION: active non-storyteller bot that has not submitted yet
 * - VOTING: active non-storyteller bot that has not voted yet
 */
export function isBotThinking(
  player: BotThinkingPlayer | null | undefined,
  phase: GamePhase | null | undefined,
  storytellerId: string | null | undefined,
): boolean {
  if (!player || !player.isBot || !isSeated(player) || !phase) {
    return false;
  }

  const isStoryteller = Boolean(storytellerId && player.id === storytellerId);

  switch (phase) {
    case 'CLUE_SUBMISSION':
      return isStoryteller;

    case 'CARD_SUBMISSION':
      return !isStoryteller && !player.hasSubmitted;

    case 'VOTING':
      return !isStoryteller && !player.hasVoted;

    default:
      return false;
  }
}
