'use client';

import React from 'react';
import { AVATAR_PRESETS } from '@trickit/shared';
import { playSound } from '@/lib/sound';
import { AvatarBadge } from '../AvatarBadge';
import { cn } from './cn';

export interface AvatarPickerProps {
  value: string;
  onChange: (avatarId: string) => void;
  variant?: 'circle' | 'card';
  size?: 'sm' | 'md';
  ariaLabel?: string;
  className?: string;
}

export function AvatarPicker({
  value,
  onChange,
  variant = 'circle',
  size = 'sm',
  ariaLabel = 'Choose portrait',
  className,
}: AvatarPickerProps) {
  if (variant === 'card') {
    return (
      <div
        className={cn('grid grid-cols-4 sm:grid-cols-6 gap-2.5', className)}
        role="radiogroup"
        aria-label={ariaLabel}
      >
        {AVATAR_PRESETS.map((preset) => {
          const selected = value === preset.id;
          return (
            <button
              key={preset.id}
              type="button"
              role="radio"
              aria-checked={selected}
              aria-label={preset.name}
              title={preset.name}
              onClick={() => {
                onChange(preset.id);
                playSound('cardSelect');
              }}
              className={cn(
                'flex flex-col items-center gap-1 rounded-xl border p-2 transition cursor-pointer',
                selected
                  ? 'border-burgundy bg-paper ring-2 ring-burgundy/30 shadow-xs'
                  : 'border-aged-paper bg-paper/60 hover:border-gold',
              )}
            >
              <AvatarBadge avatarId={preset.id} name={preset.name} size={size} />
              <span className="w-full truncate text-center text-[10px] font-semibold text-ink">
                {preset.name.split(' ')[0]}
              </span>
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <div
      className={cn('grid grid-cols-6 gap-2', className)}
      role="radiogroup"
      aria-label={ariaLabel}
    >
      {AVATAR_PRESETS.map((preset) => {
        const selected = value === preset.id;
        return (
          <button
            key={preset.id}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-label={`Choose ${preset.name} portrait`}
            title={preset.name}
            onClick={() => {
              onChange(preset.id);
              playSound('cardSelect');
            }}
            className={cn(
              'flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full p-0.5 transition-transform cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold-bright',
              selected
                ? 'scale-110 ring-2 ring-burgundy ring-offset-2 ring-offset-parchment'
                : 'opacity-85 hover:opacity-100 hover:scale-105',
            )}
          >
            <AvatarBadge avatarId={preset.id} name={preset.name} size={size} />
          </button>
        );
      })}
    </div>
  );
}
