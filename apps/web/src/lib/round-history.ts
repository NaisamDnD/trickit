import type { PlayerPublicState, RoundSummary, ScoringOutcome } from '@lick-it/shared';

export interface RoundParticipantRef {
  id: string;
  name: string;
  player: PlayerPublicState | null;
}

export interface RoundScoreGainEntry {
  playerId: string;
  name: string;
  player: PlayerPublicState | null;
  basePoints: number;
  bonusPoints: number;
  totalDelta: number;
  newScore: number;
  reason: string;
}

export interface RoundRecapEntry {
  roundNumber: number;
  storytellerId: string;
  storytellerName: string;
  storyteller: PlayerPublicState | null;
  clue: string;
  storytellerCardId: string;
  outcome: ScoringOutcome;
  outcomeLabel: string;
  finders: RoundParticipantRef[];
  scorers: RoundScoreGainEntry[];
}

export function formatRoundOutcomeLabel(outcome: ScoringOutcome): string {
  switch (outcome) {
    case 'ALL_GUESSED':
      return 'All guessed';
    case 'NONE_GUESSED':
      return 'None guessed';
    case 'SOME_GUESSED':
      return 'Split';
  }
}

/**
 * Extracts normalized display data for a single RoundSummary using the current room player list.
 * Shared by BoardLegend's compact Chapter History and the end-of-game "Story so far" recap.
 */
export function buildRoundRecapEntry(
  round: RoundSummary,
  players: readonly PlayerPublicState[],
): RoundRecapEntry {
  const playerById = new Map<string, PlayerPublicState>();
  for (const player of players) {
    playerById.set(player.id, player);
  }

  const storyteller = playerById.get(round.storytellerId) ?? null;

  const storytellerSubmission =
    round.revealedSubmissions.find(
      (sub) =>
        sub.submissionId === round.storytellerSubmissionId ||
        Boolean(sub.isStoryteller) ||
        sub.cardId === round.storytellerCardId,
    ) ?? null;

  const finders: RoundParticipantRef[] = (storytellerSubmission?.voterIds ?? []).map((voterId) => {
    const player = playerById.get(voterId) ?? null;
    return {
      id: voterId,
      name: player?.name ?? 'Player',
      player,
    };
  });

  const scorers: RoundScoreGainEntry[] = round.scoreBreakdowns
    .filter((b) => b.totalDelta > 0)
    .map((b) => {
      const player = playerById.get(b.playerId) ?? null;
      return {
        playerId: b.playerId,
        name: player?.name ?? 'Player',
        player,
        basePoints: b.basePoints,
        bonusPoints: b.bonusPoints,
        totalDelta: b.totalDelta,
        newScore: b.newScore,
        reason: b.reason,
      };
    });

  return {
    roundNumber: round.roundNumber,
    storytellerId: round.storytellerId,
    storytellerName: storyteller?.name ?? 'Storyteller',
    storyteller,
    clue: round.clue,
    storytellerCardId: round.storytellerCardId,
    outcome: round.outcome,
    outcomeLabel: formatRoundOutcomeLabel(round.outcome),
    finders,
    scorers,
  };
}
