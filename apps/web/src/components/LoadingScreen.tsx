'use client';

import React from 'react';
import { motion } from 'framer-motion';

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
  return (
    <div
      className={`flex flex-col items-center justify-center text-center px-6 ${
        compact ? 'py-12' : 'min-h-[60vh] py-20'
      }`}
    >
      <div className="relative h-28 w-24 mb-6">
        {[-12, 0, 12].map((deg, idx) => (
          <motion.img
            key={deg}
            src="/brand/card-back.svg"
            alt=""
            className="absolute inset-0 h-28 w-20 mx-auto rounded-xl shadow-card object-cover"
            initial={{ rotate: deg, y: 0 }}
            animate={{
              y: [0, -8, 0],
              rotate: [deg, deg + (idx === 1 ? 0 : idx === 0 ? -4 : 4), deg],
            }}
            transition={{
              duration: 1.8,
              repeat: Infinity,
              delay: idx * 0.18,
              ease: 'easeInOut',
            }}
          />
        ))}
      </div>
      <h2 className="font-display text-xl sm:text-2xl font-bold text-ink">{title}</h2>
      {subtitle && <p className="mt-1.5 text-sm text-plum/80 max-w-sm">{subtitle}</p>}
    </div>
  );
}
