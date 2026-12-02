'use client';

import React, { useState } from 'react';
import { BookOpen, ChevronDown, ChevronUp, Trophy } from 'lucide-react';
import type { PlayerPublicState, RoundSummary } from '@lick-it/shared';
import { AvatarBadge } from './AvatarBadge';
import { ParchmentSheet } from './StorybookOrnaments';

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
    <ParchmentSheet className="p-4">
      <div className="flex items-center justify-between gap-2 pb-2.5">
        <div className="flex items-center gap-2">
          <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#172B27] text-[#D4BA82] border border-[#B69A62]/50 shadow-xs">
            <Trophy className="h-3.5 w-3.5" />
          </span>
          <h3 className="font-display text-base font-bold text-[#342820]">
            Chronicle Ledger
          </h3>
        </div>
        <span className="font-code text-[11px] font-bold text-[#645244] rounded-full bg-[#F7EFE0] border border-[#D8C5A5] px-2.5 py-0.5">
          Goal {winningScore}
        </span>
      </div>

      <div className="gold-hairline mb-3" />

      <ul className="space-y-2">
        {sortedPlayers.map((player, index) => {
          const delta = deltaMap.get(player.id);
          const pct = Math.min(100, Math.round((player.score / Math.max(1, winningScore)) * 100));
          const isMe = player.id === myPlayerId;
          const isSt = player.id === storytellerId;

          return (
            <li
              key={player.id}
              className={`rounded-xl border p-2.5 transition-colors ${
                isMe
                  ? 'border-[#713D46]/45 bg-[#F7EFE0]'
                  : 'border-[#D8C5A5]/85 bg-[#F7EFE0]/55'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="font-literary text-xs font-bold text-[#645244]/80 w-4 text-center">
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
                      <span className="truncate font-display text-sm font-semibold text-[#342820]">
                        {player.name}
                      </span>
                      {isMe && (
                        <span className="text-[10px] font-bold uppercase tracking-wider text-[#713D46]">
                          You
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {delta !== undefined && delta > 0 && (
                    <span className="font-code rounded-full bg-[#172B27] border border-[#B69A62]/50 px-1.5 py-0.5 text-[11px] font-bold text-[#D4BA82]">
                      +{delta}
                    </span>
                  )}
                  <span className="font-code text-sm font-bold text-[#342820] min-w-[2ch] text-right">
                    {player.score}
                  </span>
                </div>
              </div>

              {!compact && (
                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#D8C5A5]/65">
                  <div
                    className={`h-full rounded-full transition-all duration-500 ${
                      isSt
                        ? 'bg-gradient-to-r from-[#B69A62] to-[#D4BA82]'
                        : isMe
                          ? 'bg-gradient-to-r from-[#713D46] to-[#9B5865]'
                          : 'bg-gradient-to-r from-[#223C36] to-[#3B6B5F]'
                    }`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
              )}
            </li>
          );
        })}
      </ul>

      {/* Collapsible Chapter History */}
      {roundHistory.length > 0 && (
        <div className="mt-4 pt-3 border-t border-[#D8C5A5]">
          <button
            type="button"
            onClick={() => setShowHistory((s) => !s)}
            className="flex w-full items-center justify-between text-xs font-bold uppercase tracking-[0.14em] text-[#645244] hover:text-[#342820] transition cursor-pointer"
          >
            <span className="inline-flex items-center gap-1.5">
              <BookOpen className="h-3.5 w-3.5 text-[#B69A62]" />
              Chapter History ({roundHistory.length})
            </span>
            {showHistory ? (
              <ChevronUp className="h-4 w-4 text-[#B69A62]" />
            ) : (
              <ChevronDown className="h-4 w-4 text-[#B69A62]" />
            )}
          </button>

          {showHistory && (
            <div className="mt-2.5 max-h-64 space-y-2 overflow-y-auto pr-1">
              {[...roundHistory].reverse().map((round) => {
                const st = players.find((p) => p.id === round.storytellerId);
                const outcomeLabel =
                  round.outcome === 'ALL_GUESSED'
                    ? 'All guessed'
                    : round.outcome === 'NONE_GUESSED'
                      ? 'None guessed'
                      : 'Split';
                return (
                  <div
                    key={round.roundNumber}
                    className="rounded-xl border border-[#D8C5A5] bg-[#F7EFE0]/85 p-2.5 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-literary font-bold uppercase tracking-wider text-[#713D46]">
                        Ch. {round.roundNumber} · {outcomeLabel}
                      </span>
                      <span className="truncate font-semibold text-[#645244]">
                        {st?.name ?? 'Storyteller'}
                      </span>
                    </div>
                    <p className="mt-1 font-literary italic text-[15px] leading-snug text-[#342820]">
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
                              className="rounded-full bg-[#F0E5CF] border border-[#D8C5A5] px-2 py-0.5 text-[10px] font-semibold text-[#342820]"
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
    </ParchmentSheet>
  );
}
