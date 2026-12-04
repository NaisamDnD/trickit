'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { ArrowRight, Check, Layers, Sparkles, Vote, X } from 'lucide-react';
import type { GamePhase } from '@lick-it/shared';
import { ChapterDivider, ParchmentSheet, WaxSealBadge } from './StorybookOrnaments';

export const FIRST_GAME_GUIDE_STORAGE_KEY = 'lickit:guide:v1';

const GAMEPLAY_PHASES: ReadonlySet<GamePhase> = new Set<GamePhase>([
  'ROUND_START',
  'STORYTELLER_SELECTION',
  'CLUE_SUBMISSION',
  'CARD_SUBMISSION',
  'CARD_REVEAL',
  'VOTING',
  'SCORE_CALCULATION',
  'ROUND_RESULTS',
]);

// In-memory fallback so dismissing still sticks for the session even if localStorage throws.
let completedInMemory = false;

// Tiny pub/sub so any "?" button can call `openFirstGameGuide()` without extra state wiring.
const reopenListeners = new Set<() => void>();

export function hasCompletedFirstGameGuide(): boolean {
  if (completedInMemory) return true;
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(FIRST_GAME_GUIDE_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function markFirstGameGuideCompleted(): void {
  completedInMemory = true;
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(FIRST_GAME_GUIDE_STORAGE_KEY, '1');
  } catch {
    // Ignore storage unavailability (private mode, quota, disabled storage)
  }
}

export function resetFirstGameGuide(): void {
  completedInMemory = false;
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(FIRST_GAME_GUIDE_STORAGE_KEY);
  } catch {
    // Ignore storage unavailability
  }
}

/**
 * Imperatively reopen the mounted `FirstGameGuide` overlay (e.g., from a "?" help button).
 */
export function openFirstGameGuide(): void {
  for (const listener of reopenListeners) {
    listener();
  }
}

interface GuideStep {
  roman: string;
  eyebrow: string;
  title: string;
  body: React.ReactNode;
  callout?: React.ReactNode;
  icon: React.ComponentType<{ className?: string }>;
  iconBgClass: string;
}

const GUIDE_STEPS: readonly GuideStep[] = [
  {
    roman: 'I',
    eyebrow: 'Step 1 of 3',
    title: 'The Whisper',
    icon: Sparkles,
    iconBgClass: 'bg-[#202A46] text-[#EBD191] border-[#B69A62]/70',
    body: (
      <>
        Each round, the <strong className="font-semibold text-[#172B27]">Storyteller</strong>{' '}
        secretly picks 1 card from their hand and whispers a clue — a word, phrase, sound, or mood
        inspired by the artwork.
      </>
    ),
    callout: (
      <>
        Aim for the sweet spot: clear enough for <em>some</em> friends to guess, subtle enough that
        not everyone does.
      </>
    ),
  },
  {
    roman: 'II',
    eyebrow: 'Step 2 of 3',
    title: 'The Illusion',
    icon: Layers,
    iconBgClass: 'bg-[#172B27] text-[#EBD191] border-[#B69A62]/70',
    body: (
      <>
        Everyone else slips in <strong className="font-semibold text-[#172B27]">1 decoy card</strong>{' '}
        from their hand that fits the clue to fool the table. All cards are then shuffled face-up
        anonymously.
      </>
    ),
    callout: (
      <>
        <strong className="font-semibold text-[#EBD191]">3-player rule:</strong> Non-storytellers
        each hold 7 cards and slip in <strong className="font-semibold text-[#FFF8E8]">2 cards</strong>{' '}
        so 5 appear on the table.
      </>
    ),
  },
  {
    roman: 'III',
    eyebrow: 'Step 3 of 3',
    title: 'The Unmasking',
    icon: Vote,
    iconBgClass: 'bg-[#713D46] text-[#F8F0DF] border-[#D4BA82]/70',
    body: (
      <>
        Everyone except the Storyteller secretly votes for the card they believe is the
        Storyteller&apos;s — you can never vote for your own.
      </>
    ),
    callout: (
      <>
        <strong className="font-semibold text-[#EBD191]">Scoring:</strong> Storyteller (+3) &amp;
        right guessers (+3) score only if <em>some, not all</em> find it; if all or nobody does,
        everyone else gets +2 — plus +1 per vote your decoy fools.
      </>
    ),
  },
] as const;

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

