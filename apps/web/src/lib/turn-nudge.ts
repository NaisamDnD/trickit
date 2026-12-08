'use client';

import { useCallback, useEffect, useRef } from 'react';
import type { SanitizedGameState } from '@trickit/shared';
import { triggerHaptic } from './haptics';
import { playSound } from './sound';
import { getTurnNudgeBody, isMyTurnToAct } from './turn';

const TURN_NUDGE_TITLE = '✦ Your turn — Trick It';
const TURN_NUDGE_INTERVAL_MS = 1200;

/**
 * Nudges the player when it becomes their turn while the browser tab is hidden:
 * - Plays the gentle 'yourTurn' chime (respecting mute/volume settings).
 * - Flashes `document.title` between the exact original title and `TURN_NUDGE_TITLE`
 *   every ~1.2s until the tab becomes visible, the turn ends, or the hook unmounts.
 * - Shows a browser Notification only if permission is ALREADY 'granted' (never prompts).
 */
export function useTurnNudge(gameState: SanitizedGameState | null | undefined): {
  isMyTurn: boolean;
} {
  const isMyTurn = isMyTurnToAct(gameState);

  const prevIsMyTurnRef = useRef<boolean>(false);
  const originalTitleRef = useRef<string | null>(null);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const showingNudgeTitleRef = useRef<boolean>(false);
  const notificationRef = useRef<Notification | null>(null);

  const stopNudge = useCallback(() => {
    if (intervalRef.current !== null) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
    showingNudgeTitleRef.current = false;

    if (originalTitleRef.current !== null && typeof document !== 'undefined') {
      document.title = originalTitleRef.current;
      originalTitleRef.current = null;
    }

    if (notificationRef.current) {
      try {
        notificationRef.current.close();
      } catch {
        // Ignore browser notification close errors
      }
      notificationRef.current = null;
    }
  }, []);

  const startTitleFlash = useCallback(() => {
    if (typeof document === 'undefined') return;

    // Never stack intervals; preserve the already-captured original title if active.
    if (intervalRef.current !== null) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }

    if (originalTitleRef.current === null) {
      originalTitleRef.current = document.title;
    }

    showingNudgeTitleRef.current = true;
    document.title = TURN_NUDGE_TITLE;

    intervalRef.current = setInterval(() => {
      if (typeof document === 'undefined') return;
      if (document.visibilityState === 'visible') {
        stopNudge();
        return;
      }
      showingNudgeTitleRef.current = !showingNudgeTitleRef.current;
      document.title = showingNudgeTitleRef.current
        ? TURN_NUDGE_TITLE
        : (originalTitleRef.current ?? document.title);
    }, TURN_NUDGE_INTERVAL_MS);
  }, [stopNudge]);

  useEffect(() => {
    if (typeof document === 'undefined') return;

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        stopNudge();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [stopNudge]);

  // Trigger nudge only on false -> true transition while tab is hidden;
  // stop immediately when the turn ends.
  useEffect(() => {
    const wasMyTurn = prevIsMyTurnRef.current;
    prevIsMyTurnRef.current = isMyTurn;

    if (!isMyTurn) {
      stopNudge();
      return;
    }

    if (!wasMyTurn && isMyTurn) {
      if (typeof document === 'undefined' || document.visibilityState !== 'hidden') {
        // Browsers only allow vibration while the page is visible, so the buzz happens here.
        triggerHaptic('yourTurn');
        return;
      }

      playSound('yourTurn');
      startTitleFlash();

      if (
        typeof window !== 'undefined' &&
        'Notification' in window &&
        window.Notification.permission === 'granted'
      ) {
        try {
          if (notificationRef.current) {
            notificationRef.current.close();
          }
          const body = getTurnNudgeBody(gameState);
          const notification = new window.Notification('Your turn — Trick It', {
            body,
            tag: 'trickit-turn-nudge',
            silent: true,
          });
          notification.onclick = () => {
            window.focus();
            notification.close();
          };
          notificationRef.current = notification;
        } catch {
          // Some mobile browsers disallow `new Notification()` outside a service worker
        }
      }
    }
  }, [isMyTurn, gameState, startTitleFlash, stopNudge]);

  useEffect(() => {
    return () => {
      prevIsMyTurnRef.current = false;
      stopNudge();
    };
  }, [stopNudge]);

  return { isMyTurn };
}
