'use client';

import React, { useEffect, useState } from 'react';
import { MAX_PLAYERS, MIN_PLAYERS } from '@lick-it/shared';
import { CARD_COUNT } from '@/lib/deck';
import { useReducedMotion } from 'framer-motion';

/**
 * Combines the OS prefers-reduced-motion media query with the in-app
 * `document.documentElement.dataset.reducedMotion` toggle.
 */
export function useAppReducedMotion(): boolean {
  const osReduced = useReducedMotion();
  const [appReduced, setAppReduced] = useState(false);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    const sync = () => setAppReduced(root.dataset.reducedMotion === 'true');
    sync();

    if (typeof MutationObserver === 'undefined') return;
    const observer = new MutationObserver(sync);
    observer.observe(root, { attributes: true, attributeFilter: ['data-reduced-motion'] });
    return () => observer.disconnect();
  }, []);

  return Boolean(osReduced) || appReduced;
}

export type RealmEnvironment = 'kingdom' | 'library' | 'clearing' | 'tabletop' | 'sanctuary';

const ENVIRONMENT_IMAGES: Record<
  RealmEnvironment,
  {
    desktop: string;
    mobile?: string;
    mobileWidth?: number;
    mobileHeight?: number;
    width: number;
    height: number;
    overlay: string;
  }
> = {
  kingdom: {
    desktop: '/assets/backgrounds/hero-enchanted-kingdom.webp',
    mobile: '/assets/backgrounds/hero-enchanted-kingdom-mobile.webp',
    mobileWidth: 900,
    mobileHeight: 1100,
    width: 1920,
    height: 1080,
    overlay:
      'linear-gradient(180deg, rgba(11, 20, 32, 0.52) 0%, rgba(15, 29, 34, 0.30) 38%, rgba(13, 27, 24, 0.72) 78%, rgba(13, 27, 24, 0.98) 100%)',
  },
  library: {
    desktop: '/assets/environments/env-ancient-library.webp',
    width: 1600,
    height: 900,
    overlay:
      'linear-gradient(180deg, rgba(13, 21, 30, 0.72) 0%, rgba(18, 30, 34, 0.62) 48%, rgba(13, 27, 24, 0.94) 100%)',
  },
  clearing: {
    desktop: '/assets/environments/env-moonlit-clearing.webp',
    width: 1600,
    height: 900,
    overlay:
      'linear-gradient(180deg, rgba(14, 21, 38, 0.56) 0%, rgba(15, 28, 36, 0.48) 50%, rgba(13, 27, 24, 0.92) 100%)',
  },
  tabletop: {
    desktop: '/assets/environments/env-velvet-tabletop.webp',
    width: 1600,
    height: 900,
    overlay:
      'radial-gradient(ellipse at 50% 42%, rgba(15, 31, 28, 0.16) 0%, rgba(10, 20, 24, 0.56) 82%, rgba(8, 16, 18, 0.78) 100%)',
  },
  sanctuary: {
    desktop: '/assets/environments/env-floating-sanctuary.webp',
    width: 1600,
    height: 900,
    overlay:
      'linear-gradient(180deg, rgba(16, 24, 46, 0.58) 0%, rgba(18, 31, 44, 0.52) 52%, rgba(13, 27, 24, 0.94) 100%)',
  },
};

export interface RealmBackdropProps {
  environment: RealmEnvironment;
  /** @deprecated Full-viewport backdrop breathing animation removed for GPU/LCP performance. */
  breathe?: boolean;
  priority?: boolean;
  fixed?: boolean;
  overlayClassName?: string;
  className?: string;
}

/**
 * Full-bleed painted fantasy world environment backdrop with atmospheric veil
 * to keep cards, typography, and controls crisp without hiding the illustration.
 */
