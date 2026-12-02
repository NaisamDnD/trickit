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
      className={`pointer-events-none absolute h-8 w-8 text-[#B69A62] ${CORNER_POSITION_CLASSES[position]} ${className}`}
    >
      {/* Delicate corner vine arc */}
      <path
        d="M4 38 C4 18 18 4 38 4"
        stroke="currentColor"
        strokeWidth="1.25"
        strokeLinecap="round"
        strokeOpacity="0.85"
      />
      <path
        d="M4 26 C11 26 26 11 26 4"
        stroke="currentColor"
        strokeWidth="0.9"
        strokeLinecap="round"
        strokeOpacity="0.55"
      />
      {/* Hand-drawn botanical leaves */}
      <path
        d="M12 22 C8 18 9 12 13 11 C16 14 16 19 12 22 Z"
        fill="currentColor"
        fillOpacity="0.45"
      />
      <path
        d="M22 12 C18 8 12 9 11 13 C14 16 19 16 22 12 Z"
        fill="currentColor"
        fillOpacity="0.65"
      />
      {/* Guiding 4-point corner star */}
      <path
        d="M8.5 5 L9.4 7.6 L12 8.5 L9.4 9.4 L8.5 12 L7.6 9.4 L5 8.5 L7.6 7.6 Z"
        fill="currentColor"
      />
      <circle cx="33" cy="8.5" r="1.3" fill="currentColor" fillOpacity="0.7" />
      <circle cx="8.5" cy="33" r="1.3" fill="currentColor" fillOpacity="0.7" />
    </svg>
  );
}

export interface ChapterDividerProps {
  label?: string;
  tone?: 'light' | 'dark';
  className?: string;
}

export function ChapterDivider({
  label,
  tone = 'dark',
  className = '',
}: ChapterDividerProps) {
  const isLight = tone === 'light';
  const strokeColor = isLight ? 'text-[#B69A62]' : 'text-[#D4BA82]';
  const textColor = isLight ? 'text-[#645244]' : 'text-[#D8C5A5]';

  return (
    <div
      className={`flex items-center justify-center gap-3 select-none ${className}`}
      role={label ? 'separator' : undefined}
      aria-label={label}
    >
      <div className="gold-hairline flex-1 max-w-[140px]" />
      <div className={`flex items-center gap-2 ${strokeColor}`}>
        <svg aria-hidden="true" viewBox="0 0 24 16" className="h-3.5 w-5" fill="none">
          <path
            d="M10 2 A6 6 0 1 0 10 14 A4.5 4.5 0 1 1 10 2 Z"
            fill="currentColor"
          />
          <path
            d="M17 4 L18 7 L21 8 L18 9 L17 12 L16 9 L13 8 L16 7 Z"
            fill="currentColor"
          />
        </svg>
        {label && (
          <span
            className={`font-literary text-xs sm:text-sm font-semibold uppercase tracking-[0.22em] ${textColor}`}
          >
            {label}
          </span>
        )}
        {label && (
          <svg
            aria-hidden="true"
            viewBox="0 0 24 16"
            className="h-3.5 w-5 -scale-x-100"
            fill="none"
          >
            <path
              d="M10 2 A6 6 0 1 0 10 14 A4.5 4.5 0 1 1 10 2 Z"
              fill="currentColor"
            />
            <path
              d="M17 4 L18 7 L21 8 L18 9 L17 12 L16 9 L13 8 L16 7 Z"
              fill="currentColor"
            />
          </svg>
        )}
      </div>
      <div className="gold-hairline flex-1 max-w-[140px]" />
    </div>
  );
}

export interface WaxSealBadgeProps {
  children: React.ReactNode;
  tone?: 'burgundy' | 'gold' | 'forest';
  className?: string;
}

const WAX_SEAL_TONES: Record<
  NonNullable<WaxSealBadgeProps['tone']>,
  { bg: string; ring: string; text: string; shadow: string }
> = {
  burgundy: {
    bg: 'from-[#864A55] via-[#713D46] to-[#572C34]',
    ring: 'border-[#D4BA82]/55',
    text: 'text-[#F7EFE0]',
    shadow: 'shadow-[0_4px_12px_-2px_rgba(87,44,52,0.55)]',
  },
  gold: {
    bg: 'from-[#E2C88E] via-[#C6A769] to-[#9B7E47]',
    ring: 'border-[#F7EFE0]/60',
    text: 'text-[#172B27]',
    shadow: 'shadow-[0_4px_12px_-2px_rgba(155,126,71,0.45)]',
  },
  forest: {
    bg: 'from-[#284740] via-[#172B27] to-[#0F1F1C]',
    ring: 'border-[#B69A62]/60',
    text: 'text-[#F0E5CF]',
    shadow: 'shadow-[0_4px_12px_-2px_rgba(15,31,28,0.55)]',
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
      {/* Subtle inner embossed ring */}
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
        viewBox="0 0 1440 220"
        preserveAspectRatio="none"
        className="h-32 sm:h-44 w-full"
        fill="none"
      >
        {/* Distant twinkling storybook stars */}
        <g fill="#D4BA82" fillOpacity="0.45">
          <circle cx="140" cy="42" r="1.5" />
          <circle cx="310" cy="24" r="1.2" />
          <circle cx="520" cy="54" r="1.6" />
          <circle cx="760" cy="28" r="1.4" />
          <circle cx="980" cy="48" r="1.5" />
          <circle cx="1180" cy="22" r="1.3" />
          <circle cx="1330" cy="56" r="1.5" />
        </g>

        {/* Far misty canopy ridge */}
        <path
          d="M0 165 Q120 115 240 148 T520 132 T820 152 T1120 124 T1440 144 L1440 220 L0 220 Z"
          fill="#223C36"
          fillOpacity="0.32"
        />

        {/* Mid woodland silhouette with soft pines */}
        <path
          d="M0 185 L45 148 L75 174 L125 130 L170 172 L235 152 L290 178 L360 126 L415 172 L490 158 L565 138 L620 176 L710 148 L775 182 L860 132 L920 174 L1010 146 L1080 178 L1155 128 L1220 172 L1310 142 L1375 176 L1440 154 L1440 220 L0 220 Z"
          fill="#0F1F1C"
          fillOpacity="0.55"
        />

        {/* Deep foreground forest floor */}
        <path
          d="M0 202 Q260 176 540 198 T1060 188 T1440 200 L1440 220 L0 220 Z"
          fill="#0F1F1C"
          fillOpacity="0.88"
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
      transition={{ duration: 0.42, ease: [0.22, 1, 0.36, 1] }}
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
      className={`surface-parchment relative rounded-2xl border border-[#D8C5A5] text-[#342820] shadow-[0_14px_34px_-12px_rgba(15,31,28,0.45),0_2px_8px_-2px_rgba(52,40,32,0.16)] ${className}`}
    >
      {/* Subtle inner aged-paper double rule */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-[6px] rounded-[12px] border border-[#B69A62]/30"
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
