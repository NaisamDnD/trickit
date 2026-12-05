'use client';

import React, { useRef } from 'react';
import { MAX_PLAYERS, MIN_PLAYERS } from '@lick-it/shared';
import { CARD_COUNT } from '@/lib/deck';
import { createPortal } from 'react-dom';
import { X, Sparkles, Layers, Vote, Trophy, Users } from 'lucide-react';
import { useDialogFocus } from '@/lib/use-dialog-focus';
import { ChapterDivider, ParchmentSheet } from './StorybookOrnaments';

interface HowToPlayModalProps {
  open: boolean;
  onClose: () => void;
}

export function HowToPlayModal({ open, onClose }: HowToPlayModalProps) {
  const dialogRef = useRef<HTMLDivElement | null>(null);

  useDialogFocus({
    open,
    onClose,
    containerRef: dialogRef,
  });

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-[#080F18]/85 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="how-to-play-title"
        tabIndex={-1}
        className="w-full max-w-2xl max-h-[88vh] overflow-y-auto rounded-2xl shadow-[0_28px_70px_rgba(0,0,0,0.85)] focus:outline-none"
        onClick={(e) => e.stopPropagation()}
      >
        <ParchmentSheet ornate className="overflow-hidden">
          {/* Illustrated Ancient Library Banner inside Codex Modal */}
          <div className="relative h-36 sm:h-40 overflow-hidden border-b border-[#B69A62]/65">
            <img
              src="/assets/environments/env-ancient-library.webp"
              alt=""
              aria-hidden="true"
              className="h-full w-full object-cover object-center"
              draggable={false}
            />
            <div
              aria-hidden="true"
              className="absolute inset-0 bg-gradient-to-t from-[#131A2F]/92 via-[#131A2F]/55 to-[#131A2F]/35"
            />
            <button
              type="button"
              onClick={onClose}
              aria-label="Close How to Play"
              className="absolute top-3.5 right-3.5 z-20 flex h-11 w-11 sm:h-9 sm:w-9 items-center justify-center rounded-full border border-[#D4BA82]/60 bg-[#131A2F]/85 text-[#F8F0DF] hover:border-[#EBD191] hover:bg-[#202A46] transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#EBD191]"
            >
              <X className="h-4 w-4" />
            </button>

            <div className="absolute inset-x-5 bottom-4 z-10 flex items-end justify-between gap-4">
              <div>
                <span className="font-fantasy text-[11px] font-semibold uppercase tracking-[0.22em] text-[#EBD191]">
                  The Storybook Codex
                </span>
                <h2
                  id="how-to-play-title"
                  className="mt-1 font-fantasy text-2xl sm:text-3xl font-bold text-[#F8F0DF] text-shadow-realm"
                >
                  How to Play LICK IT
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
            <p className="font-display text-base sm:text-lg text-[#5F4D3E] leading-relaxed">
              An enchanted storytelling party game for{' '}
              <strong className="text-[#2E221A]">
                {MIN_PLAYERS}–{MAX_PLAYERS} players
              </strong> across{' '}
              <strong className="text-[#2E221A]">{CARD_COUNT} hand-painted cards</strong>. Give
              clues clever enough for some friends to find your card — yet subtle enough that not
              everyone does.
            </p>

            <ChapterDivider label="Four Chapters of a Round" tone="light" className="my-5" />

            <div className="grid gap-3.5">
              <div className="flex gap-4 rounded-xl border border-[#D8C5A5] bg-[#F8F0DF]/88 p-4">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#B69A62]/55 bg-[#172B27] text-[#EBD191]">
                  <Sparkles className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="font-fantasy font-bold text-[#172B27] text-sm sm:text-base">
                    I. The Storyteller Gives a Clue
                  </h3>
                  <p className="mt-1 text-sm text-[#5F4D3E] leading-relaxed">
                    Each round, one player is the Storyteller. They secretly pick 1 illustrated card
                    from their hand of 6 and share a word, phrase, sound, or mood inspired by it.
                  </p>
                </div>
              </div>

              <div className="flex gap-4 rounded-xl border border-[#D8C5A5] bg-[#F8F0DF]/88 p-4">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#B69A62]/55 bg-[#202A46] text-[#EBD191]">
                  <Layers className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="font-fantasy font-bold text-[#172B27] text-sm sm:text-base">
                    II. Everyone Submits a Decoy Card
                  </h3>
                  <p className="mt-1 text-sm text-[#5F4D3E] leading-relaxed">
                    Other players pick 1 card from their own hand that best matches the clue to fool
                    the table. All submitted cards are shuffled face-up anonymously.
                  </p>
                </div>
              </div>

              <div className="flex gap-4 rounded-xl border border-[#D8C5A5] bg-[#F8F0DF]/88 p-4">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#B69A62]/55 bg-[#713D46] text-[#F8F0DF]">
                  <Vote className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="font-fantasy font-bold text-[#172B27] text-sm sm:text-base">
                    III. Guess the Storyteller&apos;s Card
                  </h3>
                  <p className="mt-1 text-sm text-[#5F4D3E] leading-relaxed">
                    Everyone except the Storyteller secretly votes for the card they think belongs to
                    the Storyteller. You cannot vote for your own card.
                  </p>
                </div>
              </div>

              <div className="flex gap-4 rounded-xl border border-[#D8C5A5] bg-[#F8F0DF]/88 p-4">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#B69A62]/55 bg-[#B69A62]/25 text-[#2E221A]">
                  <Trophy className="h-5 w-5 text-[#713D46]" />
                </div>
                <div>
                  <h3 className="font-fantasy font-bold text-[#172B27] text-sm sm:text-base">
                    IV. Scoring the Chapter
                  </h3>
                  <ul className="mt-1.5 space-y-1.5 text-sm text-[#5F4D3E]">
                    <li>
                      <strong className="text-[#2E221A]">Sweet Spot (Some guessed right):</strong>{' '}
                      Storyteller gets <strong className="text-[#172B27]">+3</strong>, every correct
                      guesser gets <strong className="text-[#172B27]">+3</strong>.
                    </li>
                    <li>
                      <strong className="text-[#2E221A]">
                        Too Obvious or Too Obscure (All or Nobody):
                      </strong>{' '}
                      Storyteller gets <strong className="text-[#713D46]">0</strong>, and every other
                      player gets <strong className="text-[#172B27]">+2</strong>.
                    </li>
                    <li>
                      <strong className="text-[#2E221A]">Decoy Bonus:</strong> Non-storytellers earn{' '}
                      <strong className="text-[#172B27]">+1</strong> for each vote their decoy card
                      receives!
                    </li>
                  </ul>
                </div>
              </div>

              <div className="flex gap-4 rounded-xl border border-[#B69A62]/60 bg-[#B69A62]/15 p-4">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#B69A62] text-[#172B27]">
                  <Users className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="font-fantasy font-bold text-[#172B27] text-sm sm:text-base">
                    3-Player Special Rules
                  </h3>
                  <p className="mt-1 text-sm text-[#2E221A]/85 leading-relaxed">
                    In a 3-player game, each player holds <strong>7 cards</strong>, and the two
                    non-storytellers submit <strong>2 decoy cards</strong> each so there are always 5
                    cards on the table to vote on!
                  </p>
                </div>
              </div>
            </div>

            <div className="mt-6 flex justify-end">
              <button
                type="button"
                onClick={onClose}
                className="wax-seal-btn min-h-[44px] rounded-full px-6 py-2.5 text-sm font-bold cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#202A46]"
              >
                Got it, let&apos;s play!
              </button>
            </div>
          </div>
        </ParchmentSheet>
      </div>
    </div>,
    document.body,
  );
}
