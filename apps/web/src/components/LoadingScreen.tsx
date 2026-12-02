'use client';

import React from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { ChapterDivider } from './StorybookOrnaments';

interface LoadingScreenProps {
  title?: string;
  subtitle?: string;
  compact?: boolean;
}

export function LoadingScreen({
  title = 'Shuffling the storybook deck...',
  subtitle = 'Setting the table for LICK IT',
  compact = false,
}: LoadingScreenProps) {
  const prefersReducedMotion = useReducedMotion();

  return (
    <div
      className={`flex flex-col items-center justify-center text-center px-6 ${
        compact ? 'py-12' : 'min-h-[60vh] py-20'
      }`}
    >
      <div className="relative h-32 w-28 mb-6">
        {/* Soft burnished gold candle glow behind fanned cards */}
        <div
          aria-hidden="true"
          className="absolute inset-0 rounded-full bg-[#B69A62]/20 blur-2xl"
        />
        {[-14, 0, 14].map((deg, idx) => (
          <motion.img
            key={deg}
            src="/brand/card-back.svg"
            alt=""
            className="absolute inset-0 h-30 w-20 mx-auto rounded-xl border border-[#B69A62]/50 shadow-card object-cover"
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
              duration: 2,
              repeat: Infinity,
              delay: idx * 0.2,
              ease: 'easeInOut',
            }}
          />
        ))}
      </div>

      <ChapterDivider tone="dark" className="w-40 mb-3" />

      <h2 className="font-display text-xl sm:text-2xl font-bold text-[#F0E5CF]">{title}</h2>
      {subtitle && (
        <p className="mt-1.5 font-literary text-base italic text-[#D8C5A5] max-w-sm">
          {subtitle}
        </p>
      )}
    </div>
  );
}
