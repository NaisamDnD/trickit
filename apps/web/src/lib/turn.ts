import { MIN_PLAYERS, type SanitizedGameState } from '@lick-it/shared';

/**
 * Pure predicate: determines whether the local player currently has a turn action to take.
 *
 * Actionable turns:
 * - Storyteller during CLUE_SUBMISSION
 * - Active non-storyteller during CARD_SUBMISSION who hasn't submitted yet
 * - Active non-storyteller during VOTING who hasn't voted yet
 * - Host during LOBBY once enough active players (>= MIN_PLAYERS) have gathered to start
 * - Host during ROUND_RESULTS to advance to the next chapter
 */
export function isMyTurnToAct(gameState: SanitizedGameState | null | undefined): boolean {
  if (!gameState) return false;

  const myPlayer = gameState.players.find((p) => p.id === gameState.myPlayerId);
  const isSpectator = Boolean(myPlayer?.isSpectator);
  const isStoryteller =
    gameState.isStoryteller ||
    (gameState.storytellerId !== null && gameState.storytellerId === gameState.myPlayerId);

  switch (gameState.phase) {
    case 'LOBBY': {
      if (!gameState.isHost) return false;
      const activePlayerCount = gameState.players.filter((p) => !p.isSpectator).length;
      return activePlayerCount >= MIN_PLAYERS;
    }

    case 'CLUE_SUBMISSION': {
      return isStoryteller && !isSpectator;
    }

    case 'CARD_SUBMISSION': {
      if (isStoryteller || isSpectator) return false;
      const hasSubmitted =
        Boolean(myPlayer?.hasSubmitted) || gameState.mySubmittedCardIds.length > 0;
      return !hasSubmitted;
    }

    case 'VOTING': {
      if (isStoryteller || isSpectator) return false;
      const hasVoted = Boolean(myPlayer?.hasVoted) || gameState.myVotedSubmissionId !== null;
      return !hasVoted;
    }

    case 'ROUND_RESULTS': {
      return gameState.isHost;
    }

    default:
      return false;
  }
}

/**
 * Human-readable prompt describing the local player's current turn action.
 * Used for optional browser notifications when permission is already granted.
 */
export function getTurnNudgeBody(gameState: SanitizedGameState | null | undefined): string {
  if (!gameState) return 'It is your turn in LICK IT.';

  switch (gameState.phase) {
    case 'LOBBY':
      return 'Enough players have gathered — you can start the game.';
    case 'CLUE_SUBMISSION':
      return 'You are the Storyteller — pick a card and whisper a clue.';
    case 'CARD_SUBMISSION':
      return gameState.requiredSubmissions > 1
        ? `Pick ${gameState.requiredSubmissions} decoy cards matching the clue.`
        : 'Pick a decoy card matching the clue.';
    case 'VOTING':
      return 'All cards are revealed — cast your vote.';
    case 'ROUND_RESULTS':
      return 'Round complete — turn the page when ready.';
    default:
      return 'It is your turn in LICK IT.';
  }
}

