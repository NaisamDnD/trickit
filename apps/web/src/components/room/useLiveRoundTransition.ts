'use client';

import { useEffect, useRef, useState } from 'react';
import type { SanitizedGameState } from '@trickit/shared';
import {
  createInitialRoundTransitionBaseline,
  stepRoundTransition,
  type LiveRoundTransition,
} from '@/lib/round-transition';

export function useLiveRoundTransition(
  gameState: SanitizedGameState,
): LiveRoundTransition | null {
  const baselineRef = useRef(createInitialRoundTransitionBaseline());
  const [liveRoundTransition, setLiveRoundTransition] = useState<LiveRoundTransition | null>(null);

  useEffect(() => {
    const { nextBaseline, transition } = stepRoundTransition(baselineRef.current, gameState);
    baselineRef.current = nextBaseline;
    if (transition !== 'unchanged') {
      setLiveRoundTransition(transition);
    }
  }, [gameState]);

  return liveRoundTransition;
}
