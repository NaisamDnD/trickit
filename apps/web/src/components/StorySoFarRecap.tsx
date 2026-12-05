'use client';

import React, { useMemo } from 'react';
import { BookOpen, Eye, Sparkles } from 'lucide-react';
import type { PlayerPublicState, RoundSummary } from '@lick-it/shared';
import { buildRoundRecapEntry } from '@/lib/round-history';
import { AvatarBadge } from './AvatarBadge';
import { CardTile } from './CardTile';
import { ChapterDivider, ParchmentSheet } from './StorybookOrnaments';

export interface StorySoFarRecapProps {
  roundHistory: RoundSummary[];
  players: PlayerPublicState[];
  className?: string;
}

export function StorySoFarRecap({
  roundHistory,
  players,
  className = '',
}: StorySoFarRecapProps) {
  const entries = useMemo(
    () => roundHistory.map((round) => buildRoundRecapEntry(round, players)),
    [roundHistory, players],
  );

  if (entries.length === 0) {
    return null;
  }

  return (
    <ParchmentSheet
      ornate
      className={`p-4 sm:p-6 text-left ${className}`}
    >
      <div data-testid="story-so-far-recap">
        <ChapterDivider label="Chronicle Recap" tone="light" className="mb-3" />

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#202A46] text-[#FFE592] border border-[#D4BA82]/65 shadow-xs">
              <BookOpen className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <h3 className="font-fantasy text-lg sm:text-xl font-bold text-[#172B27]">
                Story so far
              </h3>
              <p className="font-display text-xs sm:text-sm text-[#5F4D3E]">
                Every whispered clue, painted card, and twist along the trail
              </p>
            </div>
          </div>

          <span className="font-code text-[11px] font-bold text-[#5F4D3E] rounded-full bg-[#FFFBF2] border border-[#C6A76C]/70 px-2.5 py-0.5 whitespace-nowrap shrink-0">
            {entries.length} {entries.length === 1 ? 'chapter' : 'chapters'}
          </span>
        </div>

        <div className="gold-hairline my-4" />

        <ol
          aria-label="Story so far round recap"
          className="max-h-[460px] sm:max-h-[540px] space-y-4 overflow-y-auto pr-1"
        >
          {entries.map((entry) => (
            <li
              key={entry.roundNumber}
              data-testid={`recap-round-${entry.roundNumber}`}
              className="rounded-xl border border-[#C6A76C]/70 bg-[#FFFBF2]/92 p-4 shadow-xs"
            >
              <div className="flex items-start gap-4">
                {/* Storyteller's Illustrated Card Thumbnail */}
                <div className="w-[82px] sm:w-24 shrink-0">
                  <CardTile
                    cardId={entry.storytellerCardId}
                    cardLabel={`Chapter ${entry.roundNumber} Storyteller card`}
                    variant="thumbnail"
                    interactive={false}
                    featuredFrame
                  />
                </div>

                {/* Chapter Narrative Details */}
                <div className="min-w-0 flex-1 space-y-2.5">
                  {/* Top Meta Row: Chapter + Outcome + Storyteller */}
                  <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-fantasy rounded-full bg-[#202A46] border border-[#D4BA82]/65 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#FFE592]">
                        Chapter {entry.roundNumber}
                      </span>
                      <span className="rounded-full bg-[#F0E5CF] border border-[#C6A76C]/70 px-2 py-0.5 text-[10px] font-bold text-[#713D46]">
                        {entry.outcomeLabel}
                      </span>
                    </div>

                    <div className="inline-flex items-center gap-1.5 min-w-0 max-w-full">
                      {entry.storyteller ? (
                        <AvatarBadge
                          avatarId={entry.storyteller.avatar}
                          name={entry.storytellerName}
                          size="xs"
                          isStoryteller
                        />
                      ) : (
                        <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#B69A62]" />
                      )}
                      <span className="truncate font-display text-xs sm:text-sm font-bold text-[#2E221A]">
                        {entry.storytellerName}
                      </span>
                      {entry.storyteller?.isBot && (
                        <span className="shrink-0 rounded-full border border-[#B69A62]/70 bg-[#F0E5CF] px-1.5 py-[1px] font-fantasy text-[9px] font-bold uppercase tracking-wider text-[#5F4D3E]">
                          Bot
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Clue */}
                  <blockquote className="font-display italic text-base sm:text-lg font-semibold leading-snug text-[#172B27] break-words">
                    &ldquo;{entry.clue}&rdquo;
                  </blockquote>

                  {/* Who found the storyteller's card */}
                  <div className="space-y-1">
                    <div className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-[0.14em] text-[#5F4D3E]">
                      <Eye className="h-3 w-3 text-[#713D46]" />
                      Who found it
                    </div>
                    {entry.finders.length > 0 ? (
                      <div className="flex flex-wrap gap-1.5">
                        {entry.finders.map((finder) => (
                          <span
                            key={finder.id}
                            className="inline-flex items-center gap-1 rounded-full border border-[#4EA898]/55 bg-[#EDF8F6] px-2 py-0.5 text-[11px] font-semibold text-[#172B27] max-w-full"
                          >
                            {finder.player && (
                              <AvatarBadge
                                avatarId={finder.player.avatar}
                                size="xs"
                                className="!h-4 !w-4 !border"
                              />
                            )}
                            <span className="truncate max-w-[120px]">{finder.name}</span>
                          </span>
                        ))}
                      </div>
                    ) : (
                      <p className="font-display text-xs text-[#5F4D3E]">
                        Nobody found the Storyteller&apos;s card
                      </p>
                    )}
                  </div>

                  {/* Points gained */}
                  <div className="space-y-1 pt-0.5">
                    <div className="text-[10px] font-bold uppercase tracking-[0.14em] text-[#5F4D3E]">
                      Points gained
                    </div>
                    {entry.scorers.length > 0 ? (
                      <div className="flex flex-wrap gap-1.5">
                        {entry.scorers.map((scorer) => (
                          <span
                            key={scorer.playerId}
                            title={scorer.reason}
                            className="inline-flex items-center gap-1 rounded-full border border-[#C6A76C]/70 bg-[#F0E5CF] px-2 py-0.5 text-[11px] font-semibold text-[#2E221A] max-w-full"
                          >
                            <span className="truncate max-w-[110px]">{scorer.name}</span>
                            <span className="font-code font-bold text-[#713D46]">
                              +{scorer.totalDelta}
                            </span>
                          </span>
                        ))}
                      </div>
                    ) : (
                      <p className="font-display text-xs text-[#5F4D3E]">
                        No points awarded
                      </p>
                    )}
                  </div>
                </div>
              </div>
            </li>
          ))}
        </ol>
      </div>
    </ParchmentSheet>
  );
}
