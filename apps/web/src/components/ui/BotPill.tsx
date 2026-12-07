'use client';

import React from 'react';
import { cn } from './cn';

export interface BotPillProps {
  tone?: 'dark' | 'light';
  size?: 'xs' | 'sm';
  className?: string;
}

export function BotPill({ tone = 'light', size = 'sm', className }: BotPillProps) {
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center rounded-full border font-fantasy font-bold uppercase tracking-wider',
        size === 'xs' ? 'px-1.5 py-[0.5px] text-[8px]' : 'px-1.5 py-[1px] text-[9px]',
        tone === 'dark'
          ? 'border-gold-light/55 bg-midnight-blue/90 text-gold-bright'
          : 'border-gold/70 bg-parchment text-ink-muted',
        className,
      )}
    >
      Bot
    </span>
  );
}
