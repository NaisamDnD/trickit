'use client';

import React from 'react';
import type { GamePhase, PlayerPublicState } from '@trickit/shared';
import { isBotThinking } from '@/lib/bot-thinking';
import { PlayerChip } from '@/components/ui';

export interface MobilePlayerStripProps {
  players: PlayerPublicState[];
  phase: GamePhase;
  storytellerId: string | null;
}

export function MobilePlayerStrip({
  players,
  phase,
  storytellerId,
}: MobilePlayerStripProps) {
  return (
    <div className="flex lg:hidden items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
      {players.map((p) => {
        const isSt = p.id === storytellerId;
        const thinking = isBotThinking(p, phase, storytellerId);
        const done =
          phase === 'CARD_SUBMISSION'
            ? !isSt && p.hasSubmitted
            : phase === 'VOTING'
              ? !isSt && p.hasVoted
              : false;

        return (
          <PlayerChip
            key={p.id}
            player={p}
            variant="strip"
            isStoryteller={isSt}
            thinking={thinking}
            done={done}
            doneTitle={phase === 'VOTING' ? 'Voted' : 'Submitted'}
          />
        );
      })}
    </div>
  );
}
