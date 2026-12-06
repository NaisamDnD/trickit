'use client';

import { useEffect, useRef } from 'react';
import { isLobbyPhase, type SanitizedGameState } from '@trickit/shared';
import { loadCardManifest, preloadCards } from './cards';
import { playSound } from './sound';

/**
 * Table sounds on phase changes / arrivals and card artwork preloading for the current room state.
 * The first state of a room session is the baseline: creating or joining plays its own sound.
 */
export function useTableEffects(gameState: SanitizedGameState | null): void {
  const prevRef = useRef<SanitizedGameState | null>(null);

  const hasActiveRoom = gameState !== null;
  useEffect(() => {
    if (hasActiveRoom) {
      void loadCardManifest().catch(() => {});
    }
  }, [hasActiveRoom]);

  useEffect(() => {
    const prev = prevRef.current?.roomCode === gameState?.roomCode ? prevRef.current : null;
    prevRef.current = gameState;
    if (!gameState) return;

    if (prev && prev.phase !== gameState.phase) {
      if (gameState.phase === 'CARD_REVEAL') {
        playSound('cardReveal');
      } else if (gameState.phase === 'ROUND_RESULTS') {
        const myBreakdown = gameState.lastRoundSummary?.scoreBreakdowns.find(
          (b) => b.playerId === gameState.myPlayerId,
        );
        playSound(myBreakdown && myBreakdown.totalDelta >= 3 ? 'correctGuess' : 'roundComplete');
      } else if (gameState.phase === 'GAME_RESULTS') {
        playSound('gameVictory');
      }
    }

    if (
      prev &&
      isLobbyPhase(gameState.phase) &&
      gameState.players.length > prev.players.length
    ) {
      playSound('playerJoin');
    }

    if (gameState.myHand.length > 0) {
      preloadCards(gameState.myHand, 'thumbnail');
    }
    if (gameState.revealedSubmissions.length > 0) {
      preloadCards(
        gameState.revealedSubmissions.map((s) => s.cardId),
        'thumbnail',
      );
    }
  }, [gameState]);
}
