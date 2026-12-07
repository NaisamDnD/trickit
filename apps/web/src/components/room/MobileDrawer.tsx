'use client';

import React from 'react';
import { X } from 'lucide-react';
import {
  isLobbyPhase,
  type ChatMessage,
  type PlayerPublicState,
  type SanitizedGameState,
} from '@trickit/shared';
import { ScoreboardPanel } from '@/components/ScoreboardPanel';
import { RoomChatPanel } from '@/components/RoomChatPanel';
import { Modal } from '@/components/ui';

export type MobileDrawerTab = 'none' | 'scores' | 'chat';

export interface MobileDrawerProps {
  tab: MobileDrawerTab;
  onClose: () => void;
  gameState: SanitizedGameState;
  activePlayers: PlayerPublicState[];
  chatMessages: ChatMessage[];
  onSendChat: (text: string) => Promise<void>;
}

export function MobileDrawer({
  tab,
  onClose,
  gameState,
  activePlayers,
  chatMessages,
  onSendChat,
}: MobileDrawerProps) {
  const isLobby = isLobbyPhase(gameState.phase);
  const showScores = tab === 'scores' && !isLobby;

  return (
    <Modal
      open={tab !== 'none'}
      onClose={onClose}
      placement="bottom"
      ariaLabelledBy="mobile-drawer-title"
      backdropClassName="bg-night-scrim/80 lg:hidden"
      panelClassName="w-full max-h-[84vh] overflow-y-auto rounded-t-3xl border-t border-gold-light/55 bg-midnight-deep p-4 pb-safe shadow-2xl"
    >
      <div className="flex items-center justify-between mb-3 px-1">
        <span
          id="mobile-drawer-title"
          className="font-fantasy text-base font-bold text-parchment-light"
        >
          {showScores ? 'Lantern Trail' : 'Table Whispers'}
        </span>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close drawer"
          className="flex h-11 w-11 items-center justify-center rounded-full border border-gold-light/50 bg-night text-parchment-light cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold-bright"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {showScores ? (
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
          disableAnimation
        />
      ) : (
        <RoomChatPanel
          messages={chatMessages}
          myPlayerId={gameState.myPlayerId}
          onSend={onSendChat}
        />
      )}
    </Modal>
  );
}