export interface FirstGameGuideProps {
  /** Current room game phase; triggers automatically the first time gameplay begins. */
  phase: GamePhase | null | undefined;
  /** Optional controlled open state (e.g. wired to a "?" button). */
  open?: boolean;
  /** Optional callback when open state changes (for controlled usage). */
  onOpenChange?: (open: boolean) => void;
}

export function FirstGameGuide({ phase, open, onOpenChange }: FirstGameGuideProps) {
  const osReducedMotion = useReducedMotion();
  const [appReducedMotion, setAppReducedMotion] = useState(false);
  const [internalOpen, setInternalOpen] = useState(false);
  const [step, setStep] = useState(0);

  const hasAutoTriggeredRef = useRef(false);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  const isControlled = open !== undefined;
  const isOpen = isControlled ? open : internalOpen;
  const reducedMotion = Boolean(osReducedMotion) || appReducedMotion;

  const setOpenState = useCallback(
    (nextOpen: boolean) => {
      if (!isControlled) {
        setInternalOpen(nextOpen);
      }
      onOpenChange?.(nextOpen);
    },
    [isControlled, onOpenChange],
  );

  const handleDismiss = useCallback(() => {
    markFirstGameGuideCompleted();
    setOpenState(false);
  }, [setOpenState]);

  // Sync with the app's custom data-reduced-motion preference when opening.
  useEffect(() => {
    if (!isOpen || typeof document === 'undefined') return;
    setAppReducedMotion(document.documentElement.dataset.reducedMotion === 'true');
  }, [isOpen]);

  // Subscribe to imperative `openFirstGameGuide()` calls.
  useEffect(() => {
    const handleReopen = () => {
      setStep(0);
      setOpenState(true);
    };
    reopenListeners.add(handleReopen);
    return () => {
      reopenListeners.delete(handleReopen);
    };
  }, [setOpenState]);

  // Auto-open the first time phase leaves the lobby into active gameplay for this browser.
  useEffect(() => {
    if (!phase || !GAMEPLAY_PHASES.has(phase)) return;
    if (hasAutoTriggeredRef.current) return;
    if (hasCompletedFirstGameGuide()) {
      hasAutoTriggeredRef.current = true;
      return;
    }

    hasAutoTriggeredRef.current = true;
    setStep(0);
    setOpenState(true);
  }, [phase, setOpenState]);

  // Reset to step 1 whenever externally reopened via controlled `open` prop.
  useEffect(() => {
    if (open) {
      setStep(0);
    }
  }, [open]);

  // Move focus into dialog on open, trap Tab focus, handle Escape, and restore focus on close.
  useEffect(() => {
    if (!isOpen || typeof document === 'undefined') return;

    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const frameId = window.requestAnimationFrame(() => {
      dialogRef.current?.focus({ preventScroll: true });
    });

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        handleDismiss();
        return;
      }

      if (event.key === 'Tab' && dialogRef.current) {
        const focusable = Array.from(
          dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
        ).filter((el) => el.offsetParent !== null || el === document.activeElement);

        if (focusable.length === 0) {
          event.preventDefault();
          dialogRef.current.focus();
          return;
        }

        const first = focusable[0]!;
        const last = focusable[focusable.length - 1]!;

        if (event.shiftKey) {
          if (document.activeElement === first || document.activeElement === dialogRef.current) {
            event.preventDefault();
            last.focus();
          }
        } else if (document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.cancelAnimationFrame(frameId);
      window.removeEventListener('keydown', handleKeyDown);

      const prev = previousFocusRef.current;
      previousFocusRef.current = null;
      if (prev && prev.isConnected) {
        prev.focus({ preventScroll: true });
      }
    };
  }, [isOpen, handleDismiss]);

  const activeStep = GUIDE_STEPS[step] ?? GUIDE_STEPS[0]!;
  const StepIcon = activeStep.icon;
  const isLastStep = step === GUIDE_STEPS.length - 1;

  const handleNext = () => {
    if (isLastStep) {
      handleDismiss();
    } else {
      setStep((s) => Math.min(GUIDE_STEPS.length - 1, s + 1));
    }
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          key="first-game-guide-backdrop"
          initial={reducedMotion ? { opacity: 1 } : { opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={reducedMotion ? { opacity: 0 } : { opacity: 0 }}
          transition={{ duration: reducedMotion ? 0 : 0.2 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#080F18]/78 backdrop-blur-xs p-3 sm:p-4"
          onClick={handleDismiss}
        >
          <motion.div
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="first-game-guide-title"
            aria-describedby="first-game-guide-body"
            tabIndex={-1}
            initial={reducedMotion ? { opacity: 1 } : { opacity: 0, y: 14, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 8, scale: 0.98 }}
            transition={{ duration: reducedMotion ? 0 : 0.24, ease: [0.22, 1, 0.36, 1] }}
            className="w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-2xl focus:outline-none"
            onClick={(e) => e.stopPropagation()}
          >
            <ParchmentSheet ornate className="p-5 sm:p-6">
              {/* Top Bar: Badge + Dismiss */}
              <div className="flex items-center justify-between gap-2">
                <WaxSealBadge tone="midnight">
                  <Sparkles className="h-3 w-3 text-[#EBD191]" />
                  Quick Guide
                </WaxSealBadge>

                <button
                  type="button"
                  onClick={handleDismiss}
                  aria-label="Close guide"
                  className="flex h-9 w-9 items-center justify-center rounded-full border border-[#B69A62]/70 bg-[#FFFBF2] text-[#2E221A] hover:border-[#202A46] hover:bg-[#202A46] hover:text-[#EBD191] transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#202A46]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <ChapterDivider label={activeStep.eyebrow} tone="light" className="mt-4 mb-4" />

              {/* Step Content */}
              <div className="text-center">
                <div
                  className={`mx-auto mb-3.5 flex h-12 w-12 items-center justify-center rounded-2xl border shadow-sm ${activeStep.iconBgClass}`}
                >
                  <StepIcon className="h-6 w-6" />
                </div>

                <h2
                  id="first-game-guide-title"
                  className="font-fantasy text-xl sm:text-2xl font-bold text-[#172B27] tracking-wide"
                >
                  {activeStep.roman}. {activeStep.title}
                </h2>

                <p
                  id="first-game-guide-body"
                  className="mt-2.5 font-display text-[15px] sm:text-base leading-relaxed text-[#2E221A]"
                >
                  {activeStep.body}
                </p>

                {activeStep.callout && (
                  <div className="mt-4 rounded-xl border border-[#B69A62]/70 bg-[#202A46] px-4 py-3 text-left font-display text-xs sm:text-sm leading-relaxed text-[#F8F0DF] shadow-xs">
                    {activeStep.callout}
                  </div>
                )}
              </div>

              {/* Step Dots */}
              <nav
                className="mt-5 flex items-center justify-center gap-1"
                aria-label="Guide steps"
              >
                {GUIDE_STEPS.map((item, idx) => {
                  const isCurrent = idx === step;
                  return (
                    <button
                      key={item.title}
                      type="button"
                      aria-current={isCurrent ? 'step' : undefined}
                      aria-label={`Step ${idx + 1} of ${GUIDE_STEPS.length}: ${item.title}`}
                      onClick={() => setStep(idx)}
                      className="flex h-8 items-center justify-center px-1.5 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#202A46] rounded-full"
                    >
                      <span
                        aria-hidden="true"
                        className={`block h-2.5 rounded-full transition-all ${
                          isCurrent
                            ? 'w-7 bg-[#202A46] border border-[#B69A62]'
                            : 'w-2.5 bg-[#B69A62]/45 hover:bg-[#B69A62]/80'
                        }`}
                      />
                    </button>
                  );
                })}
              </nav>

              {/* Footer Actions */}
              <div className="mt-5 flex items-center justify-between gap-3 border-t border-[#B69A62]/40 pt-4">
                <button
                  type="button"
                  onClick={handleDismiss}
                  className="inline-flex min-h-[44px] items-center rounded-full px-4 py-2 text-sm font-semibold text-[#5F4D3E] hover:bg-[#D8C5A5]/45 hover:text-[#2E221A] transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#202A46]"
                >
                  Skip
                </button>

                <button
                  type="button"
                  onClick={handleNext}
                  className="wax-seal-btn inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full px-6 py-2.5 text-sm font-bold cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#202A46]"
                >
                  {isLastStep ? (
                    <>
                      Got it
                      <Check className="h-4 w-4 text-[#EBD191]" />
                    </>
                  ) : (
                    <>
                      Next
                      <ArrowRight className="h-4 w-4 text-[#EBD191]" />
                    </>
                  )}
                </button>
              </div>
            </ParchmentSheet>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
