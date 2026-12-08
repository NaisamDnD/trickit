'use client';

import React from 'react';
import {
  isLobbyPhase,
  isResultsPhase,
  type ChatMessage,
  type PlayerPublicState,
  type SanitizedGameState,
} from '@trickit/shared';
import type { LiveRoundTransition } from '@/lib/round-transition';
import { ScoreboardPanel } from '@/components/ScoreboardPanel';
import { RoomChatPanel } from '@/components/RoomChatPanel';

export interface RoomSidebarProps {
  gameState: SanitizedGameState;
  activePlayers: PlayerPublicState[];
  isWatching: boolean;
  chatMessages: ChatMessage[];
  liveRoundTransition: LiveRoundTransition | null;
  onSendChat: (text: string) => Promise<void>;
}

export function RoomSidebar({
  gameState,
  activePlayers,
  isWatching,
  chatMessages,
  liveRoundTransition,
  onSendChat,
}: RoomSidebarProps) {
  const isLobby = isLobbyPhase(gameState.phase);
  const inResults = isResultsPhase(gameState.phase);
  const showBoard = !isLobby && !inResults;

  return (
    <aside
      className={`${isWatching && showBoard ? 'flex' : 'hidden lg:flex'} flex-col gap-5 ${
        isLobby ? 'lg:col-span-4' : 'lg:col-span-3'
      }`}
    >
      {showBoard && (
        <ScoreboardPanel
          players={activePlayers}
          myPlayerId={gameState.myPlayerId}
          storytellerId={gameState.storytellerId}
          winningScore={gameState.settings.winningScore}
          lastRoundSummary={gameState.lastRoundSummary}
          roundHistory={gameState.roundHistory}
          phase={gameState.phase}
          winnerIds={gameState.winnerIds}
          teams={gameState.teams}
          playSounds={false}
          disableAnimation={false}
          liveRoundTransition={liveRoundTransition}
        />
      )}
      <div className={isWatching && showBoard ? 'hidden lg:block' : undefined}>
        <RoomChatPanel
          messages={chatMessages}
          myPlayerId={gameState.myPlayerId}
          onSend={onSendChat}
        />
      </div>
    </aside>
  );
}
