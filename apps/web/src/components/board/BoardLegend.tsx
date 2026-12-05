'use client';

import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { ArrowUp, BookOpen, ChevronDown, ChevronUp, Crown, Sparkles, WifiOff } from 'lucide-react';
import type { GamePhase, PlayerPublicState, RoundSummary } from '@lick-it/shared';
import { isBotThinking } from '@/lib/bot-thinking';
import { buildRoundRecapEntry } from '@/lib/round-history';
import { BotThinkingBadge } from '../BotThinkingBadge';
import { computeRankedPlayers } from './boardMath';
import { getSeatColor } from './seatColors';
import { StandeePawnSvg } from './BoardToken';

export interface BoardLegendProps {
  players: PlayerPublicState[];
  myPlayerId: string;
  storytellerId: string | null;
  phase?: GamePhase;
  winnerIds: string[];
  lastRoundSummary: RoundSummary | null;
  roundHistory: RoundSummary[];
  /** Optional map of playerId -> rank positions climbed in the most recent round */
  rankChanges?: Record<string, number>;
  /** Highlight a player row when hovering their token on the board */
  highlightedPlayerId?: string | null;
  onHighlightPlayer?: (playerId: string | null) => void;
  compact?: boolean;
}

export function BoardLegend({
  players,
  myPlayerId,
  storytellerId,
  phase,
  winnerIds,
  lastRoundSummary,
  roundHistory,
  rankChanges = {},
  highlightedPlayerId = null,
  onHighlightPlayer,
  compact = false,
}: BoardLegendProps) {
  const [showHistory, setShowHistory] = useState(false);

  const rankedPlayers = computeRankedPlayers(players);

  const deltaMap = new Map<string, number>();
  if (lastRoundSummary) {
    for (const b of lastRoundSummary.scoreBreakdowns) {
      deltaMap.set(b.playerId, b.totalDelta);
    }
  }

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <h4 className="font-fantasy text-[11px] font-bold uppercase tracking-[0.16em] text-[#5F4D3E]">
          Trail Standings
        </h4>
        <span className="text-[11px] font-medium text-[#5F4D3E]">
          {players.length} {players.length === 1 ? 'traveler' : 'travelers'}
        </span>
      </div>

      <ol className="space-y-1.5" aria-label="Player rankings">
        {rankedPlayers.map(({ player, rank }) => {
          const delta = deltaMap.get(player.id);
          const seatColor = getSeatColor(player.seatIndex);
          const isMe = player.id === myPlayerId;
          const isSt = player.id === storytellerId;
          const isWinner = winnerIds.includes(player.id);
          const isThinking = isBotThinking(player, phase, storytellerId);
          const rankGain = rankChanges[player.id] ?? 0;
          const isHighlighted = highlightedPlayerId === player.id;

          return (
            <li
              key={player.id}
              onMouseEnter={() => onHighlightPlayer?.(player.id)}
              onMouseLeave={() => onHighlightPlayer?.(null)}
              className={`flex items-center justify-between gap-2 rounded-xl border px-2 py-1.5 transition-colors ${
                isHighlighted
                  ? 'border-[#202A46] bg-[#FFFDF7] shadow-xs'
                  : isWinner
                    ? 'border-[#B69A62] bg-gradient-to-r from-[#FFF9E6] to-[#FFFBF2]'
                    : isMe
                      ? 'border-[#713D46]/60 bg-[#FFFBF2]'
                      : 'border-[#C6A76C]/55 bg-[#FFFBF2]/72'
              } ${!player.isConnected ? 'opacity-70' : ''}`}
            >
              <div className="flex items-center gap-1.5 min-w-0">
                {/* Tied-aware competition rank (1, 1, 3) */}
                <span
                  className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full font-fantasy text-[11px] font-bold ${
                    rank === 1
                      ? 'bg-[#202A46] text-[#FFE592] border border-[#D4BA82]/75'
                      : 'bg-[#E9DBBF] text-[#4E3D2E]'
                  }`}
                  aria-label={`Rank ${rank}`}
                >
                  {isWinner ? <Crown className="h-3 w-3" /> : rank}
                </span>

                {/* Matching miniature standee pawn icon */}
                <span className="h-7 w-6 shrink-0" aria-hidden="true">
                  <StandeePawnSvg
                    avatarId={player.avatar}
                    seatColor={seatColor}
                    isMe={isMe}
                    isStoryteller={isSt}
                    isWinner={isWinner}
                  />
                </span>

                {/* Player name + markers */}
                <div className="min-w-0">
                  <div className="flex items-center gap-1 flex-wrap">
                    <span className="truncate font-display text-xs sm:text-[13px] font-bold text-[#2E221A] max-w-[105px] sm:max-w-[130px]">
                      {player.name}
                    </span>
                    {isMe && (
                      <span className="rounded-full bg-[#713D46]/12 border border-[#713D46]/40 px-1.5 py-[1px] text-[9px] font-extrabold uppercase tracking-wider text-[#713D46]">
                        You
                      </span>
                    )}
                    {player.isBot && (
                      <span className="rounded-full bg-[#E9DBBF]/90 border border-[#B69A62]/65 px-1.5 py-[1px] text-[9px] font-extrabold uppercase tracking-wider text-[#5F4D3E]">
                        Bot
                      </span>
                    )}
                    {isSt && (
                      <span
                        title="Storyteller"
                        className="inline-flex items-center gap-0.5 rounded-full bg-[#B69A62]/20 border border-[#B69A62]/60 px-1.5 py-[1px] text-[9px] font-bold uppercase tracking-wide text-[#5E4518]"
                      >
                        <Sparkles className="h-2.5 w-2.5 text-[#9C7830]" />
                        {!compact && <span>Teller</span>}
                      </span>
                    )}
                    {isThinking && (
                      <BotThinkingBadge
                        tone="light"
                        variant={compact ? 'dots' : 'pill'}
                      />
                    )}
                    {!player.isConnected && (
                      <span title="Disconnected" className="text-[#713D46]">
                        <WifiOff className="h-3 w-3" />
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {/* Delta, rank climb, and total score */}
              <div className="flex items-center gap-1.5 shrink-0">
                {rankGain > 0 && (
                  <span
                    title={`Climbed ${rankGain} ${rankGain === 1 ? 'rank' : 'ranks'}`}
                    className="inline-flex items-center text-[10px] font-bold text-[#1E7255]"
                  >
                    <ArrowUp className="h-3 w-3 stroke-[2.5]" />
                  </span>
                )}
                {delta !== undefined && delta > 0 && (
                  <motion.span
                    key={`${lastRoundSummary?.roundNumber}-${player.id}-${delta}`}
                    initial={{ scale: 0.7, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    transition={{ type: 'spring', stiffness: 420, damping: 20 }}
                    className="font-code rounded-full bg-[#202A46] border border-[#D4BA82]/65 px-1.5 py-0.5 text-[10px] font-bold text-[#FFE592]"
                  >
                    +{delta}
                  </motion.span>
                )}
                <span className="font-code text-xs sm:text-sm font-extrabold text-[#2E221A] min-w-[2.2ch] text-right">
                  {player.score}
                </span>
              </div>
            </li>
          );
        })}
      </ol>

      {/* Collapsible Chapter History */}
      {roundHistory.length > 0 && (
        <div className="pt-2.5 border-t border-[#C6A76C]/50">
          <button
            type="button"
            onClick={() => setShowHistory((s) => !s)}
            aria-expanded={showHistory}
            className="flex min-h-[44px] sm:min-h-[36px] w-full items-center justify-between py-2 text-[11px] font-bold uppercase tracking-[0.14em] text-[#5F4D3E] hover:text-[#2E221A] transition cursor-pointer"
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
            <div className="mt-2 max-h-52 space-y-2 overflow-y-auto pr-1">
              {[...roundHistory].reverse().map((round) => {
                const entry = buildRoundRecapEntry(round, players);
                return (
                  <div
                    key={entry.roundNumber}
                    className="rounded-xl border border-[#C6A76C]/60 bg-[#FFFBF2]/92 p-2 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-fantasy text-[10px] font-bold uppercase tracking-wider text-[#713D46]">
                        Ch. {entry.roundNumber} · {entry.outcomeLabel}
                      </span>
                      <span className="truncate text-[11px] font-semibold text-[#5F4D3E]">
                        {entry.storytellerName}
                      </span>
                    </div>
                    <p className="mt-0.5 font-display italic text-sm leading-snug text-[#2E221A]">
                      &ldquo;{entry.clue}&rdquo;
                    </p>
                    <div className="mt-1 flex flex-wrap gap-1">
                      {entry.scorers.map((scorer) => (
                        <span
                          key={scorer.playerId}
                          className="rounded-full bg-[#F0E5CF] border border-[#C6A76C]/60 px-1.5 py-0.5 text-[10px] font-semibold text-[#2E221A]"
                        >
                          {scorer.name} +{scorer.totalDelta}
                        </span>
                      ))}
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
