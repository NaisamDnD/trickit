'use client';

import React, { useCallback, useState } from 'react';
import { Compass } from 'lucide-react';
import type { GamePhase, PlayerPublicState, RoundSummary, Team } from '@lick-it/shared';
import { ParchmentSheet } from './StorybookOrnaments';
import {
  LanternTrailBoard,
  type LiveRoundTransition,
} from './board/LanternTrailBoard';
import { BoardLegend } from './board/BoardLegend';
import { BOARD_TRACK_SPACES, getFinishMarker } from './board/boardMath';

export interface ScoreboardPanelProps {
  players: PlayerPublicState[];
  myPlayerId: string;
  storytellerId: string | null;
  winningScore: number;
  lastRoundSummary: RoundSummary | null;
  roundHistory: RoundSummary[];
  phase: GamePhase;
  winnerIds?: string[];
  teams?: Team[];
  variant?: 'sidebar' | 'featured';
  /** Only one visible board instance should pass true so hop sounds never double */
  playSounds?: boolean;
  /** Disable hop animation on secondary boards when featured board is already animating */
  disableAnimation?: boolean;
  /** Live score transition captured by parent room page across phase mounts */
  liveRoundTransition?: LiveRoundTransition | null;
  compact?: boolean;
}

export function ScoreboardPanel({
  players,
  myPlayerId,
  storytellerId,
  winningScore,
  lastRoundSummary,
  roundHistory,
  phase,
  winnerIds = [],
  teams = [],
  variant = 'sidebar',
  playSounds = false,
  disableAnimation = false,
  liveRoundTransition = null,
  compact = false,
}: ScoreboardPanelProps) {
  const [highlightedPlayerId, setHighlightedPlayerId] = useState<string | null>(null);
  const [rankChanges, setRankChanges] = useState<Record<string, number>>({});

  const handleRankChanges = useCallback((changes: Record<string, number>) => {
    setRankChanges(changes);
  }, []);

  const finishMarker = getFinishMarker(winningScore);
  const goalPrefix = teams.length > 0 ? 'Team goal' : 'Goal';
  const goalLabel =
    winningScore > BOARD_TRACK_SPACES
      ? `${goalPrefix} ${winningScore} · Lap ${finishMarker.targetLap + 1}`
      : `${goalPrefix} ${winningScore}`;
  const nameOf = (id: string) => players.find((p) => p.id === id)?.name ?? 'Departed';

  const isFeatured = variant === 'featured';

  return (
    <ParchmentSheet ornate={isFeatured} className={isFeatured ? 'p-4 sm:p-6' : 'p-3.5'}>
      <div className="flex items-center justify-between gap-2 pb-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#202A46] text-[#FFE592] border border-[#D4BA82]/65 shadow-xs">
            <Compass className="h-3.5 w-3.5" />
          </span>
          <div className="min-w-0">
            <h3
              className={`font-fantasy font-bold text-[#2E221A] truncate ${
                isFeatured ? 'text-base sm:text-lg' : 'text-sm'
              }`}
            >
              Lantern Trail
            </h3>
            {isFeatured && (
              <p className="font-display text-xs text-[#5F4D3E]">
                Follow every traveler&apos;s journey to the Observatory Tower
              </p>
            )}
          </div>
        </div>

        <span className="font-code text-[11px] font-bold text-[#5F4D3E] rounded-full bg-[#FFFBF2] border border-[#C6A76C]/70 px-2.5 py-0.5 whitespace-nowrap shrink-0">
          {goalLabel}
        </span>
      </div>

      <div className="gold-hairline mb-3" />

      {teams.length > 0 && (
        <ul aria-label="Team scores" className="mb-3 grid gap-1.5">
          {[...teams]
            .sort((a, b) => b.score - a.score)
            .map((team) => (
              <li
                key={team.playerIds.join()}
                className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-xs ${
                  team.playerIds.includes(myPlayerId)
                    ? 'border-[#713D46]/60 bg-[#FFF3E0] font-bold'
                    : 'border-[#C6A76C]/60 bg-[#FFFBF2]'
                } text-[#2E221A]`}
              >
                <span className="truncate">{team.playerIds.map(nameOf).join(' & ')}</span>
                <span className="font-code font-bold tabular-nums">{team.score}</span>
              </li>
            ))}
        </ul>
      )}

      {isFeatured ? (
        <div className="grid gap-5 md:grid-cols-12 items-start">
          <div className="md:col-span-7 w-full max-w-[440px] mx-auto">
            <LanternTrailBoard
              players={players}
              myPlayerId={myPlayerId}
              storytellerId={storytellerId}
              winningScore={winningScore}
              phase={phase}
              winnerIds={winnerIds}
              lastRoundSummary={lastRoundSummary}
              playSounds={playSounds}
              disableAnimation={disableAnimation}
              liveRoundTransition={liveRoundTransition}
              size="featured"
              highlightedPlayerId={highlightedPlayerId}
              onHighlightPlayer={setHighlightedPlayerId}
              onRankChanges={handleRankChanges}
            />
          </div>

          <div className="md:col-span-5 min-w-0">
            <BoardLegend
              players={players}
              myPlayerId={myPlayerId}
              storytellerId={storytellerId}
              phase={phase}
              winnerIds={winnerIds}
              lastRoundSummary={lastRoundSummary}
              roundHistory={roundHistory}
              rankChanges={rankChanges}
              highlightedPlayerId={highlightedPlayerId}
              onHighlightPlayer={setHighlightedPlayerId}
              compact={compact}
            />
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="w-full max-w-[360px] mx-auto">
            <LanternTrailBoard
              players={players}
              myPlayerId={myPlayerId}
              storytellerId={storytellerId}
              winningScore={winningScore}
              phase={phase}
              winnerIds={winnerIds}
              lastRoundSummary={lastRoundSummary}
              playSounds={playSounds}
              disableAnimation={disableAnimation}
              liveRoundTransition={liveRoundTransition}
              size="sidebar"
              highlightedPlayerId={highlightedPlayerId}
              onHighlightPlayer={setHighlightedPlayerId}
              onRankChanges={handleRankChanges}
            />
          </div>

          <BoardLegend
            players={players}
            myPlayerId={myPlayerId}
            storytellerId={storytellerId}
            phase={phase}
            winnerIds={winnerIds}
            lastRoundSummary={lastRoundSummary}
            roundHistory={roundHistory}
            rankChanges={rankChanges}
            highlightedPlayerId={highlightedPlayerId}
            onHighlightPlayer={setHighlightedPlayerId}
            compact={compact}
          />
        </div>
      )}
    </ParchmentSheet>
  );
}
