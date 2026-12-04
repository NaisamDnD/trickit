import type { PlayerPublicState } from '@lick-it/shared';

export const BOARD_TRACK_SPACES = 30;

export interface BoardTokenPosition {
  /** Space index on the 0..30 track */
  space: number;
  /** Completed 30-point laps (0 = first lap, 1 = +30, 2 = +60, ...) */
  lap: number;
  /** Short lap badge text when looping past 30 (e.g. "+30") */
  lapBadge: string | null;
}

export interface FinishMarkerSpec {
  /** Space index 1..30 where the finish pennant sits */
  space: number;
  /** Required lap index (0 for <= 30, 1 for 31..60, etc.) */
  targetLap: number;
  /** Winning score label */
  winningScore: number;
}

export interface RankedPlayer {
  player: PlayerPublicState;
  /** Competition rank where ties share a rank (1, 1, 3) */
  rank: number;
}

/**
 * Maps a server score onto the 0..30 illustrated board track.
 * - For winningScore <= 30: single-lap track clamped at 30.
 * - For winningScore > 30: tokens loop 1..30 with a "+30" / "+60" lap badge.
 */
export function getBoardPosition(score: number, winningScore: number): BoardTokenPosition {
  const safeScore = Math.max(0, Math.floor(score));
  if (safeScore === 0) {
    return { space: 0, lap: 0, lapBadge: null };
  }

  if (winningScore <= BOARD_TRACK_SPACES) {
    return {
      space: Math.min(safeScore, BOARD_TRACK_SPACES),
      lap: 0,
      lapBadge: null,
    };
  }

  if (safeScore <= BOARD_TRACK_SPACES) {
    return { space: safeScore, lap: 0, lapBadge: null };
  }

  const lap = Math.floor((safeScore - 1) / BOARD_TRACK_SPACES);
  const space = ((safeScore - 1) % BOARD_TRACK_SPACES) + 1;
  return {
    space,
    lap,
    lapBadge: `+${lap * BOARD_TRACK_SPACES}`,
  };
}

/**
 * Computes which board space displays the finish banner/flag for a given winningScore.
 */
export function getFinishMarker(winningScore: number): FinishMarkerSpec {
  const safeWin = Math.max(1, Math.floor(winningScore));
  if (safeWin <= BOARD_TRACK_SPACES) {
    return {
      space: safeWin,
      targetLap: 0,
      winningScore: safeWin,
    };
  }

  const targetLap = Math.floor((safeWin - 1) / BOARD_TRACK_SPACES);
  const space = ((safeWin - 1) % BOARD_TRACK_SPACES) + 1;
  return {
    space,
    targetLap,
    winningScore: safeWin,
  };
}

/**
 * Sorts players by score descending (tie-break seatIndex ascending) and assigns
 * standard competition ranks so ties share a rank (e.g. 1, 1, 3).
 */
export function computeRankedPlayers(players: PlayerPublicState[]): RankedPlayer[] {
  const sorted = [...players].sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.seatIndex - b.seatIndex;
  });

  const result: RankedPlayer[] = [];
  for (let i = 0; i < sorted.length; i++) {
    const player = sorted[i]!;
    const prev = result[i - 1];
    const rank = prev && prev.player.score === player.score ? prev.rank : i + 1;
    result.push({ player, rank });
  }
  return result;
}

/**
 * Builds the sequence of integer scores a player hops through during a round animation.
 * Keeps hops moving forward smoothly and respects a max step cap if an abnormally large jump occurs.
 */
export function buildHopScoreSequence(fromScore: number, toScore: number): number[] {
  const start = Math.max(0, Math.floor(fromScore));
  const end = Math.max(0, Math.floor(toScore));
  if (end <= start) return [];

  const diff = end - start;
  if (diff <= 14) {
    const steps: number[] = [];
    for (let s = start + 1; s <= end; s++) {
      steps.push(s);
    }
    return steps;
  }

  // Fallback for huge jumps (>14): sample smoothly up to 12 hops ending on exact toScore
  const count = 12;
  const steps: number[] = [];
  for (let i = 1; i <= count; i++) {
    steps.push(Math.round(start + (diff * i) / count));
  }
  steps[steps.length - 1] = end;
  return steps;
}

/**
 * Computes neat percentage offsets (dx, dy in board % coordinates) so multiple tokens
 * sharing the same space fan out cleanly without hiding each other.
 */
export function getClusterOffset(
  indexInCluster: number,
  clusterSize: number,
): { dx: number; dy: number } {
  if (clusterSize <= 1) return { dx: 0, dy: 0 };

  if (clusterSize === 2) {
    const offsets = [
      { dx: -2.9, dy: -0.5 },
      { dx: 2.9, dy: 0.5 },
    ];
    return offsets[indexInCluster] ?? { dx: 0, dy: 0 };
  }

  if (clusterSize === 3) {
    const offsets = [
      { dx: -3.4, dy: 0.9 },
      { dx: 3.4, dy: 0.9 },
      { dx: 0, dy: -2.4 },
    ];
    return offsets[indexInCluster] ?? { dx: 0, dy: 0 };
  }

  if (clusterSize === 4) {
    const offsets = [
      { dx: -3.2, dy: -1.8 },
      { dx: 3.2, dy: -1.8 },
      { dx: -3.2, dy: 1.8 },
      { dx: 3.2, dy: 1.8 },
    ];
    return offsets[indexInCluster] ?? { dx: 0, dy: 0 };
  }

  if (clusterSize <= 6) {
    const angle = (indexInCluster / clusterSize) * Math.PI * 2 - Math.PI / 2;
    return {
      dx: Number((Math.cos(angle) * 4.4).toFixed(2)),
      dy: Number((Math.sin(angle) * 2.8).toFixed(2)),
    };
  }

  // 7..12 players: compact two-ring oval fan so all tokens remain visible and clickable
  const innerCount = Math.min(4, clusterSize - 4);
  if (indexInCluster < innerCount) {
    const angle = (indexInCluster / innerCount) * Math.PI * 2 - Math.PI / 4;
    return {
      dx: Number((Math.cos(angle) * 2.4).toFixed(2)),
      dy: Number((Math.sin(angle) * 1.5).toFixed(2)),
    };
  }
  const outerIdx = indexInCluster - innerCount;
  const outerTotal = clusterSize - innerCount;
  const angle = (outerIdx / outerTotal) * Math.PI * 2 - Math.PI / 2;
  return {
    dx: Number((Math.cos(angle) * 5.6).toFixed(2)),
    dy: Number((Math.sin(angle) * 3.5).toFixed(2)),
  };
}
