'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'framer-motion';
import { Check, Crown, Search, Sparkles, X } from 'lucide-react';
import type { PlayerPublicState } from '@lick-it/shared';
import { getCardImageSources } from '@/lib/card-fallback';
import { useDialogFocus } from '@/lib/use-dialog-focus';
import { AvatarBadge } from './AvatarBadge';

export interface CardTileProps {
  cardId: string;
  /** Human-readable label for screen readers & alt text (e.g. "Card 3 of 7"). */
  cardLabel?: string;
  faceDown?: boolean;
  selected?: boolean;
  selectionColor?: 'coral' | 'gold' | 'teal';
  disabled?: boolean;
  interactive?: boolean;
  isOwnCard?: boolean;
  isStorytellerCard?: boolean;
  featuredFrame?: boolean;
  ownerPlayer?: PlayerPublicState | null;
  voters?: PlayerPublicState[];
  variant?: 'optimized' | 'thumbnail';
  sizes?: string;
  badgeText?: string;
  onSelect?: () => void;
  className?: string;
}

const DEFAULT_GRID_SIZES = '(max-width: 640px) 46vw, (max-width: 1024px) 24vw, 180px';

export function CardTile({
  cardId,
  cardLabel,
  faceDown = false,
  selected = false,
  selectionColor = 'coral',
  disabled = false,
  interactive = true,
  isOwnCard = false,
  isStorytellerCard = false,
  featuredFrame = false,
  ownerPlayer = null,
  voters = [],
  variant = 'optimized',
  sizes = DEFAULT_GRID_SIZES,
  badgeText,
  onSelect,
  className = '',
}: CardTileProps) {
  const [zoomOpen, setZoomOpen] = useState(false);
  const [fallbackStage, setFallbackStage] = useState<'primary' | 'local' | 'failed'>('primary');
  const [lightboxFallback, setLightboxFallback] = useState<'primary' | 'local' | 'failed'>('primary');
  const [imageLoaded, setImageLoaded] = useState(false);
  const [showBackFace, setShowBackFace] = useState(faceDown);

  const imgRef = useRef<HTMLImageElement | null>(null);
  const lightboxRef = useRef<HTMLDivElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);

  const sources = getCardImageSources(cardId);
  const label = cardLabel ?? 'Illustrated storybook card';

  // Reset per-card image state when cardId changes
  useEffect(() => {
    setFallbackStage('primary');
    setLightboxFallback('primary');
    const el = imgRef.current;
    setImageLoaded(Boolean(el && el.complete && el.naturalWidth > 0));
  }, [cardId]);

  // Mount the card-back <img> only while face-down (and briefly during a face-down -> face-up flip).
  useEffect(() => {
    if (faceDown) {
      setShowBackFace(true);
      return;
    }
    if (!showBackFace) return;
    const timer = window.setTimeout(() => setShowBackFace(false), 650);
    return () => window.clearTimeout(timer);
  }, [faceDown, showBackFace]);

  const closeZoom = useCallback(() => setZoomOpen(false), []);

  useDialogFocus({
    open: zoomOpen,
    onClose: closeZoom,
    containerRef: lightboxRef,
    initialFocusRef: closeBtnRef,
  });

  const gridSrc = fallbackStage === 'local' ? sources.localThumbnailUrl : sources.thumbnailUrl;
  const gridSrcSet =
    variant === 'thumbnail'
      ? undefined
      : fallbackStage === 'local'
        ? sources.localSrcSet
        : sources.srcSet;
  const lightboxSrc =
    lightboxFallback === 'local' ? sources.localOptimizedUrl : sources.optimizedUrl;

  const handleGridImageError = () => {
    if (fallbackStage === 'primary' && sources.hasDistinctLocalFallback) {
      setFallbackStage('local');
    } else {
      setFallbackStage('failed');
      setImageLoaded(true);
    }
  };

  const handleLightboxImageError = () => {
    if (lightboxFallback === 'primary' && sources.hasDistinctLocalFallback) {
      setLightboxFallback('local');
    } else {
      setLightboxFallback('failed');
    }
  };

  const ringClass = isStorytellerCard
    ? 'ring-[3px] ring-[#EBD191] ring-offset-2 ring-offset-[#131B2E] shadow-[0_0_38px_rgba(235,209,145,0.62)]'
    : selected
      ? selectionColor === 'teal'
        ? 'ring-[3px] ring-[#4EA898] ring-offset-2 ring-offset-[#131B2E] shadow-[0_0_26px_rgba(78,168,152,0.48)]'
        : 'ring-[3px] ring-[#EBD191] ring-offset-2 ring-offset-[#131B2E] shadow-[0_0_28px_rgba(212,186,130,0.52)]'
      : '';

  const canClick = interactive && !disabled && Boolean(onSelect);

  const cardFaces = (
    <motion.div
      className="relative h-full w-full preserve-3d rounded-[18px]"
      animate={{ rotateY: faceDown ? 180 : 0 }}
      transition={{ duration: 0.58, ease: [0.22, 1, 0.36, 1] }}
    >
      {/* Front Face — Original 250 Illustrated Cards Preserved Unobstructed */}
      <div className="absolute inset-0 backface-hidden overflow-hidden rounded-[18px] bg-[#0D1B18] shadow-[0_18px_36px_rgba(6,12,16,0.58)] group-hover:shadow-[0_26px_48px_rgba(6,12,16,0.72)] transition-shadow ring-1 ring-inset ring-[#F8F0DF]/18">
        {/* Storybook Loading Placeholder */}
        {!imageLoaded && (
          <div
            aria-hidden="true"
            className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-gradient-to-b from-[#172834] via-[#122126] to-[#0D1B18]"
          >
            <div className="h-9 w-9 rounded-full border border-[#D4BA82]/40 bg-[#202A46]/70 flex items-center justify-center animate-pulse">
              <Sparkles className="h-4 w-4 text-[#EBD191]/80" />
            </div>
            <span className="h-1.5 w-16 rounded-full bg-[#D4BA82]/25 animate-pulse" />
          </div>
        )}

        {fallbackStage === 'failed' ? (
          <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-gradient-to-b from-[#1A263C] to-[#0D1B18] p-3 text-center text-[#EBD191]">
            <Sparkles className="h-6 w-6 opacity-80" aria-hidden="true" />
            <span className="font-fantasy text-[11px] font-semibold leading-snug">{label}</span>
          </div>
        ) : (
          <img
            ref={imgRef}
            src={gridSrc}
            srcSet={gridSrcSet}
            sizes={gridSrcSet ? sizes : undefined}
            alt={label}
            loading="lazy"
            decoding="async"
            draggable={false}
            onLoad={() => setImageLoaded(true)}
            onError={handleGridImageError}
            className={`h-full w-full object-cover transition-opacity duration-200 ${
              imageLoaded ? 'opacity-100' : 'opacity-0'
            } ${disabled && !isStorytellerCard && !selected ? 'opacity-75 saturate-[0.85]' : ''}`}
          />
        )}

        {/* Subtle outer gilded filigree overlay for Storyteller or featured showcase cards */}
        {(isStorytellerCard || featuredFrame) && (
          <img
            src="/assets/card-frames/ornate-frame-gold.svg"
            alt=""
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 h-full w-full object-fill opacity-90"
            draggable={false}
          />
        )}

        {/* Subtle top-left storybook badges */}
        <div className="pointer-events-none absolute top-2 left-2 flex flex-wrap gap-1.5">
          {isStorytellerCard && (
            <span className="inline-flex items-center gap-1 rounded-full bg-gradient-to-r from-[#F2DC9F] via-[#D4BA82] to-[#B69A62] border border-[#FFF8E8]/80 px-2.5 py-0.5 text-[11px] font-bold text-[#172B27] shadow-[0_4px_14px_rgba(6,12,16,0.55)]">
              <Crown className="h-3 w-3" />
              Storyteller
            </span>
          )}
          {isOwnCard && (
            <span className="inline-flex items-center rounded-full bg-[#F8F0DF]/95 border border-[#B69A62]/75 px-2.5 py-0.5 text-[11px] font-bold text-[#2E221A] shadow-sm backdrop-blur-xs">
              Your Card
            </span>
          )}
          {badgeText && (
            <span className="inline-flex items-center rounded-full bg-[#131A2F]/90 border border-[#D4BA82]/65 px-2.5 py-0.5 text-[11px] font-semibold text-[#F8F0DF] shadow-sm backdrop-blur-xs">
              {badgeText}
            </span>
          )}
        </div>

        {/* Selected Wax-Seal Checkmark */}
        {selected && (
          <div
            aria-hidden="true"
            className={`pointer-events-none absolute top-2 right-2 flex h-7 w-7 items-center justify-center rounded-full border shadow-md ${
              selectionColor === 'teal'
                ? 'bg-[#243D32] border-[#4EA898] text-[#F8F0DF]'
                : selectionColor === 'gold'
                  ? 'bg-gradient-to-br from-[#F2DC9F] to-[#B69A62] border-[#FFF8E8]/80 text-[#172B27]'
                  : 'bg-gradient-to-br from-[#944D5A] to-[#713D46] border-[#EBD191]/80 text-[#F8F0DF]'
            }`}
          >
            <Check className="h-4 w-4 stroke-[3]" />
          </div>
        )}
      </div>

      {/* Back Face — Mounted only while face-down (or flipping face-up) to avoid extra 800w downloads */}
      {showBackFace && (
        <div className="absolute inset-0 backface-hidden rotate-y-180 overflow-hidden rounded-[18px] bg-[#131A2F] shadow-[0_18px_36px_rgba(6,12,16,0.58)] ring-1 ring-inset ring-[#D4BA82]/55">
          <img
            src="/assets/card-backs/card-back-painted.webp"
            alt="LICK IT card back"
            loading="lazy"
            decoding="async"
            draggable={false}
            className="h-full w-full object-cover"
          />
        </div>
      )}
    </motion.div>
  );

  const lightboxNode =
    zoomOpen && typeof document !== 'undefined'
      ? createPortal(
          <div
            ref={lightboxRef}
            tabIndex={-1}
            className="fixed inset-0 z-[70] flex items-center justify-center bg-[#080F18]/92 backdrop-blur-md p-4 sm:p-8 focus:outline-none"
            style={{
              backgroundImage:
                'radial-gradient(circle at 50% 45%, rgba(235, 209, 145, 0.16) 0%, rgba(8, 15, 24, 0.95) 65%)',
            }}
            role="dialog"
            aria-modal="true"
            aria-label={`${label} artwork preview`}
            onClick={closeZoom}
          >
            <button
              ref={closeBtnRef}
              type="button"
              onClick={closeZoom}
              aria-label="Close card preview"
              style={{
                top: 'calc(1rem + env(safe-area-inset-top))',
                right: 'calc(1rem + env(safe-area-inset-right))',
              }}
              className="absolute z-10 flex h-11 w-11 items-center justify-center rounded-full border border-[#D4BA82]/60 bg-[#131A2F]/90 text-[#F8F0DF] shadow-lg hover:bg-[#202A46] hover:border-[#EBD191] transition cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#EBD191]"
            >
              <X className="h-5 w-5" />
            </button>

            <motion.div
              initial={{ opacity: 0, scale: 0.92 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
              className="relative max-h-[88vh] aspect-[2/3] w-auto max-w-[92vw] overflow-hidden rounded-[22px] border border-[#D4BA82]/65 shadow-[0_28px_72px_rgba(0,0,0,0.82)]"
              onClick={(e) => e.stopPropagation()}
            >
              {lightboxFallback === 'failed' ? (
                <div className="flex h-full w-full flex-col items-center justify-center gap-3 bg-[#0D1B18] p-8 text-center text-[#EBD191]">
                  <Sparkles className="h-8 w-8" aria-hidden="true" />
                  <p className="font-fantasy text-sm font-semibold">
                    Could not load artwork for {label}
                  </p>
                </div>
              ) : (
                <img
                  src={lightboxSrc}
                  alt={`Full preview of ${label}`}
                  decoding="async"
                  onError={handleLightboxImageError}
                  className="h-full w-full object-contain bg-[#0D1B18]"
                />
              )}
            </motion.div>
          </div>,
          document.body,
        )
      : null;

  return (
    <>
      <div
        className={`relative flex flex-col ${className}`}
        data-testid="card-tile"
        data-card-id={cardId}
      >
        <motion.div
          animate={{ y: selected && !faceDown ? -6 : 0 }}
          whileHover={canClick ? { y: -10, scale: 1.03 } : undefined}
          whileTap={canClick ? { scale: 0.98 } : undefined}
          transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
          className={`group relative aspect-[2/3] w-full rounded-[18px] perspective-1000 select-none ${ringClass}`}
        >
          {canClick ? (
            <button
              type="button"
              onClick={onSelect}
              aria-pressed={selected}
              aria-label={label}
              className="block h-full w-full rounded-[18px] text-left cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#EBD191]"
            >
              {cardFaces}
            </button>
          ) : (
            <div
              aria-disabled={disabled || undefined}
              className={`h-full w-full rounded-[18px] ${disabled ? 'cursor-not-allowed' : ''}`}
            >
              {cardFaces}
            </div>
          )}

          {/* Magnifying-glass Inspect Trigger (sibling, NOT nested inside interactive card button) */}
          {!faceDown && (
            <button
              type="button"
              onClick={() => setZoomOpen(true)}
              aria-label={`Inspect ${label} full screen`}
              className="absolute bottom-2 right-2 z-10 flex h-11 w-11 sm:h-9 sm:w-9 items-center justify-center rounded-full bg-[#131A2F]/88 border border-[#D4BA82]/65 text-[#F8F0DF] opacity-95 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 focus-visible:opacity-100 transition-all hover:bg-[#202A46] hover:border-[#EBD191] hover:scale-105 cursor-pointer shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#EBD191]"
            >
              <Search className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
            </button>
          )}
        </motion.div>

        {/* Owner & Voter Medallions (shown in ROUND_RESULTS on the Tabletop) */}
        {(ownerPlayer || voters.length > 0) && (
          <div className="mt-2.5 flex flex-col gap-1.5 px-0.5">
            {ownerPlayer && (
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[#F8F0DF] text-shadow-realm">
                <AvatarBadge
                  avatarId={ownerPlayer.avatar}
                  name={ownerPlayer.name}
                  size="xs"
                  isStoryteller={isStorytellerCard}
                />
                <span className="truncate font-display tracking-tight">
                  {ownerPlayer.name}
                </span>
                {ownerPlayer.isBot && (
                  <span className="shrink-0 rounded-full border border-[#D4BA82]/55 bg-[#131A2F]/90 px-1.5 py-[1px] font-fantasy text-[9px] font-bold uppercase tracking-wider text-[#EBD191]">
                    Bot
                  </span>
                )}
              </div>
            )}

            {voters.length > 0 && (
              <div className="flex flex-wrap items-center gap-1">
                <span className="text-[10px] font-bold uppercase tracking-wider text-[#EBD191]/90 mr-0.5">
                  Votes:
                </span>
                {voters.map((voter) => (
                  <span
                    key={voter.id}
                    className="inline-flex items-center gap-1 rounded-full border border-[#D4BA82]/45 bg-[#131A2F]/90 px-2 py-0.5 text-[11px] font-medium text-[#F8F0DF] shadow-xs"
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

      {lightboxNode}
    </>
  );
}
