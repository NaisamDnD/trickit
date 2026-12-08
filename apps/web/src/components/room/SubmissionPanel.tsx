'use client';

import React from 'react';
import { ArrowRight, Check, Sparkles } from 'lucide-react';
import { isSeated, isWatcher, type PlayerPublicState, type SanitizedGameState } from '@trickit/shared';
import { isBotThinking } from '@/lib/bot-thinking';
import { CardTile } from '@/components/CardTile';
import { MidnightPanel, ParchmentSheet, WaxSealBadge } from '@/components/StorybookOrnaments';
import { Button, PlayerChip } from '@/components/ui';
import { MobileActionBar } from './MobileActionBar';

export interface SubmissionPanelProps {
  gameState: SanitizedGameState;
  storyteller: PlayerPublicState | null;
  myPlayer: PlayerPublicState | null;
  nonStorytellers: PlayerPublicState[];
  handGridClass: string;
  selectedCardIds: string[];
  onToggleCard: (cardId: string) => void;
  onSubmitCards: () => void;
  actionBusy: boolean;
}

export function SubmissionPanel({
  gameState,
  storyteller,
  myPlayer,
  nonStorytellers,
  handGridClass,
  selectedCardIds,
  onToggleCard,
  onSubmitCards,
  actionBusy,
}: SubmissionPanelProps) {
  const playerSeated = isSeated(myPlayer);
  const submittedCount = nonStorytellers.filter((p) => p.hasSubmitted).length;
  const required = gameState.requiredSubmissions;
  const submitDisabled = selectedCardIds.length !== required || actionBusy;
  const submitLabel = actionBusy
    ? 'Submitting...'
    : `Submit ${required === 2 ? '2 Cards' : 'Card'}`;
  const isPicking = playerSeated && !gameState.isStoryteller && !myPlayer?.hasSubmitted;

  const statusChips = (
    <div className="mt-4 flex flex-wrap justify-center gap-2">
      {nonStorytellers.map((p) => (
        <PlayerChip
          key={p.id}
          player={p}
          variant="submission"
          done={p.hasSubmitted}
          thinking={isBotThinking(p, gameState.phase, gameState.storytellerId)}
        />
      ))}
    </div>
  );

  return (
    <>
      <div className="space-y-6">
      <ParchmentSheet ornate className="p-6 text-center">
        <div className="flex items-center justify-center gap-2 font-fantasy text-xs font-bold uppercase tracking-[0.2em] text-burgundy">
          <Sparkles className="h-3.5 w-3.5 text-gold" />
          {storyteller?.name ?? 'Storyteller'}&apos;s Clue
        </div>
        <blockquote className="mt-2 font-display italic text-3xl sm:text-5xl font-semibold text-forest leading-tight">
          &ldquo;{gameState.clue}&rdquo;
        </blockquote>

        <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
          <span className="font-code rounded-full bg-midnight-blue border border-gold-light/60 px-3.5 py-1 text-xs font-bold text-gold-bright">
            {submittedCount} / {nonStorytellers.length} illusions woven
          </span>
          {required === 2 && playerSeated && !gameState.isStoryteller && (
            <span className="rounded-full bg-burgundy/14 border border-burgundy/45 px-3.5 py-1 text-xs font-bold text-burgundy-deep">
              Select 2 cards (3-player rules)
            </span>
          )}
        </div>
      </ParchmentSheet>

      {!playerSeated ? (
        <MidnightPanel className="p-6 text-center">
          <h3 className="font-display text-xl font-bold text-cream">
            Players are weaving their decoy cards...
          </h3>
          <p className="mt-1 font-display text-base text-moonlight">
            {isWatcher(myPlayer)
              ? 'Cards will be revealed once everyone locks in their illusion.'
              : 'Waiting for the next game to take your seat.'}
          </p>
          {statusChips}
        </MidnightPanel>
      ) : gameState.isStoryteller ? (
        <MidnightPanel className="p-6 text-center">
          <h3 className="font-display text-xl font-bold text-cream">
            Other players are weaving their decoy cards...
          </h3>
          <p className="mt-1 font-display text-base text-moonlight">
            Wait by the candlelight while everyone matches your clue.
          </p>
          {statusChips}
        </MidnightPanel>
      ) : myPlayer?.hasSubmitted ? (
        <MidnightPanel className="p-6 text-center border-enchanted-teal/60">
          <WaxSealBadge tone="forest" className="mb-2">
            <Check className="h-3.5 w-3.5 text-[#6CC9A3]" />
            Illusion Sealed
          </WaxSealBadge>
          <h3 className="font-display text-xl font-bold text-cream">Decoy locked in!</h3>
          <p className="mt-1 font-display text-base text-moonlight">
            Waiting for the rest of the table ({submittedCount}/{nonStorytellers.length})...
          </p>
          {statusChips}
        </MidnightPanel>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-fantasy text-base sm:text-lg font-bold text-cream text-shadow-realm">
                Pick {required} {required === 1 ? 'card' : 'cards'} matching the clue
              </h3>
              <p className="text-xs text-cream-muted text-shadow-realm">
                Selected {selectedCardIds.length} of {required}
              </p>
            </div>
            <Button
              variant="wax"
              disabled={submitDisabled}
              onClick={onSubmitCards}
              className="hidden md:inline-flex"
            >
              {submitLabel}
              <ArrowRight className="h-4 w-4 text-gold-bright" />
            </Button>
          </div>

          <div className={handGridClass}>
            {gameState.myHand.map((cardId, idx) => (
              <CardTile
                key={cardId}
                cardId={cardId}
                cardLabel={`Card ${idx + 1} of ${gameState.myHand.length}`}
                selected={selectedCardIds.includes(cardId)}
                selectionColor="coral"
                onSelect={() => onToggleCard(cardId)}
              />
            ))}
          </div>
        </div>
      )}
      </div>

      {isPicking && (
        <MobileActionBar
          title={<>&ldquo;{gameState.clue}&rdquo;</>}
          subtitle={`Selected ${selectedCardIds.length} of ${required}`}
          action={
            <Button
              variant="wax"
              disabled={submitDisabled}
              onClick={onSubmitCards}
              className="shrink-0 gap-1.5 px-4"
            >
              {submitLabel}
              <ArrowRight className="h-4 w-4 text-gold-bright" />
            </Button>
          }
        />
      )}
    </>
  );
}
