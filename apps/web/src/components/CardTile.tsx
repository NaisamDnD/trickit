'use client';

import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Check, Crown, Search, X } from 'lucide-react';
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
    ? 'ring-[3px] ring-[#D4BA82] ring-offset-2 ring-offset-[#172B27] shadow-[0_0_32px_rgba(212,186,130,0.55)]'
    : selected
      ? selectionColor === 'teal'
        ? 'ring-[3px] ring-[#4E9F7E] ring-offset-2 ring-offset-[#172B27] shadow-[0_0_24px_rgba(78,159,126,0.4)]'
        : 'ring-[3px] ring-[#D4BA82] ring-offset-2 ring-offset-[#172B27] shadow-[0_0_26px_rgba(182,154,98,0.48)]'
      : '';

  const canClick = interactive && !disabled && Boolean(onSelect);

  return (
    <>
      <div
        className={`relative flex flex-col ${className}`}
        data-testid="card-tile"
        data-card-id={cardId}
      >
        <motion.div
          animate={{ y: selected && !faceDown ? -5 : 0 }}
          whileHover={canClick ? { y: -9, scale: 1.025 } : undefined}
          whileTap={canClick ? { scale: 0.98 } : undefined}
          transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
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
            transition={{ duration: 0.56, ease: [0.22, 1, 0.36, 1] }}
          >
            {/* Front Face */}
            <div className="absolute inset-0 backface-hidden overflow-hidden rounded-[18px] bg-[#0F1F1C] shadow-[0_18px_36px_rgba(8,18,15,0.48)] group-hover:shadow-[0_24px_44px_rgba(8,18,15,0.62)] transition-shadow ring-1 ring-inset ring-[#F7EFE0]/15">
              <img
                src={imgSrc}
                alt={`Illustrated card ${cardId}`}
                loading="lazy"
                draggable={false}
                className={`h-full w-full object-cover ${
                  disabled && !isStorytellerCard && !selected ? 'opacity-75 saturate-[0.85]' : ''
                }`}
              />

              {/* Subtle top-left storybook badges */}
              <div className="pointer-events-none absolute top-2 left-2 flex flex-wrap gap-1.5">
                {isStorytellerCard && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-gradient-to-r from-[#E2C88E] via-[#C6A769] to-[#B69A62] border border-[#F7EFE0]/70 px-2.5 py-0.5 text-[11px] font-bold text-[#172B27] shadow-[0_4px_12px_rgba(15,31,28,0.45)]">
                    <Crown className="h-3 w-3" />
                    Storyteller
                  </span>
                )}
                {isOwnCard && (
                  <span className="inline-flex items-center rounded-full bg-[#F0E5CF]/95 border border-[#B69A62]/70 px-2.5 py-0.5 text-[11px] font-bold text-[#342820] shadow-sm backdrop-blur-xs">
                    Your Card
                  </span>
                )}
                {badgeText && (
                  <span className="inline-flex items-center rounded-full bg-[#172B27]/90 border border-[#B69A62]/60 px-2.5 py-0.5 text-[11px] font-semibold text-[#F0E5CF] shadow-sm backdrop-blur-xs">
                    {badgeText}
                  </span>
                )}
              </div>

              {/* Selected Wax-Seal Checkmark */}
              {selected && (
                <div
                  className={`pointer-events-none absolute top-2 right-2 flex h-7 w-7 items-center justify-center rounded-full border shadow-md ${
                    selectionColor === 'teal'
                      ? 'bg-[#284740] border-[#4E9F7E] text-[#F7EFE0]'
                      : selectionColor === 'gold'
                        ? 'bg-gradient-to-br from-[#E2C88E] to-[#B69A62] border-[#F7EFE0]/70 text-[#172B27]'
                        : 'bg-gradient-to-br from-[#864A55] to-[#713D46] border-[#D4BA82]/70 text-[#F7EFE0]'
                  }`}
                >
                  <Check className="h-4 w-4 stroke-[3]" />
                </div>
              )}

              {/* Magnifying-glass Inspect Trigger */}
              {!faceDown && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setZoomOpen(true);
                  }}
                  aria-label="Inspect card artwork full screen"
                  className="absolute bottom-2 right-2 flex h-8 w-8 items-center justify-center rounded-full bg-[#0F1F1C]/80 border border-[#B69A62]/50 text-[#F0E5CF] opacity-90 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 transition-all hover:bg-[#172B27] hover:border-[#D4BA82] hover:scale-105 cursor-pointer shadow-md"
                >
                  <Search className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            {/* Back Face — Midnight Forest & Antique Gold */}
            <div className="absolute inset-0 backface-hidden rotate-y-180 overflow-hidden rounded-[18px] bg-[#0F1F1C] shadow-[0_18px_36px_rgba(8,18,15,0.48)] ring-1 ring-inset ring-[#B69A62]/45">
              <img
                src="/brand/card-back.svg"
                alt="LICK IT card back"
                draggable={false}
                className="h-full w-full object-cover"
              />
            </div>
          </motion.div>
        </motion.div>

        {/* Owner & Voter Medallions (shown in ROUND_RESULTS on the Forest Tabletop) */}
        {(ownerPlayer || voters.length > 0) && (
          <div className="mt-2.5 flex flex-col gap-1.5 px-0.5">
            {ownerPlayer && (
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[#F0E5CF]">
                <AvatarBadge
                  avatarId={ownerPlayer.avatar}
                  name={ownerPlayer.name}
                  size="xs"
                  isStoryteller={isStorytellerCard}
                />
                <span className="truncate font-display tracking-tight">
                  {ownerPlayer.name}
                </span>
              </div>
            )}

            {voters.length > 0 && (
              <div className="flex flex-wrap items-center gap-1">
                <span className="text-[10px] font-bold uppercase tracking-wider text-[#D4BA82]/80 mr-0.5">
                  Votes:
                </span>
                {voters.map((voter) => (
                  <span
                    key={voter.id}
                    className="inline-flex items-center gap-1 rounded-full border border-[#B69A62]/40 bg-[#0F1F1C]/85 px-2 py-0.5 text-[11px] font-medium text-[#F0E5CF] shadow-xs"
                    title={`Voted by ${voter.name}`}
                  >
                    <AvatarBadge
                      avatarId={voter.avatar}
                      size="xs"
                      className="!h-4 !w-4 !border"
                    />
                    <span className="max-w-[74px] truncate">{voter.name}</span>
                  </span>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Candlelit Fullscreen Lightbox Modal */}
      {zoomOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#091412]/90 backdrop-blur-md p-4 sm:p-8"
          style={{
            backgroundImage:
              'radial-gradient(circle at 50% 45%, rgba(182, 154, 98, 0.16) 0%, rgba(9, 20, 18, 0.94) 65%)',
          }}
          role="dialog"
          aria-modal="true"
          aria-label="Card artwork preview"
          onClick={() => setZoomOpen(false)}
        >
          <button
            type="button"
            onClick={() => setZoomOpen(false)}
            aria-label="Close card preview"
            className="absolute top-4 right-4 flex h-11 w-11 items-center justify-center rounded-full border border-[#B69A62]/55 bg-[#172B27]/90 text-[#F0E5CF] shadow-lg hover:bg-[#223C36] hover:border-[#D4BA82] transition cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>

          <motion.div
            initial={{ opacity: 0, scale: 0.92 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
            className="relative max-h-[88vh] aspect-[2/3] w-auto max-w-[92vw] overflow-hidden rounded-[22px] border border-[#B69A62]/55 shadow-[0_28px_70px_rgba(0,0,0,0.75)]"
            onClick={(e) => e.stopPropagation()}
          >
            <img
              src={urls.optimizedUrl}
              alt={`Full preview of ${cardId}`}
              className="h-full w-full object-contain bg-[#0F1F1C]"
            />
          </motion.div>
        </div>
      )}
    </>
  );
}