export function RealmBackdrop({
  environment,
  priority = false,
  fixed = false,
  overlayClassName = '',
  className = '',
}: RealmBackdropProps) {
  const cfg = ENVIRONMENT_IMAGES[environment];

  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none ${fixed ? 'fixed' : 'absolute'} inset-0 overflow-hidden select-none ${className}`}
    >
      <picture>
        {cfg.mobile && (
          <source
            media="(max-width: 640px)"
            srcSet={cfg.mobile}
            width={cfg.mobileWidth}
            height={cfg.mobileHeight}
          />
        )}
        <img
          src={cfg.desktop}
          alt=""
          width={cfg.width}
          height={cfg.height}
          loading={priority ? 'eager' : 'lazy'}
          fetchPriority={priority ? 'high' : undefined}
          decoding={priority ? 'sync' : 'async'}
          className="h-full w-full object-cover object-center"
          draggable={false}
        />
      </picture>

      {/* Atmospheric contrast veil */}
      <div
        className={`absolute inset-0 ${overlayClassName}`}
        style={{ background: cfg.overlay }}
      />
    </div>
  );
}

interface FireflySpec {
  left: string;
  top: string;
  size: number;
  dur: string;
  delay: string;
  color: string;
}

const FIREFLY_POOL: FireflySpec[] = [
  { left: '8%', top: '24%', size: 5, dur: '8.5s', delay: '0s', color: '#F5CE78' },
  { left: '16%', top: '62%', size: 4, dur: '10.2s', delay: '1.4s', color: '#FBE5A4' },
  { left: '24%', top: '34%', size: 6, dur: '9.4s', delay: '2.8s', color: '#F5CE78' },
  { left: '34%', top: '76%', size: 4, dur: '11.0s', delay: '0.7s', color: '#87DBC4' },
  { left: '46%', top: '18%', size: 5, dur: '9.8s', delay: '3.2s', color: '#FBE5A4' },
  { left: '58%', top: '66%', size: 5, dur: '8.8s', delay: '1.9s', color: '#F5CE78' },
  { left: '68%', top: '28%', size: 6, dur: '10.6s', delay: '4.1s', color: '#FBE5A4' },
  { left: '78%', top: '54%', size: 4, dur: '9.1s', delay: '0.5s', color: '#87DBC4' },
  { left: '86%', top: '22%', size: 5, dur: '11.4s', delay: '2.3s', color: '#F5CE78' },
  { left: '92%', top: '68%', size: 5, dur: '8.9s', delay: '3.7s', color: '#FBE5A4' },
  { left: '12%', top: '82%', size: 4, dur: '10.8s', delay: '4.6s', color: '#F5CE78' },
  { left: '62%', top: '42%', size: 3.5, dur: '7.8s', delay: '1.1s', color: '#EBD191' },
  { left: '38%', top: '48%', size: 4, dur: '9.6s', delay: '2.1s', color: '#F5CE78' },
  { left: '82%', top: '80%', size: 4.5, dur: '10.0s', delay: '0.9s', color: '#87DBC4' },
];

export interface AmbientFirefliesProps {
  count?: number;
  leaves?: boolean;
  className?: string;
}

/**
 * Lightweight, pointer-events-none floating fireflies & optional drifting golden woodland leaves.
 * Automatically disabled under prefers-reduced-motion.
 */
const MAX_FIREFLIES = 8;

export function AmbientFireflies({
  count = MAX_FIREFLIES,
  leaves = false,
  className = '',
}: AmbientFirefliesProps) {
  const prefersReducedMotion = useAppReducedMotion();
  if (prefersReducedMotion) return null;

  const active = FIREFLY_POOL.slice(0, Math.min(count, MAX_FIREFLIES, FIREFLY_POOL.length));

  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none absolute inset-0 overflow-hidden select-none ${className}`}
    >
      {active.map((f, idx) => (
        <span
          key={idx}
          className="animate-firefly absolute rounded-full"
          style={
            {
              left: f.left,
              top: f.top,
              width: `${f.size}px`,
              height: `${f.size}px`,
              backgroundColor: f.color,
              boxShadow: `0 0 ${f.size * 2.8}px ${f.size * 0.9}px ${f.color}88`,
              '--ff-dur': f.dur,
              '--ff-delay': f.delay,
            } as React.CSSProperties
          }
        />
      ))}

      {leaves &&
        [
          { left: '14%', top: '12%', dur: '15s', delay: '0s' },
          { left: '72%', top: '8%', dur: '17s', delay: '4s' },
          { left: '42%', top: '16%', dur: '19s', delay: '8s' },
        ].map((leaf, i) => (
          <svg
            key={i}
            viewBox="0 0 24 24"
            fill="none"
            className="animate-leaf-glider absolute h-4 w-4 text-[#EBD191]/65"
            style={
              {
                left: leaf.left,
                top: leaf.top,
                '--leaf-dur': leaf.dur,
                '--leaf-delay': leaf.delay,
              } as React.CSSProperties
            }
          >
            <path
              d="M4 18 C6 8 13 4 20 5 C19 12 14 19 4 18 Z"
              fill="currentColor"
              fillOpacity="0.65"
            />
            <path d="M5 17 C10 13 14 9 19 6" stroke="#FFF6DC" strokeWidth="0.9" />
          </svg>
        ))}
    </div>
  );
}

