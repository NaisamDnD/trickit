'use client';

import React, { useState } from 'react';
import { ChevronDown, ChevronUp, Trophy, History } from 'lucide-react';
import type { PlayerPublicState, RoundSummary } from '@lick-it/shared';
import { AvatarBadge } from './AvatarBadge';

interface ScoreboardPanelProps {
  players: PlayerPublicState[];
  myPlayerId: string;
  storytellerId: string | null;
  winningScore: number;
  lastRoundSummary: RoundSummary | null;
  roundHistory: RoundSummary[];
  compact?: boolean;
}

export function ScoreboardPanel({
  players,
  myPlayerId,
  storytellerId,
  winningScore,
  lastRoundSummary,
  roundHistory,
  compact = false,
}: ScoreboardPanelProps) {
  const [showHistory, setShowHistory] = useState(false);

  const sortedPlayers = [...players].sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.seatIndex - b.seatIndex;
  });

  const deltaMap = new Map<string, number>();
  if (lastRoundSummary) {
    for (const b of lastRoundSummary.scoreBreakdowns) {
      deltaMap.set(b.playerId, b.totalDelta);
    }
  }

  return (
    <div className="rounded-3xl border border-sand bg-surface/80 p-4 shadow-panel">
      <div className="flex items-center justify-between gap-2 mb-3">
        <div className="flex items-center gap-2">
          <Trophy className="h-4 w-4 text-gold" />
          <h3 className="font-display text-base font-bold text-ink">Scoreboard</h3>
        </div>
        <span className="font-code text-xs font-semibold text-plum/75 rounded-full bg-canvas border border-sand px-2.5 py-0.5">
          Goal: {winningScore}
        </span>
      </div>

      <ul className="space-y-2">
        {sortedPlayers.map((player, index) => {
          const delta = deltaMap.get(player.id);
          const pct = Math.min(100, Math.round((player.score / Math.max(1, winningScore)) * 100));
          const isMe = player.id === myPlayerId;
          const isSt = player.id === storytellerId;

          return (
            <li
              key={player.id}
              className={`rounded-2xl border p-2.5 transition-colors ${
                isMe
                  ? 'border-coral/40 bg-canvas'
                  : 'border-sand/80 bg-canvas/65'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="font-code text-xs font-bold text-plum/60 w-4 text-center">
                    {index + 1}
                  </span>
                  <AvatarBadge
                    avatarId={player.avatar}
                    name={player.name}
                    size="xs"
                    isHost={player.isHost}
                    isStoryteller={isSt}
                    isConnected={player.isConnected}
                    showStatusDot
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate text-sm font-semibold text-ink">
                        {player.name}
                      </span>
                      {isMe && (
                        <span className="text-[10px] font-bold uppercase tracking-wider text-coral">
                          You
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {delta !== undefined && delta > 0 && (
                    <span className="font-code rounded-full bg-teal/15 px-1.5 py-0.5 text-[11px] font-bold text-teal">
                      +{delta}
                    </span>
                  )}
                  <span className="font-code text-sm font-bold text-ink min-w-[2ch] text-right">
                    {player.score}
                  </span>
                </div>
              </div>

              {!compact && (
                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-sand/60">
                  <div
                    className={`h-full rounded-full transition-all duration-500 ${
                      isSt ? 'bg-gold' : isMe ? 'bg-coral' : 'bg-teal'
                    }`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
              )}
            </li>
          );
        })}
      </ul>

      {/* Collapsible Round History */}
      {roundHistory.length > 0 && (
        <div className="mt-4 border-t border-sand pt-3">
          <button
            type="button"
            onClick={() => setShowHistory((s) => !s)}
            className="flex w-full items-center justify-between text-xs font-bold uppercase tracking-wider text-plum/80 hover:text-ink transition cursor-pointer"
          >
            <span className="inline-flex items-center gap-1.5">
              <History className="h-3.5 w-3.5" />
              Round History ({roundHistory.length})
            </span>
            {showHistory ? (
              <ChevronUp className="h-4 w-4" />
            ) : (
              <ChevronDown className="h-4 w-4" />
            )}
          </button>

          {showHistory && (
            <div className="mt-2.5 max-h-64 space-y-2 overflow-y-auto pr-1">
              {[...roundHistory].reverse().map((round) => {
                const st = players.find((p) => p.id === round.storytellerId);
                return (
                  <div
                    key={round.roundNumber}
                    className="rounded-xl border border-sand bg-canvas p-2.5 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-code font-bold text-plum/70">
                        R{round.roundNumber}
                      </span>
                      <span className="truncate font-semibold text-ink">
                        {st?.name ?? 'Storyteller'}
                      </span>
                    </div>
                    <p className="mt-1 font-display italic text-sm text-ink">
                      &ldquo;{round.clue}&rdquo;
                    </p>
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      {round.scoreBreakdowns
                        .filter((b) => b.totalDelta > 0)
                        .map((b) => {
                          const p = players.find((pl) => pl.id === b.playerId);
                          return (
                            <span
                              key={b.playerId}
                              className="rounded-full bg-surface border border-sand px-2 py-0.5 text-[10px] font-semibold text-ink"
                            >
                              {p?.name ?? 'Player'} +{b.totalDelta}
                            </span>
                          );
                        })}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
