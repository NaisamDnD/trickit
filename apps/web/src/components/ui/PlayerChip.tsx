'use client';

import React from 'react';
import { Check } from 'lucide-react';
import type { PlayerPublicState } from '@trickit/shared';
import { AvatarBadge } from '../AvatarBadge';
import { BotThinkingBadge } from '../BotThinkingBadge';
import { BotPill } from './BotPill';
import { cn } from './cn';

export interface PlayerChipProps {
  player: PlayerPublicState;
  variant: 'submission' | 'vote' | 'strip';
  done?: boolean;
  doneTitle?: string;
  isStoryteller?: boolean;
  thinking?: boolean;
  className?: string;
}

export function PlayerChip({
  player,
  variant,
  done = false,
  doneTitle,
  isStoryteller = false,
  thinking = false,
  className,
}: PlayerChipProps) {
  if (variant === 'vote') {
    return (
      <span
        className={cn(
          'inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold',
          done
            ? 'border-enchanted-teal/60 bg-[#EDF8F6] text-forest'
            : 'border-gold-border/70 bg-paper text-ink-muted',
          className,
        )}
      >
        <span className="truncate max-w-[96px]">{player.name}</span>
        {done ? (
          <Check className="h-3 w-3 text-[#2E7D6B]" />
        ) : thinking ? (
          <BotThinkingBadge tone="light" variant="dots" />
        ) : (
          '…'
        )}
      </span>
    );
  }

  if (variant === 'submission') {
    return (
      <span
        className={cn(
          'inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold',
          done
            ? 'border-enchanted-teal/70 bg-forest text-parchment-light'
            : 'border-gold-light/30 bg-night text-moonlight/75',
          className,
        )}
      >
        <AvatarBadge
          avatarId={player.avatar}
          isPremium={player.isPremium}
          size="xs"
          className="!h-5 !w-5"
        />
        {player.name}
        {player.isBot && <BotPill tone="dark" className="py-[0.5px] border-gold-light/45" />}
        {done ? '✓' : thinking ? <BotThinkingBadge tone="dark" variant="dots" /> : '...'}
      </span>
    );
  }

  return (
    <div
      className={cn(
        'flex items-center gap-2 shrink-0 rounded-full border px-2.5 py-1 text-xs backdrop-blur-xs transition',
        isStoryteller
          ? 'border-gold-bright/80 bg-midnight-blue/90 text-cream shadow-[0_0_16px_rgba(235,209,145,0.22)]'
          : done
            ? 'border-enchanted-teal/70 bg-forest/90 text-parchment-light'
            : 'border-gold-light/30 bg-midnight-deep/80 text-moonlight',
        className,
      )}
    >
      <AvatarBadge
        avatarId={player.avatar}
        isPremium={player.isPremium}
        name={player.name}
        size="xs"
        isStoryteller={isStoryteller}
        isConnected={player.isConnected}
        showStatusDot
      />
      <span className="font-display font-semibold max-w-[84px] truncate">{player.name}</span>
      {player.isBot && <BotPill tone="dark" className="border-gold-light/50" />}
      {thinking && <BotThinkingBadge tone="dark" variant="dots" />}
      <span className="font-code text-[11px] font-bold text-gold-bright">{player.score}</span>
      {done && (
        <span
          className="flex h-4 w-4 items-center justify-center rounded-full bg-enchanted-teal text-forest-deep"
          title={doneTitle}
        >
          <Check className="h-2.5 w-2.5 stroke-[3]" />
        </span>
      )}
    </div>
  );
}
