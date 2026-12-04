'use client';

import React from 'react';
import { motion, useReducedMotion } from 'framer-motion';

export interface BotanicalCornerProps {
  position: 'tl' | 'tr' | 'bl' | 'br';
  className?: string;
}

const CORNER_POSITION_CLASSES: Record<BotanicalCornerProps['position'], string> = {
  tl: 'top-2 left-2',
  tr: 'top-2 right-2 -scale-x-100',
  bl: 'bottom-2 left-2 -scale-y-100',
  br: 'bottom-2 right-2 -scale-x-100 -scale-y-100',
};

export function BotanicalCorner({ position, className = '' }: BotanicalCornerProps) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 48 48"
      fill="none"
      className={`pointer-events-none absolute h-9 w-9 text-[#B69A62] ${CORNER_POSITION_CLASSES[position]} ${className}`}
    >
      <path
        d="M4 38 C4 18 18 4 38 4"
        stroke="currentColor"
        strokeWidth="1.35"
        strokeLinecap="round"
        strokeOpacity="0.9"
      />
      <path
        d="M4 26 C11 26 26 11 26 4"
        stroke="currentColor"
        strokeWidth="0.95"
        strokeLinecap="round"
        strokeOpacity="0.58"
      />
      <path
        d="M12 22 C8 18 9 12 13 11 C16 14 16 19 12 22 Z"
        fill="currentColor"
        fillOpacity="0.5"
      />
      <path
        d="M22 12 C18 8 12 9 11 13 C14 16 19 16 22 12 Z"
        fill="currentColor"
        fillOpacity="0.7"
      />
      <path
        d="M8.5 5 L9.4 7.6 L12 8.5 L9.4 9.4 L8.5 12 L7.6 9.4 L5 8.5 L7.6 7.6 Z"
        fill="currentColor"
      />
      <circle cx="33" cy="8.5" r="1.4" fill="currentColor" fillOpacity="0.75" />
      <circle cx="8.5" cy="33" r="1.4" fill="currentColor" fillOpacity="0.75" />
    </svg>
  );
}

export interface ChapterDividerProps {
  label?: string;
  tone?: 'light' | 'dark';
  serif?: boolean;
  ornament?: boolean;
  className?: string;
}

export function ChapterDivider({
  label,
  tone = 'dark',
  serif = true,
  ornament = true,
  className = '',
}: ChapterDividerProps) {
  const isLight = tone === 'light';
  const textColor = isLight ? 'text-[#7A5B2C]' : 'text-[#EBD191]';

  if (!label) {
    return (
      <div className={`flex items-center justify-center select-none ${className}`} aria-hidden="true">
        <img
          src="/assets/card-frames/ornate-divider.svg"
          alt=""
          className={`h-6 w-full max-w-[320px] object-contain ${isLight ? 'opacity-80 brightness-75' : 'opacity-90'}`}
          draggable={false}
        />
      </div>
    );
  }

  return (
    <div
      className={`flex flex-col items-center justify-center gap-1.5 select-none ${className}`}
      role="separator"
      aria-label={label}
    >
      <div className="flex items-center justify-center gap-3 w-full">
        {ornament && (
          <span
            aria-hidden="true"
            className="hidden sm:block h-px flex-1 max-w-[110px]"
            style={{
              background: isLight
                ? 'linear-gradient(90deg, transparent, rgba(154,124,66,0.75))'
                : 'linear-gradient(90deg, transparent, rgba(235,209,145,0.75))',
            }}
          />
        )}
        <span
          className={
            serif
              ? `font-fantasy text-xs sm:text-[13px] font-semibold tracking-[0.2em] uppercase ${textColor}`
              : `font-sans text-xs sm:text-sm font-medium tracking-wide ${textColor}`
          }
        >
          {label}
        </span>
        {ornament && (
          <span
            aria-hidden="true"
            className="hidden sm:block h-px flex-1 max-w-[110px]"
            style={{
              background: isLight
                ? 'linear-gradient(90deg, rgba(154,124,66,0.75), transparent)'
                : 'linear-gradient(90deg, rgba(235,209,145,0.75), transparent)',
            }}
          />
        )}
      </div>
    </div>
  );
}

export interface WaxSealBadgeProps {
  children: React.ReactNode;
  tone?: 'burgundy' | 'gold' | 'forest' | 'midnight';
  className?: string;
}

const WAX_SEAL_TONES: Record<
  NonNullable<WaxSealBadgeProps['tone']>,
  { bg: string; ring: string; text: string; shadow: string }
