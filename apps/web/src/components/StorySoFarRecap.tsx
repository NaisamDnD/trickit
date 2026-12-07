'use client';

import React, { useMemo } from 'react';
import { BookOpen, Eye, Sparkles } from 'lucide-react';
import type { PlayerPublicState, RoundSummary } from '@trickit/shared';
import { buildRoundRecapEntry } from '@/lib/round-history';
import { TEST_IDS } from '@/lib/test-ids';
import { AvatarBadge } from './AvatarBadge';
import { CardTile } from './CardTile';
import { ChapterDivider, ParchmentSheet } from './StorybookOrnaments';
import { BotPill } from './ui';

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
    <ParchmentSheet ornate className={`p-4 sm:p-6 text-left ${className}`}>
      <div data-testid={TEST_IDS.storySoFarRecap}>
        <ChapterDivider label="Chronicle Recap" tone="light" className="mb-3" />

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-midnight-blue text-gold-glow border border-gold-light/65 shadow-xs">
              <BookOpen className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <h3 className="font-fantasy text-lg sm:text-xl font-bold text-forest">
                Story so far
              </h3>
              <p className="font-display text-xs sm:text-sm text-ink-muted">
                Every whispered clue, painted card, and twist along the trail
              </p>
            </div>
          </div>

          <span className="font-code text-[11px] font-bold text-ink-muted rounded-full bg-paper border border-gold-border/70 px-2.5 py-0.5 whitespace-nowrap shrink-0">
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
              data-testid={TEST_IDS.recapRound(entry.roundNumber)}
              className="rounded-xl border border-gold-border/70 bg-paper/92 p-4 shadow-xs"
            >
              <div className="flex items-start gap-4">
                <div className="w-[82px] sm:w-24 shrink-0">
                  <CardTile
                    cardId={entry.storytellerCardId}
                    cardLabel={`Chapter ${entry.roundNumber} Storyteller card`}
                    variant="thumbnail"
                    interactive={false}
                    featuredFrame
                  />
                </div>

                <div className="min-w-0 flex-1 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-fantasy rounded-full bg-midnight-blue border border-gold-light/65 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-gold-glow">
                        Chapter {entry.roundNumber}
                      </span>
                      <span className="rounded-full bg-parchment border border-gold-border/70 px-2 py-0.5 text-[10px] font-bold text-burgundy">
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
                        <Sparkles className="h-3.5 w-3.5 shrink-0 text-gold" />
                      )}
                      <span className="truncate font-display text-xs sm:text-sm font-bold text-ink">
                        {entry.storytellerName}
                      </span>
                      {entry.storyteller?.isBot && <BotPill tone="light" />}
                    </div>
                  </div>

                  <blockquote className="font-display italic text-base sm:text-lg font-semibold leading-snug text-forest break-words">
                    &ldquo;{entry.clue}&rdquo;
                  </blockquote>

                  <div className="space-y-1">
                    <div className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-[0.14em] text-ink-muted">
                      <Eye className="h-3 w-3 text-burgundy" />
                      Who found it
                    </div>
                    {entry.finders.length > 0 ? (
                      <div className="flex flex-wrap gap-1.5">
                        {entry.finders.map((finder) => (
                          <span
                            key={finder.id}
                            className="inline-flex items-center gap-1 rounded-full border border-enchanted-teal/55 bg-[#EDF8F6] px-2 py-0.5 text-[11px] font-semibold text-forest max-w-full"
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
                      <p className="font-display text-xs text-ink-muted">
                        Nobody found the Storyteller&apos;s card
                      </p>
                    )}
                  </div>

                  <div className="space-y-1 pt-0.5">
                    <div className="text-[10px] font-bold uppercase tracking-[0.14em] text-ink-muted">
                      Points gained
                    </div>
                    {entry.scorers.length > 0 ? (
                      <div className="flex flex-wrap gap-1.5">
                        {entry.scorers.map((scorer) => (
                          <span
                            key={scorer.playerId}
                            title={scorer.reason}
                            className="inline-flex items-center gap-1 rounded-full border border-gold-border/70 bg-parchment px-2 py-0.5 text-[11px] font-semibold text-ink max-w-full"
                          >
                            <span className="truncate max-w-[110px]">{scorer.name}</span>
                            <span className="font-code font-bold text-burgundy">
                              +{scorer.totalDelta}
                            </span>
                          </span>
                        ))}
                      </div>
                    ) : (
                      <p className="font-display text-xs text-ink-muted">No points awarded</p>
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
