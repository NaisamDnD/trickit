'use client';

import React, { useEffect, useState } from 'react';
import { useReducedMotion } from 'framer-motion';

function useEffectiveReducedMotion(): boolean {
  const osReduced = useReducedMotion();
  const [prefReduced, setPrefReduced] = useState(false);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const readAttr = () =>
      setPrefReduced(document.documentElement.dataset.reducedMotion === 'true');
    readAttr();
    const observer = new MutationObserver(readAttr);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-reduced-motion'],
    });
    return () => observer.disconnect();
  }, []);

  return Boolean(osReduced || prefReduced);
}

export interface BotThinkingBadgeProps {
  /** 'light' fits parchment sheets; 'dark' fits midnight panels & velvet tabletops */
  tone?: 'light' | 'dark';
  /** 'pill' shows "thinking" + 3 dots; 'dots' shows a compact thought bubble with 3 dots */
  variant?: 'pill' | 'dots';
  /** Override reduced motion (e.g. when parent already computed it) */
  reducedMotion?: boolean;
  className?: string;
}

export function BotThinkingBadge({
  tone = 'light',
  variant = 'pill',
  reducedMotion: reducedMotionProp,
  className = '',
}: BotThinkingBadgeProps) {
  const detectedReducedMotion = useEffectiveReducedMotion();
  const reducedMotion = reducedMotionProp ?? detectedReducedMotion;

  const isLight = tone === 'light';
  const containerClass = isLight
    ? 'border-[#B69A62]/70 bg-[#202A46]/10 text-[#50242D]'
    : 'border-[#EBD191]/55 bg-[#202A46]/90 text-[#F8F0DF]';
  const dotClass = isLight ? 'bg-[#713D46]' : 'bg-[#EBD191]';

  return (
    <span
      role="status"
      aria-label="thinking…"
      title="Thinking…"
      data-testid="bot-thinking-badge"
      className={`inline-flex shrink-0 items-center gap-1 rounded-full border ${
        variant === 'dots' ? 'px-1.5 py-0.5' : 'px-1.5 py-[1px]'
      } text-[9px] font-semibold tracking-wide leading-tight ${containerClass} ${className}`}
    >
      {variant === 'pill' && <span className="italic font-display">thinking</span>}
      <span aria-hidden="true" className="inline-flex items-center gap-[2px]">
        {[0, 1, 2].map((idx) => (
          <span
            key={idx}
            className={`inline-block h-1 w-1 rounded-full ${dotClass} ${
              reducedMotion ? 'opacity-85' : 'animate-bot-thinking-dot'
            }`}
            style={reducedMotion ? undefined : { animationDelay: `${idx * 180}ms` }}
          />
        ))}
      </span>
    </span>
  );
}
