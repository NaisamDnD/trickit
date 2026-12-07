'use client';

import React from 'react';
import { m } from 'framer-motion';
import { ArrowRight } from 'lucide-react';
import type { PlayerPublicState, SanitizedGameState } from '@trickit/shared';
import type { LiveRoundTransition } from '@/lib/round-transition';
import { AvatarBadge } from '@/components/AvatarBadge';
import { CardTile } from '@/components/CardTile';
import { ScoreboardPanel } from '@/components/ScoreboardPanel';
import { ParchmentSheet } from '@/components/StorybookOrnaments';
import { BotPill, Button } from '@/components/ui';

export interface RoundResultsPanelProps {
  gameState: SanitizedGameState;
  activePlayers: PlayerPublicState[];
  playerMap: Map<string, PlayerPublicState>;
  liveRoundTransition: LiveRoundTransition | null;
  actionBusy: boolean;
  onNextRound: () => void;
}

export function RoundResultsPanel({
  gameState,
  activePlayers,
  playerMap,
  liveRoundTransition,
  actionBusy,
  onNextRound,
}: RoundResultsPanelProps) {
  const summary = gameState.lastRoundSummary;

  return (
    <div className="space-y-6">
      {summary && (
        <ParchmentSheet ornate className="p-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <span className="font-fantasy text-xs font-bold uppercase tracking-[0.2em] text-burgundy">
                Round {summary.roundNumber} Results
              </span>
              <h2 className="mt-1 font-display text-2xl sm:text-3xl font-extrabold text-forest">
                {summary.outcome === 'ALL_GUESSED'
                  ? 'Everyone guessed it'
                  : summary.outcome === 'NONE_GUESSED'
                    ? 'Nobody guessed it'
                    : 'Sweet spot'}
              </h2>
              <p className="mt-1 font-display text-base text-ink-muted">
                {summary.outcome === 'ALL_GUESSED'
                  ? 'The clue was too clear — Storyteller earns 0, while all other players receive +2.'
                  : summary.outcome === 'NONE_GUESSED'
                    ? 'The clue was too veiled — Storyteller earns 0, while all other players receive +2.'
                    : 'Some travelers found the true card — +3 to the Storyteller and each keen guesser'}
              </p>
              <p className="mt-2 font-display italic text-lg text-ink">
                Clue: &ldquo;{summary.clue}&rdquo;
              </p>
            </div>

            {gameState.isHost ? (
              <Button
                variant="wax"
                size="lg"
                disabled={actionBusy}
                onClick={onNextRound}
                className="shrink-0"
              >
                {actionBusy ? 'Advancing...' : 'Next Round'}
                <ArrowRight className="h-4 w-4 text-gold-bright" />
              </Button>
            ) : (
              <span className="rounded-full border border-gold-border/70 bg-paper px-4 py-2 text-xs font-bold text-ink-muted shrink-0">
                Waiting for host to turn the page...
              </span>
            )}
          </div>
        </ParchmentSheet>
      )}

      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 gap-4 sm:gap-5">
        {gameState.revealedSubmissions.map((sub, idx) => {
          const owner = sub.ownerId ? playerMap.get(sub.ownerId) ?? null : null;
          const voters = (sub.voterIds ?? [])
            .map((vid) => playerMap.get(vid))
            .filter((p): p is PlayerPublicState => Boolean(p));

          return (
            <CardTile
              key={sub.submissionId}
              cardId={sub.cardId}
              cardLabel={`Revealed card ${idx + 1} of ${gameState.revealedSubmissions.length}`}
              interactive={false}
              isStorytellerCard={Boolean(sub.isStoryteller)}
              isOwnCard={sub.ownerId === gameState.myPlayerId}
              ownerPlayer={owner}
              voters={voters}
            />
          );
        })}
      </div>

      <ScoreboardPanel
        variant="featured"
        players={activePlayers}
        myPlayerId={gameState.myPlayerId}
        storytellerId={gameState.storytellerId}
        winningScore={gameState.settings.winningScore}
        lastRoundSummary={summary}
        roundHistory={gameState.roundHistory}
        phase={gameState.phase}
        winnerIds={gameState.winnerIds}
        teams={gameState.teams}
        playSounds
        liveRoundTransition={liveRoundTransition}
      />

      {summary && (
        <ParchmentSheet className="p-4 sm:p-5">
          <h3 className="font-fantasy text-lg font-bold text-forest mb-3">
            Points Earned This Round
          </h3>
          <div className="gold-hairline mb-3.5" />
          <div className="grid gap-2.5 sm:grid-cols-2 min-w-0">
            {summary.scoreBreakdowns.map((b, idx) => {
              const p = playerMap.get(b.playerId);
              if (!p) return null;
              return (
                <m.div
                  key={b.playerId}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: idx * 0.05, duration: 0.25 }}
                  className="flex items-start justify-between gap-2.5 min-w-0 rounded-xl border border-gold-border/60 bg-paper/92 p-3"
                >
                  <div className="flex items-start gap-2.5 min-w-0 flex-1">
                    <AvatarBadge
                      avatarId={p.avatar}
                      isPremium={p.isPremium}
                      name={p.name}
                      size="sm"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                        <span className="truncate font-display text-sm font-bold text-ink">
                          {p.name}
                        </span>
                        {p.isBot && <BotPill tone="light" />}
                      </div>
                      <div className="mt-0.5 break-words text-xs leading-snug text-ink-muted">
                        {b.reason}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0 pt-0.5">
                    <span
                      className={`font-code rounded-full px-2.5 py-0.5 text-xs font-bold border ${
                        b.totalDelta > 0
                          ? 'bg-midnight-blue border-gold-light/65 text-gold-bright'
                          : 'bg-parchment border-gold-border/60 text-ink-muted'
                      }`}
                    >
                      +{b.totalDelta}
                    </span>
                    <span className="font-code text-sm font-bold text-ink min-w-[2ch] text-right">
                      {b.newScore}
                    </span>
                  </div>
                </m.div>
              );
            })}
          </div>
        </ParchmentSheet>
      )}
    </div>
  );
}
