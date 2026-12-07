'use client';

import React from 'react';
import { MAX_PLAYERS, MIN_PLAYERS } from '@trickit/shared';
import { CARD_COUNT } from '@/lib/deck';
import { X, Sparkles, Layers, Vote, Trophy, Users } from 'lucide-react';
import { ChapterDivider, ParchmentSheet } from './StorybookOrnaments';
import { Button, Modal } from './ui';

interface HowToPlayModalProps {
  open: boolean;
  onClose: () => void;
}

export function HowToPlayModal({ open, onClose }: HowToPlayModalProps) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      ariaLabelledBy="how-to-play-title"
      backdropClassName="bg-night-scrim/85 backdrop-blur-sm"
      panelClassName="w-full max-w-2xl max-h-[88vh] overflow-y-auto rounded-2xl shadow-[0_28px_70px_rgba(0,0,0,0.85)]"
    >
      <ParchmentSheet ornate className="overflow-hidden">
        <div className="relative h-36 sm:h-40 overflow-hidden border-b border-gold/65">
          <img
            src="/assets/environments/env-ancient-library.webp"
            alt=""
            aria-hidden="true"
            className="h-full w-full object-cover object-center"
            draggable={false}
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-t from-midnight-deep/92 via-midnight-deep/55 to-midnight-deep/35"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close How to Play"
            className="absolute top-3.5 right-3.5 z-20 flex h-11 w-11 sm:h-9 sm:w-9 items-center justify-center rounded-full border border-gold-light/60 bg-midnight-deep/85 text-parchment-light hover:border-gold-bright hover:bg-midnight-blue transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold-bright"
          >
            <X className="h-4 w-4" />
          </button>

          <div className="absolute inset-x-5 bottom-4 z-10 flex items-end justify-between gap-4">
            <div>
              <span className="font-fantasy text-[11px] font-semibold uppercase tracking-[0.22em] text-gold-bright">
                The Storybook Codex
              </span>
              <h2
                id="how-to-play-title"
                className="mt-1 font-fantasy text-2xl sm:text-3xl font-bold text-parchment-light text-shadow-realm"
              >
                How to Play Trick It
              </h2>
            </div>
            <img
              src="/assets/characters/vesper-thinking.webp"
              alt="Vesper the Lantern-Keeper"
              className="hidden sm:block h-28 w-auto -mb-2 drop-shadow-[0_10px_18px_rgba(0,0,0,0.75)] select-none"
              draggable={false}
            />
          </div>
        </div>

        <div className="p-6 sm:p-7">
          <p className="font-display text-base sm:text-lg text-ink-muted leading-relaxed">
            An enchanted storytelling party game for{' '}
            <strong className="text-ink">
              {MIN_PLAYERS}–{MAX_PLAYERS} players
            </strong>{' '}
            across <strong className="text-ink">{CARD_COUNT} hand-painted cards</strong>. Give clues
            clever enough for some friends to find your card — yet subtle enough that not everyone
            does.
          </p>

          <ChapterDivider label="Four Chapters of a Round" tone="light" className="my-5" />

          <div className="grid gap-3.5">
            <div className="flex gap-4 rounded-xl border border-aged-paper bg-parchment-light/88 p-4">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-gold/55 bg-forest text-gold-bright">
                <Sparkles className="h-5 w-5" />
              </div>
              <div>
                <h3 className="font-fantasy font-bold text-forest text-sm sm:text-base">
                  I. The Storyteller Gives a Clue
                </h3>
                <p className="mt-1 text-sm text-ink-muted leading-relaxed">
                  Each round, one player is the Storyteller. They secretly pick 1 illustrated card
                  from their hand of 6 and share a word, phrase, sound, or mood inspired by it.
                </p>
              </div>
            </div>

            <div className="flex gap-4 rounded-xl border border-aged-paper bg-parchment-light/88 p-4">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-gold/55 bg-midnight-blue text-gold-bright">
                <Layers className="h-5 w-5" />
              </div>
              <div>
                <h3 className="font-fantasy font-bold text-forest text-sm sm:text-base">
                  II. Everyone Submits a Decoy Card
                </h3>
                <p className="mt-1 text-sm text-ink-muted leading-relaxed">
                  Other players pick 1 card from their own hand that best matches the clue to fool
                  the table. All submitted cards are shuffled face-up anonymously.
                </p>
              </div>
            </div>

            <div className="flex gap-4 rounded-xl border border-aged-paper bg-parchment-light/88 p-4">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-gold/55 bg-burgundy text-parchment-light">
                <Vote className="h-5 w-5" />
              </div>
              <div>
                <h3 className="font-fantasy font-bold text-forest text-sm sm:text-base">
                  III. Guess the Storyteller&apos;s Card
                </h3>
                <p className="mt-1 text-sm text-ink-muted leading-relaxed">
                  Everyone except the Storyteller secretly votes for the card they think belongs to
                  the Storyteller. You cannot vote for your own card.
                </p>
              </div>
            </div>

            <div className="flex gap-4 rounded-xl border border-aged-paper bg-parchment-light/88 p-4">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-gold/55 bg-gold/25 text-ink">
                <Trophy className="h-5 w-5 text-burgundy" />
              </div>
              <div>
                <h3 className="font-fantasy font-bold text-forest text-sm sm:text-base">
                  IV. Scoring the Chapter
                </h3>
                <ul className="mt-1.5 space-y-1.5 text-sm text-ink-muted">
                  <li>
                    <strong className="text-ink">Sweet Spot (Some guessed right):</strong>{' '}
                    Storyteller gets <strong className="text-forest">+3</strong>, every correct
                    guesser gets <strong className="text-forest">+3</strong>.
                  </li>
                  <li>
                    <strong className="text-ink">
                      Too Obvious or Too Obscure (All or Nobody):
                    </strong>{' '}
                    Storyteller gets <strong className="text-burgundy">0</strong>, and every other
                    player gets <strong className="text-forest">+2</strong>.
                  </li>
                  <li>
                    <strong className="text-ink">Decoy Bonus:</strong> Non-storytellers earn{' '}
                    <strong className="text-forest">+1</strong> for each vote their decoy card
                    receives!
                  </li>
                </ul>
              </div>
            </div>

            <div className="flex gap-4 rounded-xl border border-gold/60 bg-gold/15 p-4">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gold text-forest">
                <Users className="h-5 w-5" />
              </div>
              <div>
                <h3 className="font-fantasy font-bold text-forest text-sm sm:text-base">
                  3-Player Special Rules
                </h3>
                <p className="mt-1 text-sm text-ink/85 leading-relaxed">
                  In a 3-player game, each player holds <strong>7 cards</strong>, and the two
                  non-storytellers submit <strong>2 decoy cards</strong> each so there are always 5
                  cards on the table to vote on!
                </p>
              </div>
            </div>
          </div>

          <div className="mt-6 flex justify-end">
            <Button
              variant="wax"
              onClick={onClose}
              className="focus-visible:outline-midnight-blue"
            >
              Got it, let&apos;s play!
            </Button>
          </div>
        </div>
      </ParchmentSheet>
    </Modal>
  );
}
