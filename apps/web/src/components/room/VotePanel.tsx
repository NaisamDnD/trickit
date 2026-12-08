'use client';

import React from 'react';
import { Check, Vote } from 'lucide-react';
import { isSeated, type PlayerPublicState, type SanitizedGameState } from '@trickit/shared';
import { isBotThinking } from '@/lib/bot-thinking';
import { CardTile } from '@/components/CardTile';
import { ParchmentSheet } from '@/components/StorybookOrnaments';
import { Button, PlayerChip } from '@/components/ui';
import { MobileActionBar } from './MobileActionBar';

export interface VotePanelProps {
  gameState: SanitizedGameState;
  storyteller: PlayerPublicState | null;
  myPlayer: PlayerPublicState | null;
  nonStorytellers: PlayerPublicState[];
  selectedVoteId: string | null;
  revealFlipped: boolean;
  onSelectVote: (submissionId: string) => void;
  onConfirmVote: () => void;
  actionBusy: boolean;
}

export function VotePanel({
  gameState,
  storyteller,
  myPlayer,
  nonStorytellers,
  selectedVoteId,
  revealFlipped,
  onSelectVote,
  onConfirmVote,
  actionBusy,
}: VotePanelProps) {
  const phase = gameState.phase;
  const playerSeated = isSeated(myPlayer);
  const votedCount = nonStorytellers.filter((p) => p.hasVoted).length;
  const canAct = playerSeated && phase === 'VOTING' && !gameState.isStoryteller && !myPlayer?.hasVoted;
  const voteDisabled = !selectedVoteId || actionBusy;
  const voteLabel = actionBusy ? 'Voting...' : 'Confirm Vote';

  return (
    <>
      <div className="space-y-6">
      <ParchmentSheet ornate className="p-5 sm:p-6 text-center">
        <span className="font-fantasy text-xs font-bold uppercase tracking-[0.2em] text-burgundy">
          {phase === 'CARD_REVEAL' ? 'Shuffling & Revealing' : 'Time to Vote'}
        </span>
        <blockquote className="mt-1.5 font-display italic text-3xl sm:text-4xl font-semibold text-forest">
          &ldquo;{gameState.clue}&rdquo;
        </blockquote>
        <div className="mt-3 flex flex-wrap items-center justify-center gap-3 text-xs font-bold text-ink-muted">
          <span>
            Storyteller: <strong className="text-forest">{storyteller?.name}</strong>
          </span>
          <span className="text-gold">✦</span>
          <span className="font-code text-forest">
            {votedCount} / {nonStorytellers.length} voted
          </span>
        </div>

        {canAct && (
          <div className="mt-4 hidden md:flex flex-wrap items-center justify-center gap-3">
            <Button variant="wax" disabled={voteDisabled} onClick={onConfirmVote}>
              <Vote className="h-4 w-4 text-gold-bright" />
              {voteLabel}
            </Button>
          </div>
        )}

        {phase === 'VOTING' && myPlayer?.hasVoted && (
          <p className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-midnight-blue border border-gold-light/60 px-4 py-1.5 text-xs font-bold text-gold-bright">
            <Check className="h-3.5 w-3.5 text-[#6CC9A3]" /> Your vote is sealed! Waiting for
            others...
          </p>
        )}

        {phase === 'VOTING' && gameState.isStoryteller && (
          <p className="mt-3 font-display text-sm text-ink-muted">
            As Storyteller, you watch in silence — see who recognizes your card.
          </p>
        )}

        {phase === 'VOTING' && !playerSeated && (
          <p className="mt-3 font-display text-sm text-ink-muted">
            Watching — waiting for players to cast their votes...
          </p>
        )}

        {phase === 'VOTING' &&
          (!playerSeated || myPlayer?.hasVoted || gameState.isStoryteller) &&
          (!playerSeated ||
            nonStorytellers.some((p) => isBotThinking(p, phase, gameState.storytellerId))) && (
            <div className="mt-3 flex flex-wrap items-center justify-center gap-1.5">
              {nonStorytellers.map((p) => (
                <PlayerChip
                  key={p.id}
                  player={p}
                  variant="vote"
                  done={p.hasVoted}
                  thinking={isBotThinking(p, phase, gameState.storytellerId)}
                />
              ))}
            </div>
          )}
      </ParchmentSheet>

      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 gap-4 sm:gap-5">
        {gameState.revealedSubmissions.map((sub, idx) => {
          const isOwn = gameState.mySubmittedCardIds.includes(sub.cardId);
          const canVoteCard = canAct && !isOwn;
          const isSelected =
            selectedVoteId === sub.submissionId ||
            gameState.myVotedSubmissionId === sub.submissionId;

          return (
            <CardTile
              key={sub.submissionId}
              cardId={sub.cardId}
              cardLabel={`Revealed card ${idx + 1} of ${gameState.revealedSubmissions.length}`}
              faceDown={phase === 'CARD_REVEAL' && !revealFlipped}
              isOwnCard={isOwn}
              selected={isSelected}
              selectionColor={myPlayer?.hasVoted ? 'teal' : 'coral'}
              disabled={
                playerSeated &&
                phase === 'VOTING' &&
                (isOwn || gameState.isStoryteller || Boolean(myPlayer?.hasVoted))
              }
              interactive={canVoteCard}
              onSelect={canVoteCard ? () => onSelectVote(sub.submissionId) : undefined}
            />
          );
        })}
      </div>
      </div>

      {canAct && (
        <MobileActionBar
          title={<>&ldquo;{gameState.clue}&rdquo;</>}
          subtitle={selectedVoteId ? '1 / 1 card chosen' : 'Select a card to vote'}
          action={
            <Button
              variant="wax"
              disabled={voteDisabled}
              onClick={onConfirmVote}
              className="shrink-0 gap-1.5 px-4"
            >
              <Vote className="h-4 w-4 text-gold-bright" />
              {voteLabel}
            </Button>
          }
        />
      )}
    </>
  );
}
