import {
  DEFAULT_ROOM_SETTINGS,
  type PlayerPublicState,
  type RoundSummary,
  type SanitizedGameState,
} from '@lick-it/shared';

export const MAX_STANDINGS_COUNT = 6;

export interface ShareResultsStanding {
  id: string;
  name: string;
  score: number;
  rank: number;
  isWinner: boolean;
}

export interface ShareResultsBestClue {
  roundNumber: number;
  clue: string;
  storytellerId: string;
  storytellerName: string;
  storytellerCardId: string;
  isSweetSpot: boolean;
}

export interface ShareResultsModel {
  roomName: string;
  winners: ShareResultsStanding[];
  standings: ShareResultsStanding[];
  totalPlayers: number;
  bestClue: ShareResultsBestClue | null;
}

export type ShareResultsInput = Pick<
  SanitizedGameState,
  'players' | 'winnerIds' | 'roundHistory'
> & {
  roomName: string;
};

/**
 * Picks the "Best clue" round from roundHistory:
 * - Most recent round whose outcome was the sweet spot (`SOME_GUESSED`)
 * - Otherwise, the last round in roundHistory
 * - Returns null when roundHistory is empty
 */
export function pickBestClue(roundHistory: readonly RoundSummary[]): RoundSummary | null {
  if (roundHistory.length === 0) {
    return null;
  }

  for (let i = roundHistory.length - 1; i >= 0; i--) {
    const round = roundHistory[i];
    if (round && round.outcome === 'SOME_GUESSED') {
      return round;
    }
  }

  return roundHistory[roundHistory.length - 1] ?? null;
}

/**
 * Computes normalized display data for the shareable end-of-game results card.
 */
export function buildShareResultsModel(input: ShareResultsInput): ShareResultsModel {
  const playerById = new Map<string, PlayerPublicState>();
  for (const player of input.players) {
    playerById.set(player.id, player);
  }

  const activePlayers = input.players.filter((p) => !p.isSpectator);
  const sorted = [...activePlayers].sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (a.seatIndex !== b.seatIndex) return a.seatIndex - b.seatIndex;
    return a.name.localeCompare(b.name);
  });

  const winnerIdSet = new Set<string>(input.winnerIds);
  if (winnerIdSet.size === 0 && sorted.length > 0) {
    const topScore = sorted[0]!.score;
    for (const p of sorted) {
      if (p.score === topScore) {
        winnerIdSet.add(p.id);
      }
    }
  }

  const rankedAll: ShareResultsStanding[] = [];
  let prevScore: number | null = null;
  let currentRank = 1;
  for (let i = 0; i < sorted.length; i++) {
    const p = sorted[i]!;
    if (prevScore !== null && p.score < prevScore) {
      currentRank = i + 1;
    }
    prevScore = p.score;
    rankedAll.push({
      id: p.id,
      name: p.name,
      score: p.score,
      rank: currentRank,
      isWinner: winnerIdSet.has(p.id),
    });
  }

  const winners = rankedAll.filter((entry) => entry.isWinner);
  const standings = rankedAll.slice(0, MAX_STANDINGS_COUNT);

  const pickedRound = pickBestClue(input.roundHistory);
  const bestClue: ShareResultsBestClue | null = pickedRound
    ? {
        roundNumber: pickedRound.roundNumber,
        clue: pickedRound.clue,
        storytellerId: pickedRound.storytellerId,
        storytellerName: playerById.get(pickedRound.storytellerId)?.name ?? 'Storyteller',
        storytellerCardId: pickedRound.storytellerCardId,
        isSweetSpot: pickedRound.outcome === 'SOME_GUESSED',
      }
    : null;

  return {
    roomName: input.roomName.trim() || DEFAULT_ROOM_SETTINGS.roomName,
    winners,
    standings,
    totalPlayers: activePlayers.length,
    bestClue,
  };
}