const VESPER_WHISPERS = [
  'Welcome, traveler. Pick a card, whisper one secret clue, and see who reads your mind.',
  'Too obvious and everyone guesses it. Too mysterious and no one does. Find the magic in between.',
  `${CARD_COUNT} hand-painted tales wait in the deck — every table opens a brand-new chapter.`,
  `Gather ${MIN_PLAYERS}–${MAX_PLAYERS} companions around the moonlit clearing, or slip into a public salon.`,
];

export interface VesperGuideProps {
  pose?: 'hero' | 'thinking';
  message?: string;
  interactiveWhispers?: boolean;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

/**
 * Original LICK IT mascot — Vesper, the Lantern-Keeper — with warm live lantern aura
 * and an Akinator-inspired interactive floating parchment dialogue scroll.
 */
export function VesperGuide({
  pose = 'hero',
  message,
  interactiveWhispers = false,
  size = 'lg',
  className = '',
}: VesperGuideProps) {
  const prefersReducedMotion = useAppReducedMotion();
  const [whisperIdx, setWhisperIdx] = useState(0);

  const imgSrc =
    pose === 'hero' ? '/assets/characters/vesper-hero.webp' : '/assets/characters/vesper-thinking.webp';
  const imgWidth = pose === 'hero' ? 739 : 687;
  const imgHeight = pose === 'hero' ? 989 : 720;

  const sizeClass =
    size === 'sm'
      ? 'w-28 sm:w-32'
      : size === 'md'
        ? 'w-40 sm:w-48'
        : 'w-52 sm:w-64 lg:w-72';

  const activeMessage = message ?? VESPER_WHISPERS[whisperIdx];

  return (
    <div className={`relative inline-flex flex-col items-center ${className}`}>
      {/* Akinator-inspired floating whimsical dialogue scroll */}
      {(message || interactiveWhispers) && (
        <button
          type="button"
          onClick={() => {
            if (interactiveWhispers) {
              setWhisperIdx((i) => (i + 1) % VESPER_WHISPERS.length);
            }
          }}
          disabled={!interactiveWhispers}
          title={interactiveWhispers ? 'Tap Vesper for another tale hint' : undefined}
          className={`surface-parchment relative mb-3 max-w-[300px] sm:max-w-[320px] rounded-2xl border border-[#B69A62]/80 px-4 py-3 text-left shadow-[0_14px_32px_rgba(5,10,18,0.65)] ${
            interactiveWhispers
              ? 'cursor-pointer transition-transform hover:-translate-y-0.5'
              : 'cursor-default'
          }`}
        >
          <div className="flex items-center justify-between gap-2 mb-1">
            <span className="font-fantasy text-[10px] font-bold uppercase tracking-[0.18em] text-[#713D46]">
              Vesper · Lantern-Keeper
            </span>
            {interactiveWhispers && (
              <span className="font-sans text-[10px] font-medium text-[#5F4D3E]">
                Tap to whisper
              </span>
            )}
          </div>
          <p className="font-display italic text-[14px] sm:text-[15px] leading-snug text-[#2E221A]">
            &ldquo;{activeMessage}&rdquo;
          </p>
          {/* Dialogue pointer tail */}
          <span
            aria-hidden="true"
            className="absolute -bottom-2 left-1/2 h-4 w-4 -translate-x-1/2 rotate-45 border-r border-b border-[#B69A62]/80 bg-[#F0E5CF]"
          />
        </button>
      )}

      {/* Character figure with warm animated brass Story-Lantern aura */}
      <div
        className={`relative ${sizeClass} ${
          !prefersReducedMotion ? 'animate-mascot-float' : ''
        }`}
      >
        {pose === 'hero' && (
          <div
            aria-hidden="true"
            className={`${
              prefersReducedMotion ? 'opacity-70' : 'animate-lantern-glow'
            } pointer-events-none absolute left-[4%] top-[24%] h-28 w-28 sm:h-36 sm:w-36 rounded-full`}
            style={{
              background:
                'radial-gradient(circle, rgba(255, 224, 138, 0.58) 0%, rgba(235, 178, 86, 0.22) 45%, transparent 72%)',
            }}
          />
        )}
        <img
          src={imgSrc}
          alt="Vesper the Lantern-Keeper, LICK IT storyteller mascot"
          width={imgWidth}
          height={imgHeight}
          decoding="async"
          className="relative z-10 h-auto w-full select-none drop-shadow-[0_18px_30px_rgba(4,10,14,0.78)]"
          draggable={false}
        />
      </div>
    </div>
  );
}
