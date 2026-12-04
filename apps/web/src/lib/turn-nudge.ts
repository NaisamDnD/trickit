'use client';

import { useCallback, useEffect, useRef } from 'react';
import { MIN_PLAYERS, type SanitizedGameState } from '@lick-it/shared';
import { playSound } from './sound';

export const TURN_NUDGE_TITLE = '✦ Your turn — LICK IT';
export const TURN_NUDGE_INTERVAL_MS = 1200;

/**
 * Pure predicate: determines whether the local player currently has a turn action to take.
 *
 * Actionable turns:
 * - Storyteller during CLUE_SUBMISSION
 * - Active non-storyteller during CARD_SUBMISSION who hasn't submitted yet
 * - Active non-storyteller during VOTING who hasn't voted yet
 * - Host during LOBBY once enough active players (>= MIN_PLAYERS) have gathered to start
 * - Host during ROUND_RESULTS to advance to the next chapter
 */
export function isMyTurnToAct(gameState: SanitizedGameState | null | undefined): boolean {
  if (!gameState) return false;

  const myPlayer = gameState.players.find((p) => p.id === gameState.myPlayerId);
  const isSpectator = Boolean(myPlayer?.isSpectator);
  const isStoryteller =
    gameState.isStoryteller ||
    (gameState.storytellerId !== null && gameState.storytellerId === gameState.myPlayerId);

  switch (gameState.phase) {
    case 'LOBBY': {
      if (!gameState.isHost) return false;
      const activePlayerCount = gameState.players.filter((p) => !p.isSpectator).length;
      return activePlayerCount >= MIN_PLAYERS;
    }

    case 'CLUE_SUBMISSION': {
      return isStoryteller && !isSpectator;
    }

    case 'CARD_SUBMISSION': {
      if (isStoryteller || isSpectator) return false;
      const hasSubmitted =
        Boolean(myPlayer?.hasSubmitted) || gameState.mySubmittedCardIds.length > 0;
      return !hasSubmitted;
    }

    case 'VOTING': {
      if (isStoryteller || isSpectator) return false;
      const hasVoted = Boolean(myPlayer?.hasVoted) || gameState.myVotedSubmissionId !== null;
      return !hasVoted;
    }

    case 'ROUND_RESULTS': {
      return gameState.isHost;
    }

    default:
      return false;
  }
}

/**
 * Human-readable prompt describing the local player's current turn action.
 * Used for optional browser notifications when permission is already granted.
 */
export function getTurnNudgeBody(gameState: SanitizedGameState | null | undefined): string {
  if (!gameState) return 'It is your turn in LICK IT.';

  switch (gameState.phase) {
    case 'LOBBY':
      return 'Enough players have gathered — you can start the game.';
    case 'CLUE_SUBMISSION':
      return 'You are the Storyteller — pick a card and whisper a clue.';
    case 'CARD_SUBMISSION':
      return gameState.requiredSubmissions > 1
        ? `Pick ${gameState.requiredSubmissions} decoy cards matching the clue.`
        : 'Pick a decoy card matching the clue.';
    case 'VOTING':
      return 'All cards are revealed — cast your vote.';
    case 'ROUND_RESULTS':
      return 'Round complete — turn the page when ready.';
    default:
      return 'It is your turn in LICK IT.';
  }
}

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

  // Stop flashing as soon as the user returns to the tab.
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
          const notification = new window.Notification('Your turn — LICK IT', {
            body,
            tag: 'lickit-turn-nudge',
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

  // Always clean up intervals, title, and notifications on unmount.
  useEffect(() => {
    return () => {
      prevIsMyTurnRef.current = false;
      stopNudge();
    };
  }, [stopNudge]);

  return { isMyTurn };
}