> = {
  burgundy: {
    bg: 'from-[#944D5A] via-[#713D46] to-[#50242D]',
    ring: 'border-[#EBD191]/65',
    text: 'text-[#F8F0DF]',
    shadow: 'shadow-[0_4px_14px_-2px_rgba(80,36,45,0.62)]',
  },
  gold: {
    bg: 'from-[#F1DB9E] via-[#CFAF6B] to-[#9B7E43]',
    ring: 'border-[#FFF9EB]/75',
    text: 'text-[#172B27]',
    shadow: 'shadow-[0_4px_14px_-2px_rgba(155,126,67,0.52)]',
  },
  forest: {
    bg: 'from-[#284740] via-[#172B27] to-[#0D1B18]',
    ring: 'border-[#D4BA82]/60',
    text: 'text-[#F0E5CF]',
    shadow: 'shadow-[0_4px_14px_-2px_rgba(8,18,15,0.62)]',
  },
  midnight: {
    bg: 'from-[#2D3B63] via-[#202A46] to-[#131A2F]',
    ring: 'border-[#EBD191]/55',
    text: 'text-[#F8F0DF]',
    shadow: 'shadow-[0_4px_14px_-2px_rgba(10,16,32,0.65)]',
  },
};

export function WaxSealBadge({
  children,
  tone = 'burgundy',
  className = '',
}: WaxSealBadgeProps) {
  const style = WAX_SEAL_TONES[tone];

  return (
    <span
      className={`relative inline-flex items-center gap-1.5 rounded-full bg-gradient-to-br ${style.bg} ${style.text} ${style.shadow} border ${style.ring} px-3.5 py-1 text-xs font-semibold tracking-wide ${className}`}
    >
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-[2px] rounded-full border border-white/15"
      />
      <span className="relative z-10 inline-flex items-center gap-1.5">{children}</span>
    </span>
  );
}

export interface WoodlandHorizonProps {
  className?: string;
}

export function WoodlandHorizon({ className = '' }: WoodlandHorizonProps) {
  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none absolute inset-x-0 bottom-0 overflow-hidden select-none ${className}`}
    >
      <svg
        viewBox="0 0 1440 160"
        preserveAspectRatio="none"
        className="h-24 sm:h-32 w-full"
        fill="none"
      >
        <path
          d="M0 112 Q140 72 280 98 T580 86 T880 102 T1180 78 T1440 94 L1440 160 L0 160 Z"
          fill="#0D1B18"
          fillOpacity="0.45"
        />
        <path
          d="M0 132 Q260 106 540 128 T1060 118 T1440 130 L1440 160 L0 160 Z"
          fill="#0D1B18"
          fillOpacity="0.92"
        />
      </svg>
    </div>
  );
}

export interface PageTurnShellProps {
  children: React.ReactNode;
  chapterKey?: string;
  className?: string;
}

export function PageTurnShell({
  children,
  chapterKey,
  className = '',
}: PageTurnShellProps) {
  const prefersReducedMotion = useReducedMotion();

  if (prefersReducedMotion) {
    return <div className={className}>{children}</div>;
  }

  return (
    <motion.div
      key={chapterKey}
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.44, ease: [0.22, 1, 0.36, 1] }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

export interface ParchmentSheetProps {
  children: React.ReactNode;
  className?: string;
  ornate?: boolean;
}

export function ParchmentSheet({
  children,
  className = '',
  ornate = false,
}: ParchmentSheetProps) {
  return (
    <div
      className={`surface-parchment relative rounded-2xl border border-[#C6A76C]/80 text-[#2E221A] shadow-[0_22px_50px_-14px_rgba(6,12,18,0.68),0_4px_12px_-2px_rgba(46,34,26,0.24)] ${className}`}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-[5px] rounded-[13px] border border-[#B69A62]/35"
      />
      {ornate && (
        <>
          <BotanicalCorner position="tl" />
          <BotanicalCorner position="tr" />
          <BotanicalCorner position="bl" />
          <BotanicalCorner position="br" />
        </>
      )}
      <div className="relative z-10">{children}</div>
    </div>
  );
}

export interface MidnightPanelProps {
  children: React.ReactNode;
  className?: string;
  ornate?: boolean;
}

/**
 * Rich midnight-blue & gilded glass sanctuary panel for environmental variety
 * across lobbies, public realms, and gameplay headers.
 */
export function MidnightPanel({
  children,
  className = '',
  ornate = false,
}: MidnightPanelProps) {
  return (
    <div className={`surface-midnight relative rounded-2xl ${className}`}>
      {ornate && (
        <>
          <BotanicalCorner position="tl" className="text-[#EBD191]/75" />
          <BotanicalCorner position="tr" className="text-[#EBD191]/75" />
          <BotanicalCorner position="bl" className="text-[#EBD191]/75" />
          <BotanicalCorner position="br" className="text-[#EBD191]/75" />
        </>
      )}
      <div className="relative z-10">{children}</div>
    </div>
  );
}
