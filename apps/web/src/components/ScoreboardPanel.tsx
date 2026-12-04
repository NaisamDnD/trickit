'use client';

import React, { useState } from 'react';
import { motion } from 'framer-motion';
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
          <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#202A46] text-[#EBD191] border border-[#D4BA82]/60 shadow-xs">
            <Trophy className="h-3.5 w-3.5" />
          </span>
          <h3 className="font-fantasy text-sm sm:text-base font-bold text-[#2E221A]">
            Chronicle Ledger
          </h3>
        </div>
        <span className="font-code text-[11px] font-bold text-[#5F4D3E] rounded-full bg-[#FFFBF2] border border-[#C6A76C]/60 px-2.5 py-0.5 whitespace-nowrap shrink-0">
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
                  ? 'border-[#713D46]/55 bg-[#FFFBF2]'
                  : 'border-[#C6A76C]/60 bg-[#FFFBF2]/65'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="font-fantasy text-xs font-bold text-[#5F4D3E]/85 w-4 text-center">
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
                      <span className="truncate font-display text-sm font-semibold text-[#2E221A]">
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
                    <motion.span
                      key={`${lastRoundSummary?.roundNumber}-${player.id}-${delta}`}
                      initial={{ scale: 0.7, opacity: 0 }}
                      animate={{ scale: 1, opacity: 1 }}
                      transition={{ type: 'spring', stiffness: 420, damping: 20 }}
                      className="font-code rounded-full bg-[#202A46] border border-[#D4BA82]/60 px-1.5 py-0.5 text-[11px] font-bold text-[#EBD191]"
                    >
                      +{delta}
                    </motion.span>
                  )}
                  <span className="font-code text-sm font-bold text-[#2E221A] min-w-[2ch] text-right">
                    {player.score}
                  </span>
                </div>
              </div>

              {!compact && (
                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#D8C5A5]/70">
                  <div
                    className={`h-full rounded-full transition-all duration-500 ${
                      isSt
                        ? 'bg-gradient-to-r from-[#B69A62] to-[#EBD191]'
                        : isMe
                          ? 'bg-gradient-to-r from-[#713D46] to-[#9B5865]'
                          : 'bg-gradient-to-r from-[#202A46] to-[#4EA898]'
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
        <div className="mt-4 pt-3 border-t border-[#C6A76C]/50">
          <button
            type="button"
            onClick={() => setShowHistory((s) => !s)}
            className="flex w-full items-center justify-between text-xs font-bold uppercase tracking-[0.14em] text-[#5F4D3E] hover:text-[#2E221A] transition cursor-pointer"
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
                    className="rounded-xl border border-[#C6A76C]/60 bg-[#FFFBF2]/90 p-2.5 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-fantasy font-bold uppercase tracking-wider text-[#713D46]">
                        Ch. {round.roundNumber} · {outcomeLabel}
                      </span>
                      <span className="truncate font-semibold text-[#5F4D3E]">
                        {st?.name ?? 'Storyteller'}
                      </span>
                    </div>
                    <p className="mt-1 font-display italic text-[15px] leading-snug text-[#2E221A]">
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
                              className="rounded-full bg-[#F0E5CF] border border-[#C6A76C]/60 px-2 py-0.5 text-[10px] font-semibold text-[#2E221A]"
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
