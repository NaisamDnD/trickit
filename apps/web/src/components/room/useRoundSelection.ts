'use client';

import { useCallback, useEffect, useState } from 'react';
import type { GamePhase } from '@trickit/shared';
import { playSound } from '@/lib/sound';

export function useRoundSelection(
  phase: GamePhase,
  roundNumber: number,
  onPhaseReset?: () => void,
) {
  const [selectedCardIds, setSelectedCardIds] = useState<string[]>([]);
  const [clueInput, setClueInput] = useState('');
  const [selectedVoteId, setSelectedVoteId] = useState<string | null>(null);
  const [revealFlipped, setRevealFlipped] = useState(false);

  useEffect(() => {
    setSelectedCardIds([]);
    setClueInput('');
    setSelectedVoteId(null);
    onPhaseReset?.();

    if (phase === 'CARD_REVEAL') {
      setRevealFlipped(false);
      const t = setTimeout(() => setRevealFlipped(true), 240);
      return () => clearTimeout(t);
    }
    setRevealFlipped(true);
  }, [phase, roundNumber, onPhaseReset]);

  const toggleHandCard = useCallback((cardId: string, maxSelect: number) => {
    playSound('cardSelect');
    setSelectedCardIds((prev) => {
      if (prev.includes(cardId)) {
        return prev.filter((id) => id !== cardId);
      }
      if (maxSelect === 1) {
        return [cardId];
      }
      if (prev.length >= maxSelect) {
        return [...prev.slice(1), cardId];
      }
      return [...prev, cardId];
    });
  }, []);

  const selectVote = useCallback((submissionId: string) => {
    playSound('cardSelect');
    setSelectedVoteId(submissionId);
  }, []);

  return {
    selectedCardIds,
    clueInput,
    setClueInput,
    selectedVoteId,
    selectVote,
    revealFlipped,
    toggleHandCard,
  };
}
