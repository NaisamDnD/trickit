import { isLobbyPhase, type SanitizedGameState } from '@trickit/shared';

export interface LiveRoundTransition {
  key: string;
  fromScores: Record<string, number>;
}

export interface RoundTransitionBaseline {
  roomCode: string | null;
  roundSummaryNum: number | null;
  scoresByPlayer: Record<string, number>;
}

export function createInitialRoundTransitionBaseline(): RoundTransitionBaseline {
  return {
    roomCode: null,
    roundSummaryNum: null,
    scoresByPlayer: {},
  };
}

export function stepRoundTransition(
  baseline: RoundTransitionBaseline,
  gameState: SanitizedGameState,
): {
  nextBaseline: RoundTransitionBaseline;
  transition: LiveRoundTransition | null | 'unchanged';
} {
  const currentScores: Record<string, number> = {};
  for (const p of gameState.players) {
    currentScores[p.id] = p.score;
  }
  const roundNum = gameState.lastRoundSummary?.roundNumber ?? null;

  // First snapshot for this room (fresh load / reconnect): record baseline without animating.
  if (baseline.roomCode !== gameState.roomCode) {
    return {
      nextBaseline: {
        roomCode: gameState.roomCode,
        roundSummaryNum: roundNum,
        scoresByPlayer: currentScores,
      },
      transition: null,
    };
  }

  if (isLobbyPhase(gameState.phase)) {
    return {
      nextBaseline: {
        roomCode: gameState.roomCode,
        roundSummaryNum: roundNum,
        scoresByPlayer: currentScores,
      },
      transition: null,
    };
  }

  const roundChanged = roundNum !== null && roundNum !== baseline.roundSummaryNum;
  const anyIncreased = gameState.players.some(
    (p) => p.score > (baseline.scoresByPlayer[p.id] ?? p.score),
  );

  let transition: LiveRoundTransition | 'unchanged' = 'unchanged';
  if (roundChanged || anyIncreased) {
    const fromScores: Record<string, number> = {};
    const breakdownMap = new Map(
      (gameState.lastRoundSummary?.scoreBreakdowns ?? []).map((b) => [b.playerId, b]),
    );
    for (const p of gameState.players) {
      const prev = baseline.scoresByPlayer[p.id];
      if (prev !== undefined) {
        fromScores[p.id] = prev;
      } else {
        const b = breakdownMap.get(p.id);
        fromScores[p.id] = b ? Math.max(0, b.newScore - b.totalDelta) : p.score;
      }
    }
    const key = `${gameState.roomCode}-r${roundNum ?? gameState.roundNumber}-${gameState.players
      .map((p) => `${p.id}:${p.score}`)
      .join(',')}`;
    transition = { key, fromScores };
  }

  return {
    nextBaseline: {
      roomCode: gameState.roomCode,
      roundSummaryNum: roundNum,
      scoresByPlayer: currentScores,
    },
    transition,
  };
}
