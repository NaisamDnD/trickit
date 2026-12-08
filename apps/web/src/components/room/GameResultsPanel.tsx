'use client';

import React, { useEffect, useRef, useState } from 'react';
import { m } from 'framer-motion';
import { Copy, Crown, Download, RotateCcw, Share2 } from 'lucide-react';
import type { PlayerPublicState, SanitizedGameState } from '@trickit/shared';
import { useToast } from '@/lib/app-providers';
import type { LiveRoundTransition } from '@/lib/round-transition';
import {
  canCopyResultsImage,
  canShareResults,
  copyResultsImage,
  downloadResults,
  prepareShareResults,
  shareResults,
  type PreparedShareResults,
} from '@/lib/share-results';
import { buildShareResultsModel } from '@/lib/share-results-model';
import { TEST_IDS } from '@/lib/test-ids';
import { AvatarBadge } from '@/components/AvatarBadge';
import { ScoreboardPanel } from '@/components/ScoreboardPanel';
import { StorySoFarRecap } from '@/components/StorySoFarRecap';
import { ChapterDivider, ParchmentSheet } from '@/components/StorybookOrnaments';
import { BotPill, Button } from '@/components/ui';

export interface GameResultsPanelProps {
  gameState: SanitizedGameState;
  activePlayers: PlayerPublicState[];
  playerMap: Map<string, PlayerPublicState>;
  hostPlayer: PlayerPublicState | null;
  liveRoundTransition: LiveRoundTransition | null;
  actionBusy: boolean;
  onPlayAgain: () => void;
  onLeave: () => void;
}

