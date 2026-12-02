'use client';

import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Check, Expand, Sparkles, X } from 'lucide-react';
import type { PlayerPublicState } from '@lick-it/shared';
import { getCardUrls } from '@/lib/cards';
import { AvatarBadge } from './AvatarBadge';

export interface CardTileProps {
  cardId: string;
  faceDown?: boolean;
  selected?: boolean;
  selectionColor?: 'coral' | 'gold' | 'teal';
  disabled?: boolean;
  interactive?: boolean;
  isOwnCard?: boolean;
  isStorytellerCard?: boolean;
  ownerPlayer?: PlayerPublicState | null;
  voters?: PlayerPublicState[];
  variant?: 'optimized' | 'thumbnail';
  badgeText?: string;
  onSelect?: () => void;
  className?: string;
}

export function CardTile({
  cardId,
  faceDown = false,
  selected = false,
  selectionColor = 'coral',
  disabled = false,
  interactive = true,
  isOwnCard = false,
  isStorytellerCard = false,
  ownerPlayer = null,
  voters = [],
  variant = 'optimized',
  badgeText,
  onSelect,
  className = '',
}: CardTileProps) {
  const [zoomOpen, setZoomOpen] = useState(false);
  const urls = getCardUrls(cardId);
  const imgSrc = variant === 'thumbnail' ? urls.thumbnailUrl : urls.optimizedUrl;

  useEffect(() => {
    if (!zoomOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setZoomOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [zoomOpen]);

  const ringClass = isStorytellerCard
    ? 'ring-[3px] ring-gold ring-offset-2 ring-offset-canvas shadow-[0_0_28px_rgba(232,168,56,0.45)]'
    : selected
      ? selectionColor === 'gold'
        ? 'ring-[3px] ring-gold ring-offset-2 ring-offset-canvas'
        : selectionColor === 'teal'
          ? 'ring-[3px] ring-teal ring-offset-2 ring-offset-canvas'
          : 'ring-[3px] ring-coral ring-offset-2 ring-offset-canvas'
      : '';

  const canClick = interactive && !disabled && Boolean(onSelect);

  return (
    <>
      <div className={`relative flex flex-col ${className}`}>
        <motion.div
          whileHover={canClick ? { y: -8, scale: 1.02 } : undefined}
          whileTap={canClick ? { scale: 0.98 } : undefined}
          transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
          onClick={() => {
            if (canClick && onSelect) onSelect();
          }}
          role={canClick ? 'button' : undefined}
          tabIndex={canClick ? 0 : undefined}
          onKeyDown={(e) => {
            if (canClick && onSelect && (e.key === 'Enter' || e.key === ' ')) {
              e.preventDefault();
              onSelect();
            }
          }}
          aria-pressed={canClick ? selected : undefined}
          aria-disabled={disabled || undefined}
          className={`group relative aspect-[2/3] w-full rounded-[18px] perspective-1000 select-none ${
            canClick ? 'cursor-pointer' : disabled ? 'cursor-not-allowed' : ''
          } ${ringClass}`}
        >
          <motion.div
            className="relative h-full w-full preserve-3d rounded-[18px]"
            animate={{ rotateY: faceDown ? 180 : 0 }}
            transition={{ duration: 0.48, ease: [0.22, 1, 0.36, 1] }}
          >
            {/* Front Face */}
            <div className="absolute inset-0 backface-hidden overflow-hidden rounded-[18px] bg-surface shadow-card group-hover:shadow-card-hover transition-shadow">
              <img
                src={imgSrc}
                alt={`Illustrated card ${cardId}`}
                loading="lazy"
                draggable={false}
                className={`h-full w-full object-cover ${
                  disabled && !isStorytellerCard && !selected ? 'opacity-80' : ''
                }`}
              />

              {/* Subtle top-left badges */}
              <div className="pointer-events-none absolute top-2 left-2 flex flex-wrap gap-1">
                {isStorytellerCard && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-gold px-2.5 py-0.5 text-[11px] font-bold text-ink shadow-sm">
                    <Sparkles className="h-3 w-3" />
                    Storyteller
                  </span>
                )}
                {isOwnCard && (
                  <span className="inline-flex items-center rounded-full bg-ink/85 px-2.5 py-0.5 text-[11px] font-semibold text-canvas shadow-sm backdrop-blur-xs">
                    Your Card
                  </span>
                )}
                {badgeText && (
                  <span className="inline-flex items-center rounded-full bg-lavender px-2.5 py-0.5 text-[11px] font-semibold text-canvas shadow-sm">
                    {badgeText}
                  </span>
                )}
              </div>

              {/* Selected Checkmark */}
              {selected && (
                <div
                  className={`pointer-events-none absolute top-2 right-2 flex h-7 w-7 items-center justify-center rounded-full shadow-md ${
                    selectionColor === 'gold'
                      ? 'bg-gold text-ink'
                      : selectionColor === 'teal'
                        ? 'bg-teal text-canvas'
                        : 'bg-coral text-canvas'
                  }`}
                >
                  <Check className="h-4 w-4 stroke-[3]" />
                </div>
              )}

              {/* Zoom Preview Trigger */}
              {!faceDown && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setZoomOpen(true);
                  }}
                  aria-label="Inspect card artwork full screen"
                  className="absolute bottom-2 right-2 flex h-8 w-8 items-center justify-center rounded-full bg-ink/75 text-canvas opacity-90 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 transition-opacity hover:bg-ink cursor-pointer"
                >
                  <Expand className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            {/* Back Face */}
            <div className="absolute inset-0 backface-hidden rotate-y-180 overflow-hidden rounded-[18px] bg-card-back shadow-card">
              <img
                src="/brand/card-back.svg"
                alt="LICK IT card back"
                draggable={false}
                className="h-full w-full object-cover"
              />
            </div>
          </motion.div>
        </motion.div>

        {/* Owner & Voter Chips (shown in ROUND_RESULTS) */}
        {(ownerPlayer || voters.length > 0) && (
          <div className="mt-2.5 flex flex-col gap-1.5 px-0.5">
            {ownerPlayer && (
              <div className="flex items-center gap-1.5 text-xs font-semibold text-ink">
                <AvatarBadge
                  avatarId={ownerPlayer.avatar}
                  name={ownerPlayer.name}
                  size="xs"
                  isStoryteller={isStorytellerCard}
                />
                <span className="truncate">{ownerPlayer.name}</span>
              </div>
            )}

            {voters.length > 0 && (
              <div className="flex flex-wrap items-center gap-1">
                <span className="text-[10px] font-bold uppercase tracking-wider text-plum/70 mr-0.5">
                  Votes:
                </span>
                {voters.map((voter) => (
                  <span
                    key={voter.id}
                    className="inline-flex items-center gap-1 rounded-full border border-sand bg-surface px-2 py-0.5 text-[11px] font-medium text-ink"
                    title={`Voted by ${voter.name}`}
                  >
                    <AvatarBadge avatarId={voter.avatar} size="xs" className="!h-4 !w-4 !text-[10px] !border" />
                    <span className="max-w-[70px] truncate">{voter.name}</span>
                  </span>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Fullscreen Lightbox Modal */}
      {zoomOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-ink/85 backdrop-blur-sm p-4 sm:p-8"
          role="dialog"
          aria-modal="true"
          aria-label="Card artwork preview"
          onClick={() => setZoomOpen(false)}
        >
          <button
            type="button"
            onClick={() => setZoomOpen(false)}
            aria-label="Close card preview"
            className="absolute top-4 right-4 flex h-10 w-10 items-center justify-center rounded-full bg-canvas/90 text-ink shadow-lg hover:bg-canvas transition cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>

          <motion.div
            initial={{ opacity: 0, scale: 0.92 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.22 }}
            className="relative max-h-[88vh] aspect-[2/3] w-auto max-w-[92vw] overflow-hidden rounded-[22px] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <img
              src={urls.optimizedUrl}
              alt={`Full preview of ${cardId}`}
              className="h-full w-full object-contain"
            />
          </motion.div>
        </div>
      )}
    </>
  );
}
