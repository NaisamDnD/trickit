'use client';

import React, { useEffect, useState } from 'react';
import type { SanitizedGameState } from '@trickit/shared';
import { getCardImageSources } from '@/lib/card-fallback';
import { isStorytellerPeekToggleKey, shouldShowStorytellerPeek } from '@/lib/dev';
import { TEST_IDS } from '@/lib/test-ids';

export interface StorytellerPeekPanelProps {
  gameState: SanitizedGameState;
}

export function StorytellerPeekPanel({ gameState }: StorytellerPeekPanelProps) {
  const [hidden, setHidden] = useState(false);
  const [fallbackStage, setFallbackStage] = useState<'primary' | 'local' | 'failed'>('primary');

  const cardId = gameState.storytellerCardId;

  useEffect(() => {
    setFallbackStage('primary');
  }, [cardId]);

  useEffect(() => {
    if (!gameState.isDev) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (!isStorytellerPeekToggleKey(event)) return;
      event.preventDefault();
      setHidden((prev) => !prev);
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [gameState.isDev]);

  if (!shouldShowStorytellerPeek(gameState, hidden) || !cardId) {
    return null;
  }

  const sources = getCardImageSources(cardId);
  const src = fallbackStage === 'local' ? sources.localThumbnailUrl : sources.thumbnailUrl;

  const handleImageError = () => {
    if (fallbackStage === 'primary' && sources.hasDistinctLocalFallback) {
      setFallbackStage('local');
    } else {
      setFallbackStage('failed');
    }
  };

  return (
    <aside
      aria-label="Storyteller's card"
      data-testid={TEST_IDS.devStorytellerPeek}
      className="pointer-events-none fixed bottom-4 right-4 z-40 select-none rounded-xl border border-gold-light/55 bg-midnight-deep/92 p-2 shadow-[0_14px_34px_rgba(6,12,18,0.72)] backdrop-blur-xs"
    >
      <p className="mb-1.5 text-center font-fantasy text-[10px] font-bold uppercase tracking-[0.12em] text-gold-bright">
        Storyteller&apos;s card
      </p>
      <div className="aspect-[2/3] w-24 sm:w-28 overflow-hidden rounded-lg bg-forest-deep ring-1 ring-inset ring-parchment-light/20">
        {fallbackStage === 'failed' ? (
          <div className="flex h-full w-full items-center justify-center p-2 text-center font-code text-[10px] text-gold-bright">
            {cardId}
          </div>
        ) : (
          <img
            src={src}
            alt="Storyteller's card"
            decoding="async"
            draggable={false}
            onError={handleImageError}
            className="h-full w-full object-cover"
          />
        )}
      </div>
    </aside>
  );
}