export function GameResultsPanel({
  gameState,
  activePlayers,
  playerMap,
  hostPlayer,
  liveRoundTransition,
  actionBusy,
  onPlayAgain,
  onLeave,
}: GameResultsPanelProps) {
  const pushToast = useToast();
  const [sharingResults, setSharingResults] = useState(false);
  const [prepared, setPrepared] = useState<{ key: string; value: PreparedShareResults } | null>(
    null,
  );

  const shareInput = {
    roomName: gameState.settings.roomName,
    players: gameState.players,
    winnerIds: gameState.winnerIds,
    roundHistory: gameState.roundHistory,
  };
  const shareKey = JSON.stringify(buildShareResultsModel(shareInput));
  const shareInputRef = useRef(shareInput);
  shareInputRef.current = shareInput;

  useEffect(() => {
    let live = true;
    prepareShareResults(shareInputRef.current)
      .then((value) => {
        if (live) setPrepared({ key: shareKey, value });
      })
      // A failed early render is retried, and reported, when the player taps Share.
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [shareKey]);

  const readyResults = prepared?.key === shareKey ? prepared.value : null;

  const runShareAction = async (
    action: (ready: PreparedShareResults) => Promise<string | null>,
    failure: string,
  ) => {
    if (sharingResults) return;
    setSharingResults(true);
    try {
      const done = await action(readyResults ?? (await prepareShareResults(shareInput)));
      if (done) pushToast(done, 'success');
    } catch {
      pushToast(failure, 'error');
    } finally {
      setSharingResults(false);
    }
  };

  return (
    <div className="space-y-6">
      <m.div
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
      >
        <ParchmentSheet ornate className="p-7 sm:p-10 text-center">
          <ChapterDivider label="The Final Chapter" tone="light" className="mb-5" />

          <div className="flex items-center justify-center gap-5 mb-4">
            <img
              src="/assets/characters/vesper-hero.webp"
              alt="Vesper celebrating the champion"
              className="hidden sm:block h-36 w-auto drop-shadow-[0_12px_20px_rgba(30,20,12,0.35)] select-none"
              draggable={false}
            />
            <div className="flex flex-col items-center">
              <div className="mb-3 flex h-16 w-16 items-center justify-center rounded-full bg-gradient-to-br from-gold-pale via-[#CFAF6B] to-[#9B7E43] border-2 border-cream text-forest shadow-[0_10px_28px_rgba(155,126,67,0.48)]">
                <Crown className="h-8 w-8" />
              </div>
              <span className="font-fantasy text-xs font-bold uppercase tracking-[0.22em] text-burgundy">
                Tale Complete
              </span>
              <h2 className="mt-1.5 font-fantasy text-3xl sm:text-4xl font-bold text-forest">
                {gameState.winnerIds.length > 1
                  ? "It's a Tie for Victory!"
                  : `${playerMap.get(gameState.winnerIds[0])?.name ?? 'Champion'} wins`}
              </h2>
            </div>
          </div>

          <div className="mt-6 flex flex-wrap justify-center gap-4">
            {gameState.winnerIds.map((wid) => {
              const winner = playerMap.get(wid);
              if (!winner) return null;
              return (
                <div
                  key={wid}
                  className="flex flex-col items-center rounded-2xl border border-gold/80 bg-paper px-7 py-5 shadow-md"
                >
                  <AvatarBadge
                    avatarId={winner.avatar}
                    isPremium={winner.isPremium}
                    name={winner.name}
                    size="lg"
                    isStoryteller
                  />
                  <div className="mt-2.5 flex items-center gap-1.5">
                    <span className="font-display text-lg font-bold text-forest">
                      {winner.name}
                    </span>
                    {winner.isBot && <BotPill tone="light" />}
                  </div>
                  <span className="mt-0.5 font-code text-sm font-bold text-burgundy">
                    {winner.score} pts
                  </span>
                </div>
              );
            })}
          </div>

          <div className="mt-7 text-left">
            <ScoreboardPanel
              variant="featured"
              players={activePlayers}
              myPlayerId={gameState.myPlayerId}
              storytellerId={gameState.storytellerId}
              winningScore={gameState.settings.winningScore}
              lastRoundSummary={gameState.lastRoundSummary}
              roundHistory={gameState.roundHistory}
              phase={gameState.phase}
              winnerIds={gameState.winnerIds}
              teams={gameState.teams}
              playSounds
              liveRoundTransition={liveRoundTransition}
            />
          </div>

          <div className="mt-8 flex flex-col items-center gap-3">
            <div className="flex flex-wrap items-center justify-center gap-3">
              {gameState.isHost && (
                <Button variant="wax" size="lg" disabled={actionBusy} onClick={onPlayAgain}>
                  <RotateCcw className="h-4 w-4 text-gold-bright" />
                  {actionBusy ? 'Starting...' : 'Play Again'}
                </Button>
              )}
              {readyResults && canShareResults(readyResults) && (
                <Button
                  variant="pill"
                  size="lg"
                  onClick={() =>
                    void runShareAction(async (ready) => {
                      await shareResults(ready);
                      return null;
                    }, 'Could not share results. Try Copy or Download.')
                  }
                  disabled={sharingResults}
                  data-testid={TEST_IDS.shareResultsBtn}
                  className="font-bold disabled:opacity-60"
                >
                  <Share2 className="h-4 w-4 text-gold-bright" />
                  Share
                </Button>
              )}
              {canCopyResultsImage() && (
                <Button
                  variant="pill"
                  size="lg"
                  onClick={() =>
                    void runShareAction(async (ready) => {
                      await copyResultsImage(ready);
                      return 'Results image copied. Paste it anywhere.';
                    }, 'Could not copy the image. Try Download.')
                  }
                  disabled={sharingResults}
                  className="font-bold disabled:opacity-60"
                >
                  <Copy className="h-4 w-4 text-gold-bright" />
                  Copy image
                </Button>
              )}
              <Button
                variant="pill"
                size="lg"
                onClick={() =>
                  void runShareAction(async (ready) => {
                    downloadResults(ready);
                    return 'Results card saved';
                  }, 'Could not save the results card. Please try again.')
                }
                disabled={sharingResults}
                className="font-bold disabled:opacity-60"
              >
                <Download className="h-4 w-4 text-gold-bright" />
                Download
              </Button>
              <Button variant="parchment" size="lg" onClick={onLeave} className="border-gold/70">
                Return to Realm
              </Button>
            </div>
            {!gameState.isHost && (
              <p className="font-display text-sm text-ink-muted">
                {hostPlayer && !hostPlayer.isConnected
                  ? 'The host is currently disconnected…'
                  : 'Waiting for the host to begin a new tale…'}
              </p>
            )}
          </div>
        </ParchmentSheet>
      </m.div>

      <StorySoFarRecap roundHistory={gameState.roundHistory} players={gameState.players} />
    </div>
  );
}
