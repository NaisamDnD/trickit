'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { m } from 'framer-motion';
import { Check, Crown, Search, Sparkles, X } from 'lucide-react';
import type { PlayerPublicState } from '@trickit/shared';
import { getCardImageSources } from '@/lib/card-fallback';
import { DATA_ATTRS, TEST_IDS } from '@/lib/test-ids';
import { AvatarBadge } from './AvatarBadge';
import { BotPill, Modal } from './ui';

export interface CardTileProps {
  cardId: string;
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
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);

  const sources = getCardImageSources(cardId);
  const label = cardLabel ?? 'Illustrated storybook card';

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
    ? 'ring-[3px] ring-gold-bright ring-offset-2 ring-offset-[#131B2E] shadow-[0_0_38px_rgba(235,209,145,0.62)]'
    : selected
      ? selectionColor === 'teal'
        ? 'ring-[3px] ring-enchanted-teal ring-offset-2 ring-offset-[#131B2E] shadow-[0_0_26px_rgba(78,168,152,0.48)]'
        : 'ring-[3px] ring-gold-bright ring-offset-2 ring-offset-[#131B2E] shadow-[0_0_28px_rgba(212,186,130,0.52)]'
      : '';

  const canClick = interactive && !disabled && Boolean(onSelect);

  const cardFaces = (
    <m.div
      className="relative h-full w-full preserve-3d rounded-[18px]"
      animate={{ rotateY: faceDown ? 180 : 0 }}
      transition={{ duration: 0.58, ease: [0.22, 1, 0.36, 1] }}
    >
      <div className="absolute inset-0 backface-hidden overflow-hidden rounded-[18px] bg-forest-deep shadow-[0_18px_36px_rgba(6,12,16,0.58)] group-hover:shadow-[0_26px_48px_rgba(6,12,16,0.72)] transition-shadow ring-1 ring-inset ring-parchment-light/18">
        {!imageLoaded && (
          <div
            aria-hidden="true"
            className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-gradient-to-b from-[#172834] via-[#122126] to-forest-deep"
          >
            <div className="h-9 w-9 rounded-full border border-gold-light/40 bg-midnight-blue/70 flex items-center justify-center animate-pulse">
              <Sparkles className="h-4 w-4 text-gold-bright/80" />
            </div>
            <span className="h-1.5 w-16 rounded-full bg-gold-light/25 animate-pulse" />
          </div>
        )}

        {fallbackStage === 'failed' ? (
          <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-gradient-to-b from-[#1A263C] to-forest-deep p-3 text-center text-gold-bright">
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

        {(isStorytellerCard || featuredFrame) && (
          <img
            src="/assets/card-frames/ornate-frame-gold.svg"
            alt=""
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 h-full w-full object-fill opacity-90"
            draggable={false}
          />
        )}

        <div className="pointer-events-none absolute top-2 left-2 flex flex-wrap gap-1.5">
          {isStorytellerCard && (
            <span className="inline-flex items-center gap-1 rounded-full bg-gradient-to-r from-gold-pale via-gold-light to-gold border border-cream/80 px-2.5 py-0.5 text-[11px] font-bold text-forest shadow-[0_4px_14px_rgba(6,12,16,0.55)]">
              <Crown className="h-3 w-3" />
              Storyteller
            </span>
          )}
          {isOwnCard && (
            <span className="inline-flex items-center rounded-full bg-parchment-light/95 border border-gold/75 px-2.5 py-0.5 text-[11px] font-bold text-ink shadow-sm backdrop-blur-xs">
              Your Card
            </span>
          )}
          {badgeText && (
            <span className="inline-flex items-center rounded-full bg-midnight-deep/90 border border-gold-light/65 px-2.5 py-0.5 text-[11px] font-semibold text-parchment-light shadow-sm backdrop-blur-xs">
              {badgeText}
            </span>
          )}
        </div>

        {selected && (
          <div
            aria-hidden="true"
            className={`pointer-events-none absolute top-2 right-2 flex h-7 w-7 items-center justify-center rounded-full border shadow-md ${
              selectionColor === 'teal'
                ? 'bg-woodland border-enchanted-teal text-parchment-light'
                : selectionColor === 'gold'
                  ? 'bg-gradient-to-br from-gold-pale to-gold border-cream/80 text-forest'
                  : 'bg-gradient-to-br from-[#944D5A] to-burgundy border-gold-bright/80 text-parchment-light'
            }`}
          >
            <Check className="h-4 w-4 stroke-[3]" />
          </div>
        )}
      </div>

      {/* Back face mounted only while face-down or flipping to avoid eager 800w downloads */}
      {showBackFace && (
        <div className="absolute inset-0 backface-hidden rotate-y-180 overflow-hidden rounded-[18px] bg-midnight-deep shadow-[0_18px_36px_rgba(6,12,16,0.58)] ring-1 ring-inset ring-gold-light/55">
          <img
            src="/assets/card-backs/card-back-painted.webp"
            alt="Trick It card back"
            loading="lazy"
            decoding="async"
            draggable={false}
            className="h-full w-full object-cover"
          />
        </div>
      )}
    </m.div>
  );

  return (
    <>
      <div
        className={`relative flex flex-col ${className}`}
        data-testid={TEST_IDS.cardTile}
        {...{ [DATA_ATTRS.cardId]: cardId }}
      >
        <m.div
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
              className="block h-full w-full rounded-[18px] text-left cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold-bright"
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

          {/* Sibling rather than nested inside the interactive card button */}
          {!faceDown && (
            <button
              type="button"
              onClick={() => setZoomOpen(true)}
              aria-label={`Inspect ${label} full screen`}
              className="absolute bottom-2 right-2 z-10 flex h-11 w-11 sm:h-9 sm:w-9 items-center justify-center rounded-full bg-midnight-deep/88 border border-gold-light/65 text-parchment-light opacity-95 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 focus-visible:opacity-100 transition-all hover:bg-midnight-blue hover:border-gold-bright hover:scale-105 cursor-pointer shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold-bright"
            >
              <Search className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
            </button>
          )}
        </m.div>

        {(ownerPlayer || voters.length > 0) && (
          <div className="mt-2.5 flex flex-col gap-1.5 px-0.5">
            {ownerPlayer && (
              <div className="flex items-center gap-1.5 text-xs font-semibold text-parchment-light text-shadow-realm">
                <AvatarBadge
                  avatarId={ownerPlayer.avatar}
                  name={ownerPlayer.name}
                  size="xs"
                  isStoryteller={isStorytellerCard}
                />
                <span className="truncate font-display tracking-tight">{ownerPlayer.name}</span>
                {ownerPlayer.isBot && <BotPill tone="dark" className="bg-midnight-deep/90" />}
              </div>
            )}

            {voters.length > 0 && (
              <div className="flex flex-wrap items-center gap-1">
                <span className="text-[10px] font-bold uppercase tracking-wider text-gold-bright/90 mr-0.5">
                  Votes:
                </span>
                {voters.map((voter) => (
                  <span
                    key={voter.id}
                    className="inline-flex items-center gap-1 rounded-full border border-gold-light/45 bg-midnight-deep/90 px-2 py-0.5 text-[11px] font-medium text-parchment-light shadow-xs"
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

      <Modal
        open={zoomOpen}
        onClose={closeZoom}
        ariaLabel={`${label} artwork preview`}
        initialFocusRef={closeBtnRef}
        backdropClassName="z-[70] bg-night-scrim/92 backdrop-blur-md p-4 sm:p-8"
        backdropStyle={{
          backgroundImage:
            'radial-gradient(circle at 50% 45%, rgba(235, 209, 145, 0.16) 0%, rgba(8, 15, 24, 0.95) 65%)',
        }}
        panelClassName="flex items-center justify-center"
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
          className="fixed z-10 flex h-11 w-11 items-center justify-center rounded-full border border-gold-light/60 bg-midnight-deep/90 text-parchment-light shadow-lg hover:bg-midnight-blue hover:border-gold-bright transition cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold-bright"
        >
          <X className="h-5 w-5" />
        </button>

        <m.div
          initial={{ opacity: 0, scale: 0.92 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
          className="relative max-h-[88vh] aspect-[2/3] w-auto max-w-[92vw] overflow-hidden rounded-[22px] border border-gold-light/65 shadow-[0_28px_72px_rgba(0,0,0,0.82)]"
        >
          {lightboxFallback === 'failed' ? (
            <div className="flex h-full w-full flex-col items-center justify-center gap-3 bg-forest-deep p-8 text-center text-gold-bright">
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
              className="h-full w-full object-contain bg-forest-deep"
            />
          )}
        </m.div>
      </Modal>
    </>
  );
}
