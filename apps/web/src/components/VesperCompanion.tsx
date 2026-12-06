'use client';

import { useEffect, useReducer, useRef, useState } from 'react';
import { AnimatePresence, m } from 'framer-motion';
import { X } from 'lucide-react';
import type { SanitizedGameState } from '@trickit/shared';
import { useReducedMotion } from '@/lib/app-providers';
import { playVesperVoice, stopVesperVoice } from '@/lib/sound';
import {
  INITIAL_VESPER_STATE,
  VESPER_ART,
  VESPER_ART_SIZE,
  VESPER_DOZE_AFTER_MS,
  VESPER_PRELOAD,
  VESPER_REACTIONS,
  detectVesperEvent,
  vesperArt,
  vesperEntrance,
  vesperReducer,
  vesperVoiceSrc,
  type VesperExpression,
} from '@/lib/vesper';

function useVesper(gameState: SanitizedGameState | null) {
  const [state, dispatch] = useReducer(vesperReducer, INITIAL_VESPER_STATE);
  const prevRef = useRef<SanitizedGameState | null>(null);

  useEffect(() => {
    const prev = prevRef.current;
    prevRef.current = gameState;
    if (!gameState) return;
    const event = detectVesperEvent(prev, gameState);
    if (event) dispatch({ type: 'event', event, now: Date.now() });
  }, [gameState]);

  useEffect(() => {
    if (state.event) playVesperVoice(vesperVoiceSrc(state.event, state.line));
  }, [state.key, state.event, state.line]);

  useEffect(() => stopVesperVoice, []);

  useEffect(() => {
    if (!state.event) return;
    const key = state.key;
    const timer = setTimeout(() => dispatch({ type: 'expire', key }), VESPER_REACTIONS[state.event].durationMs);
    return () => clearTimeout(timer);
  }, [state.key, state.event]);

  const resting = state.expression === 'idle' && !state.message;
  useEffect(() => {
    if (!resting) return;
    const timer = setTimeout(() => dispatch({ type: 'doze' }), VESPER_DOZE_AFTER_MS);
    return () => clearTimeout(timer);
  }, [resting, state.key]);

  const dismiss = () => {
    stopVesperVoice();
    dispatch({ type: 'dismiss' });
  };
  return { state, dismiss };
}

function useArtFallback() {
  const [failed, setFailed] = useState<ReadonlySet<VesperExpression>>(() => new Set());
  useEffect(() => {
    for (const expression of VESPER_PRELOAD) {
      const img = new window.Image();
      img.decoding = 'async';
      img.src = VESPER_ART[expression].src;
    }
  }, []);
  const markFailed = (expression: VesperExpression) =>
    setFailed((prev) => (prev.has(expression) ? prev : new Set(prev).add(expression)));
  return { failed, markFailed };
}

/** Passive game companion: reacts to real room-state transitions, never blocks controls. */
export function VesperCompanion({ gameState }: { gameState: SanitizedGameState | null }) {
  const reducedMotion = useReducedMotion();
  const { state, dismiss } = useVesper(gameState);
  const { failed, markFailed } = useArtFallback();
  const art = vesperArt(state.expression, failed);

  const portrait = (
    <div
      className="relative w-14 shrink-0 sm:w-16 lg:w-20"
      style={{ aspectRatio: `${VESPER_ART_SIZE.width} / ${VESPER_ART_SIZE.height}` }}
    >
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute inset-[15%] rounded-full ${reducedMotion ? 'opacity-60' : 'animate-lantern-glow'}`}
        style={{ background: 'radial-gradient(circle, rgba(255,224,138,0.45) 0%, rgba(235,178,86,0.15) 50%, transparent 72%)' }}
      />
      <m.div
        className="absolute inset-0"
        animate={reducedMotion ? undefined : { y: [0, -3, 0], scale: [1, 1.012, 1] }}
        transition={{ duration: 5.6, repeat: Infinity, ease: 'easeInOut' }}
      >
        <AnimatePresence mode="popLayout" initial={false}>
          {art && (
          <m.img
            key={art.src}
            src={art.src}
            alt={art.alt}
            width={VESPER_ART_SIZE.width}
            height={VESPER_ART_SIZE.height}
            decoding="async"
            draggable={false}
            onError={() => markFailed(art === VESPER_ART.idle ? 'idle' : state.expression)}
            className="absolute inset-0 h-full w-full select-none object-contain drop-shadow-[0_10px_18px_rgba(4,10,14,0.6)]"
            {...vesperEntrance(state.expression, reducedMotion)}
            exit={{ opacity: 0 }}
          />
          )}
        </AnimatePresence>
      </m.div>
    </div>
  );

  const bubble = (
    <div className="relative min-w-0 max-w-md flex-1" aria-live="polite">
      <AnimatePresence mode="wait">
        {state.message && (
          <m.div
            key={state.key}
            initial={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: reducedMotion ? 0.1 : 0.3 }}
            className="surface-parchment relative rounded-2xl border border-[#B69A62]/80 py-2 pl-3 pr-8 shadow-[0_8px_20px_rgba(5,10,18,0.45)]"
          >
            <p className="font-display italic leading-snug text-[13px] sm:text-[14px] text-[#2E221A]">
              {state.message}
            </p>
            <button
              type="button"
              onClick={dismiss}
              aria-label="Dismiss Vesper's message"
              className="absolute right-1.5 top-1.5 rounded-full p-1 text-[#5F4D3E] hover:bg-[#B69A62]/20 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </m.div>
        )}
      </AnimatePresence>
    </div>
  );

  return (
    <section aria-label="Vesper, the Lantern-Keeper" className="flex items-center gap-3">
      {portrait}
      {bubble}
    </section>
  );
}
