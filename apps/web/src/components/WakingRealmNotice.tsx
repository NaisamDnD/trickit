'use client';

import React from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { Flame } from 'lucide-react';
import { useGame } from '@/lib/game-store';
import { AmbientFireflies, RealmBackdrop } from './FantasyAtmosphere';
import { ChapterDivider, MidnightPanel } from './StorybookOrnaments';

export interface WakingRealmNoticeProps {
  variant?: 'fullscreen' | 'panel';
  compact?: boolean;
  actionLabel?: string;
  onCancel?: () => void;
  className?: string;
}

export function WakingRealmNotice({
  variant = 'panel',
  compact = false,
  actionLabel,
  onCancel,
  className = '',
}: WakingRealmNoticeProps) {
  const osReducedMotion = useReducedMotion();
  const { preferences } = useGame();
  const reducedMotion = Boolean(osReducedMotion) || preferences.reducedMotion;

  const dots = (
    <span aria-hidden="true" className="inline-flex items-center gap-1 ml-1 align-middle">
      {[0, 1, 2].map((idx) => (
        <span
          key={idx}
          className={`inline-block h-1.5 w-1.5 rounded-full bg-[#EBD191] ${
            reducedMotion ? 'opacity-85' : 'animate-bot-thinking-dot'
          }`}
          style={reducedMotion ? undefined : { animationDelay: `${idx * 180}ms` }}
        />
      ))}
    </span>
  );

  if (variant === 'fullscreen') {
    return (
      <div
        role="status"
        aria-live="polite"
        data-testid="waking-realm"
        className={`relative overflow-hidden flex flex-col items-center justify-center text-center px-4 sm:px-6 min-h-[72vh] flex-1 py-16 sm:py-20 ${className}`}
      >
        <RealmBackdrop environment="clearing" />
        {!reducedMotion && <AmbientFireflies count={8} />}

        <div className="relative z-10 flex flex-col items-center max-w-md w-full">
          {/* Vesper + Warm Lantern Glow */}
          <div className="relative mb-6 flex items-center justify-center">
            <div
              aria-hidden="true"
              className={`absolute h-36 w-36 rounded-full bg-[#F5CE78]/25 blur-2xl ${
                reducedMotion ? 'opacity-70' : 'animate-lantern-glow'
              }`}
            />
            <motion.img
              src="/assets/characters/vesper-thinking.webp"
              alt="Vesper lighting the realm lanterns"
              className="relative z-10 w-28 sm:w-36 h-auto drop-shadow-[0_14px_26px_rgba(4,10,16,0.75)] select-none"
              animate={reducedMotion ? undefined : { y: [0, -6, 0] }}
              transition={
                reducedMotion
                  ? undefined
                  : { duration: 3.4, repeat: Infinity, ease: 'easeInOut' }
              }
              draggable={false}
            />
          </div>

          <ChapterDivider tone="dark" className="w-56 mb-3" />

          <h2 className="font-fantasy text-xl sm:text-2xl font-semibold tracking-wide text-[#F8F0DF] text-shadow-realm">
            Waking up the realm…
          </h2>

          <p className="mt-2.5 font-display italic text-base sm:text-lg text-[#E6D6BC] leading-relaxed text-shadow-realm">
            Our server naps when nobody&apos;s playing — this takes up to a minute
          </p>

          <div className="mt-5 inline-flex items-center gap-2 rounded-full border border-[#D4BA82]/55 bg-[#131A2F]/85 backdrop-blur-sm px-4 py-1.5 text-xs font-medium text-[#EBD191] shadow-md">
            <Flame
              className={`h-3.5 w-3.5 text-[#F5CE78] ${reducedMotion ? '' : 'animate-pulse'}`}
            />
            <span>{actionLabel ?? 'Lighting the lanterns'}</span>
            {dots}
          </div>

          {onCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="mt-5 inline-flex min-h-[40px] items-center justify-center rounded-full border border-[#D4BA82]/45 bg-[#0E1824]/80 px-5 py-2 text-xs font-semibold text-[#D8C5A5] hover:border-[#EBD191] hover:text-[#FFF8E8] transition cursor-pointer"
            >
              Cancel
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <MidnightPanel
      ornate={!compact}
      className={`${compact ? 'px-4 py-3' : 'p-4 sm:p-5'} text-left ${className}`}
    >
      <div
        role="status"
        aria-live="polite"
        data-testid="waking-realm"
        className="flex items-center gap-3.5"
      >
        <div className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-[#EBD191]/60 bg-[#202A46]/90 shadow-[0_0_18px_rgba(245,206,120,0.22)]">
          <span
            aria-hidden="true"
            className={`absolute inset-0 rounded-full bg-[#F5CE78]/20 blur-md ${
              reducedMotion ? 'opacity-65' : 'animate-lantern-glow'
            }`}
          />
          <Flame className="relative z-10 h-5 w-5 text-[#F5CE78]" />
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1">
            <p className="font-fantasy text-sm sm:text-base font-bold tracking-wide text-[#FFF8E8]">
              Waking up the realm…
            </p>
            {dots}
          </div>
          <p className="mt-0.5 font-display italic text-xs sm:text-sm text-[#E6D6BC] leading-snug">
            Our server naps when nobody&apos;s playing — this takes up to a minute
          </p>
          {actionLabel && (
            <p className="mt-1 font-sans text-[11px] font-medium text-[#EBD191]/90">
              {actionLabel}
            </p>
          )}
        </div>
      </div>
    </MidnightPanel>
  );
}
