'use client';

import React from 'react';
import { useReducedMotion } from '@/lib/app-providers';
import { TEST_IDS } from '@/lib/test-ids';

export interface BotThinkingBadgeProps {
  tone?: 'light' | 'dark';
  variant?: 'pill' | 'dots';
  className?: string;
}

export function BotThinkingBadge({
  tone = 'light',
  variant = 'pill',
  className = '',
}: BotThinkingBadgeProps) {
  const reducedMotion = useReducedMotion();

  const isLight = tone === 'light';
  const containerClass = isLight
    ? 'border-gold/70 bg-midnight-blue/10 text-burgundy-deep'
    : 'border-gold-bright/55 bg-midnight-blue/90 text-parchment-light';
  const dotClass = isLight ? 'bg-burgundy' : 'bg-gold-bright';

  return (
    <span
      role="status"
      aria-label="thinking…"
      title="Thinking…"
      data-testid={TEST_IDS.botThinkingBadge}
      className={`inline-flex shrink-0 items-center gap-1 rounded-full border ${
        variant === 'dots' ? 'px-1.5 py-0.5' : 'px-1.5 py-[1px]'
      } text-[9px] font-semibold tracking-wide leading-tight ${containerClass} ${className}`}
    >
      {variant === 'pill' && <span className="font-display">thinking</span>}
      <span aria-hidden="true" className="inline-flex items-center gap-[2px]">
        {[0, 1, 2].map((idx) => (
          <span
            key={idx}
            className={`inline-block h-1 w-1 rounded-full ${dotClass} ${
              reducedMotion ? 'opacity-85' : 'animate-bot-thinking-dot'
            }`}
            style={reducedMotion ? undefined : { animationDelay: `${idx * 180}ms` }}
          />
        ))}
      </span>
    </span>
  );
}
