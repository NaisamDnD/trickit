'use client';

import React, { useEffect } from 'react';
import { X, Sparkles, Layers, Vote, Trophy, Users } from 'lucide-react';

interface HowToPlayModalProps {
  open: boolean;
  onClose: () => void;
}

export function HowToPlayModal({ open, onClose }: HowToPlayModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/60 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="how-to-play-title"
      onClick={onClose}
    >
      <div
        className="relative max-h-[88vh] w-full max-w-2xl overflow-y-auto rounded-3xl border border-sand bg-canvas p-6 sm:p-8 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close How to Play"
          className="absolute top-5 right-5 flex h-9 w-9 items-center justify-center rounded-full border border-sand bg-surface text-ink hover:bg-sand/50 transition-colors cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>

        <div className="flex items-center gap-3 mb-2">
          <img src="/brand/favicon.svg" alt="" className="h-8 w-8" />
          <span className="text-xs font-bold uppercase tracking-[0.14em] text-coral">
            Tabletop Rules
          </span>
        </div>
        <h2
          id="how-to-play-title"
          className="font-display text-2xl sm:text-3xl font-bold text-ink"
        >
          How to Play LICK IT
        </h2>
        <p className="mt-2 text-sm text-plum/85 leading-relaxed">
          A whimsical storytelling party game for <strong>3 to 12 players</strong>. Give clues that
          are clever enough for some friends to find your card — but subtle enough that not everyone
          does.
        </p>

        <div className="mt-6 grid gap-4">
          <div className="flex gap-4 rounded-2xl border border-sand bg-surface/70 p-4">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gold/20 text-ink">
              <Sparkles className="h-5 w-5 text-gold" />
            </div>
            <div>
              <h3 className="font-bold text-ink text-sm">1. The Storyteller Gives a Clue</h3>
              <p className="mt-1 text-sm text-plum/85 leading-relaxed">
                Each round, one player is the Storyteller. They secretly pick 1 illustrated card from
                their hand of 6 and share a word, phrase, sound, or mood inspired by it.
              </p>
            </div>
          </div>

          <div className="flex gap-4 rounded-2xl border border-sand bg-surface/70 p-4">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-lavender/20 text-lavender">
              <Layers className="h-5 w-5" />
            </div>
            <div>
              <h3 className="font-bold text-ink text-sm">2. Everyone Submits a Decoy Card</h3>
              <p className="mt-1 text-sm text-plum/85 leading-relaxed">
                Other players pick 1 card from their own hand that best matches the clue to fool the
                table. All submitted cards are shuffled face-up anonymously.
              </p>
            </div>
          </div>

          <div className="flex gap-4 rounded-2xl border border-sand bg-surface/70 p-4">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-teal/15 text-teal">
              <Vote className="h-5 w-5" />
            </div>
            <div>
              <h3 className="font-bold text-ink text-sm">3. Guess the Storyteller&apos;s Card</h3>
              <p className="mt-1 text-sm text-plum/85 leading-relaxed">
                Everyone except the Storyteller secretly votes for the card they think belongs to
                the Storyteller. You cannot vote for your own card.
              </p>
            </div>
          </div>

          <div className="flex gap-4 rounded-2xl border border-sand bg-surface/70 p-4">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-coral/15 text-coral">
              <Trophy className="h-5 w-5" />
            </div>
            <div>
              <h3 className="font-bold text-ink text-sm">4. Scoring</h3>
              <ul className="mt-1.5 space-y-1.5 text-sm text-plum/85">
                <li>
                  <strong className="text-ink">Sweet Spot (Some guessed right):</strong> Storyteller
                  gets <strong>+3</strong>, every correct guesser gets <strong>+3</strong>.
                </li>
                <li>
                  <strong className="text-ink">Too Obvious or Too Obscure (All or Nobody):</strong>{' '}
                  Storyteller gets <strong>0</strong>, and every other player gets{' '}
                  <strong>+2</strong>.
                </li>
                <li>
                  <strong className="text-ink">Decoy Bonus:</strong> Non-storytellers earn{' '}
                  <strong>+1</strong> for each vote their decoy card receives!
                </li>
              </ul>
            </div>
          </div>

          <div className="flex gap-4 rounded-2xl border border-gold/40 bg-gold/10 p-4">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gold text-ink">
              <Users className="h-5 w-5" />
            </div>
            <div>
              <h3 className="font-bold text-ink text-sm">3-Player Special Rules</h3>
              <p className="mt-1 text-sm text-plum/90 leading-relaxed">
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
            className="rounded-full bg-coral px-6 py-2.5 text-sm font-bold text-canvas shadow-sm hover:brightness-105 transition cursor-pointer"
          >
            Got it, let&apos;s play!
          </button>
        </div>
      </div>
    </div>
  );
}
