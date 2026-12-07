'use client';

import React from 'react';
import { cn } from './cn';

export interface RoomCodeBadgeProps {
  code: string;
  tone?: 'midnight' | 'forest' | 'parchment';
  className?: string;
}

const TONE_CLASSES: Record<NonNullable<RoomCodeBadgeProps['tone']>, string> = {
  midnight:
    'rounded-full bg-midnight-blue border border-gold-light/65 px-3.5 py-1 text-xs tracking-[0.2em] text-gold-bright',
  forest:
    'inline-flex items-center gap-1 rounded-full bg-forest/90 border border-gold-light/60 px-2.5 py-0.5 text-xs tracking-[0.18em] text-gold-bright',
  parchment:
    'rounded-lg border border-gold/70 bg-paper px-2.5 py-1 text-xs tracking-[0.16em] text-forest',
};

export function RoomCodeBadge({ code, tone = 'midnight', className }: RoomCodeBadgeProps) {
  return (
    <span className={cn('font-code font-bold', TONE_CLASSES[tone], className)}>
      {code}
    </span>
  );
}
