'use client';

import React from 'react';
import { ArrowRight, Sparkles } from 'lucide-react';
import {
  CLUE_MAX_LENGTH,
  isSeated,
  isWatcher,
  type PlayerPublicState,
  type SanitizedGameState,
} from '@trickit/shared';
import { isBotThinking } from '@/lib/bot-thinking';
import { AvatarBadge } from '@/components/AvatarBadge';
import { BotThinkingBadge } from '@/components/BotThinkingBadge';
import { CardTile } from '@/components/CardTile';
import { MidnightPanel, ParchmentSheet, WaxSealBadge } from '@/components/StorybookOrnaments';
import { BotPill, Button, Input } from '@/components/ui';
import { MobileActionBar } from './MobileActionBar';

export interface CluePanelProps {
  gameState: SanitizedGameState;
  storyteller: PlayerPublicState | null;
  myPlayer: PlayerPublicState | null;
  handGridClass: string;
  selectedCardIds: string[];
  clueInput: string;
  onClueChange: (value: string) => void;
  onToggleCard: (cardId: string) => void;
  onSubmitClue: (e?: React.FormEvent) => void;
  actionBusy: boolean;
}

export function CluePanel({
  gameState,
  storyteller,
  myPlayer,
  handGridClass,
  selectedCardIds,
  clueInput,
  onClueChange,
  onToggleCard,
  onSubmitClue,
  actionBusy,
}: CluePanelProps) {
  const playerSeated = isSeated(myPlayer);
  const canSubmitClue = playerSeated && gameState.isStoryteller;
  const submitDisabled = selectedCardIds.length !== 1 || !clueInput.trim() || actionBusy;
  const submitLabel = actionBusy ? 'Sending...' : 'Lock Clue & Card';

  return (
    <>
      <div className="space-y-6">
      {canSubmitClue ? (
        <ParchmentSheet ornate className="p-5 sm:p-6">
          <div className="flex flex-wrap items-center gap-2">
            <WaxSealBadge tone="gold">
              <Sparkles className="h-3.5 w-3.5" />
              You Are the Storyteller!
            </WaxSealBadge>
          </div>
          <h2 className="mt-2.5 font-fantasy text-2xl sm:text-3xl font-bold text-forest">
            Pick 1 card &amp; whisper a clue
          </h2>
          <p className="mt-1 font-display text-base text-ink-muted">
            Offer a word, phrase, poem, or memory — not too obvious, not too arcane.
          </p>

          <form onSubmit={onSubmitClue} className="mt-5 flex flex-col sm:flex-row gap-3">
            <label htmlFor="storyteller-clue-input" className="sr-only">
              Your clue
            </label>
            <Input
              id="storyteller-clue-input"
              type="text"
              maxLength={CLUE_MAX_LENGTH}
              value={clueInput}
              onChange={(e) => onClueChange(e.target.value)}
              placeholder="Type your clue (e.g. 'A forgotten childhood dream')..."
              className="flex-1 min-h-[48px] rounded-2xl font-medium"
            />
            <Button
              type="submit"
              variant="wax"
              size="lg"
              disabled={submitDisabled}
              className="hidden md:inline-flex min-h-[48px] shrink-0"
            >
              {submitLabel}
              <ArrowRight className="h-4 w-4 text-gold-bright" />
            </Button>
          </form>
        </ParchmentSheet>
      ) : (
        <MidnightPanel ornate className="p-6 text-center">
          <div className="flex justify-center mb-3">
            {storyteller && (
              <AvatarBadge
                avatarId={storyteller.avatar}
                isPremium={storyteller.isPremium}
                name={storyteller.name}
                size="lg"
                isStoryteller
              />
            )}
          </div>
          <span className="inline-flex flex-wrap items-center justify-center gap-1.5 font-fantasy text-xs font-bold uppercase tracking-[0.2em] text-gold-bright">
            Storyteller&apos;s Turn
            {storyteller?.isBot && <BotPill tone="dark" />}
            {isBotThinking(storyteller, gameState.phase, gameState.storytellerId) && (
              <BotThinkingBadge tone="dark" className="normal-case tracking-normal" />
            )}
          </span>
          <h2 className="mt-1.5 font-display text-2xl font-bold text-cream">
            {storyteller?.name ?? 'The Storyteller'} is choosing a secret illustration...
          </h2>
          <p className="mt-1.5 font-display text-base text-moonlight">
            {playerSeated
              ? 'Admire your private hand below and prepare a clever illusion.'
              : isWatcher(myPlayer)
                ? 'Watching the table — waiting for the storyteller\u2019s clue.'
                : 'You will join the table at the start of the next game.'}
          </p>
        </MidnightPanel>
      )}

      {playerSeated && (
        <div>
          <div className="flex items-center justify-between mb-3">
            <h3 className="font-fantasy text-base sm:text-lg font-bold text-cream text-shadow-realm">
              Your Hand ({gameState.myHand.length})
            </h3>
            {canSubmitClue && (
              <span className="rounded-full border border-gold-light/55 bg-midnight-deep/85 backdrop-blur-xs px-3 py-1 text-xs font-bold text-gold-bright">
                {selectedCardIds.length === 1 ? '1 card selected' : 'Select 1 card for your clue'}
              </span>
            )}
          </div>
          <div className={handGridClass}>
            {gameState.myHand.map((cardId, idx) => (
              <CardTile
                key={cardId}
                cardId={cardId}
                cardLabel={`Card ${idx + 1} of ${gameState.myHand.length}`}
                selected={selectedCardIds.includes(cardId)}
                selectionColor="gold"
                interactive={canSubmitClue}
                onSelect={canSubmitClue ? () => onToggleCard(cardId) : undefined}
              />
            ))}
          </div>
        </div>
      )}
      </div>

      {canSubmitClue && (
        <MobileActionBar
          title={clueInput.trim() ? `“${clueInput.trim()}”` : 'Enter your clue above'}
          subtitle={`${selectedCardIds.length} / 1 card selected`}
          action={
            <Button
              variant="wax"
              disabled={submitDisabled}
              onClick={() => onSubmitClue()}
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
