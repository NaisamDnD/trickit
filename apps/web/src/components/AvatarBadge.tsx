'use client';

import React from 'react';
import { Crown, Sparkles, WifiOff } from 'lucide-react';
import { AVATAR_PRESETS, type AvatarPreset } from '@lick-it/shared';

export function getAvatarPreset(avatarId: string): AvatarPreset {
  return (
    AVATAR_PRESETS.find((p) => p.id === avatarId) ?? {
      id: avatarId,
      name: 'Traveler',
      emoji: avatarId.length <= 4 ? avatarId : '🦊',
      color: '#E8543E',
      bgColor: '#FFF0EB',
    }
  );
}

interface AvatarBadgeProps {
  avatarId: string;
  name?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  isHost?: boolean;
  isStoryteller?: boolean;
  isConnected?: boolean;
  showStatusDot?: boolean;
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<AvatarBadgeProps['size']>, string> = {
  xs: 'h-7 w-7 text-sm',
  sm: 'h-9 w-9 text-base',
  md: 'h-11 w-11 text-xl',
  lg: 'h-14 w-14 text-2xl',
};

export function AvatarBadge({
  avatarId,
  name,
  size = 'md',
  isHost = false,
  isStoryteller = false,
  isConnected = true,
  showStatusDot = false,
  className = '',
}: AvatarBadgeProps) {
  const preset = getAvatarPreset(avatarId);

  return (
    <div
      className={`relative inline-flex shrink-0 items-center justify-center rounded-full border-2 select-none transition-transform ${SIZE_CLASSES[size]} ${
        isStoryteller
          ? 'border-gold ring-2 ring-gold/30'
          : 'border-sand'
      } ${!isConnected ? 'opacity-60 grayscale' : ''} ${className}`}
      style={{ backgroundColor: preset.bgColor }}
      title={name ? `${name} (${preset.name})` : preset.name}
    >
      <span role="img" aria-label={preset.name}>
        {preset.emoji}
      </span>

      {isHost && (
        <span
          className="absolute -top-1.5 -right-1 flex h-4 w-4 items-center justify-center rounded-full bg-ink text-gold shadow-sm"
          title="Room Host"
        >
          <Crown className="h-2.5 w-2.5" />
        </span>
      )}

      {isStoryteller && (
        <span
          className="absolute -top-1.5 -left-1 flex h-4 w-4 items-center justify-center rounded-full bg-gold text-ink shadow-sm"
          title="Storyteller"
        >
          <Sparkles className="h-2.5 w-2.5" />
        </span>
      )}

      {showStatusDot && (
        <span
          className={`absolute -bottom-0.5 -right-0.5 flex h-3 w-3 items-center justify-center rounded-full border-2 border-canvas ${
            isConnected ? 'bg-teal' : 'bg-coral'
          }`}
          title={isConnected ? 'Online' : 'Disconnected'}
        >
          {!isConnected && <WifiOff className="h-2 w-2 text-canvas" />}
        </span>
      )}
    </div>
  );
}
