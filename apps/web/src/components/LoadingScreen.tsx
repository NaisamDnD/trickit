'use client';

import React from 'react';
import { LazyMotion, domAnimation, m } from 'framer-motion';
import { AmbientFireflies, RealmBackdrop, useAppReducedMotion } from './FantasyAtmosphere';
import { ChapterDivider } from './StorybookOrnaments';

interface LoadingScreenProps {
  title?: string;
  subtitle?: string;
  compact?: boolean;
}

export function LoadingScreen({
  title = 'Shuffling the storybook deck...',
  subtitle = 'Vesper is lighting the lanterns around your table',
  compact = false,
}: LoadingScreenProps) {
  const prefersReducedMotion = useAppReducedMotion();

  return (
    <LazyMotion features={domAnimation}>
      <div
        className={`relative overflow-hidden flex flex-col items-center justify-center text-center px-6 ${
          compact ? 'py-12 rounded-2xl' : 'min-h-[72vh] flex-1 py-20'
        }`}
      >
        {!compact && <RealmBackdrop environment="clearing" />}
        <AmbientFireflies count={6} />

        <div className="relative z-10 flex flex-col items-center">
          {/* Vesper + Fanned Painted Card Backs */}
          <div className="relative mb-6 flex items-end justify-center gap-4">
            <m.img
              src="/assets/characters/vesper-thinking.webp"
              alt="Vesper preparing your tale"
              width={687}
              height={720}
              decoding="async"
              className="w-28 sm:w-36 h-auto drop-shadow-[0_14px_26px_rgba(4,10,16,0.75)] select-none"
              animate={prefersReducedMotion ? undefined : { y: [0, -6, 0] }}
              transition={{ duration: 3.4, repeat: Infinity, ease: 'easeInOut' }}
              draggable={false}
            />

            <div className="relative h-32 w-24 mb-2">
              <div
                aria-hidden="true"
                className={`${
                  prefersReducedMotion ? 'opacity-70' : 'animate-lantern-glow'
                } absolute inset-0 rounded-full bg-[#EBD191]/25 blur-2xl`}
              />
              {[-14, 0, 14].map((deg, idx) => (
                <m.img
                  key={deg}
                  src="/assets/card-backs/card-back-painted.webp"
                  alt=""
                  width={800}
                  height={1200}
                  decoding="async"
                  className="absolute inset-0 h-30 w-20 mx-auto rounded-xl border border-[#D4BA82]/60 shadow-card object-cover"
                  initial={{ rotate: deg, y: 0 }}
                  animate={
                    prefersReducedMotion
                      ? undefined
                      : {
                          y: [0, -8, 0],
                          rotate: [deg, deg + (idx === 1 ? 0 : idx === 0 ? -4 : 4), deg],
                        }
                  }
                  transition={{
                    duration: 2.1,
                    repeat: Infinity,
                    delay: idx * 0.22,
                    ease: 'easeInOut',
                  }}
                  draggable={false}
                />
              ))}
            </div>
          </div>

          <ChapterDivider tone="dark" className="w-56 mb-3" />

          <h2 className="font-fantasy text-xl sm:text-2xl font-semibold tracking-wide text-[#F8F0DF] text-shadow-realm">
            {title}
          </h2>
          {subtitle && (
            <p className="mt-2 font-display text-base sm:text-lg text-[#D8C5A5] max-w-md text-shadow-realm">
              {subtitle}
            </p>
          )}
        </div>
      </div>
    </LazyMotion>
  );
}
