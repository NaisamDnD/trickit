'use client';

import React, { useEffect, useState } from 'react';
import { Clock, Copy, Eye, Feather, Layers, LogOut, Trophy, Users } from 'lucide-react';
import { isLobbyPhase, type DevAction, type SanitizedGameState } from '@trickit/shared';
import { TEST_IDS } from '@/lib/test-ids';
import { RoomCodeBadge } from '@/components/ui';
import { DevRoomMenu } from './DevRoomMenu';

function useCountdown(deadlineAt: number | null): number | null {
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);

  useEffect(() => {
    if (!deadlineAt) {
      setSecondsLeft(null);
      return;
    }
    const update = () => {
      const diff = Math.max(0, Math.ceil((deadlineAt - Date.now()) / 1000));
      setSecondsLeft(diff);
    };
    update();
    const id = setInterval(update, 500);
    return () => clearInterval(id);
  }, [deadlineAt]);

  return secondsLeft;
}

export interface RoomHeaderProps {
  gameState: SanitizedGameState;
  activePlayerCount: number;
  watcherCount: number;
  isWatching: boolean;
  chatCount: number;
  onCopyInvite: () => void;
  onToggleScores: () => void;
  onToggleChat: () => void;
  onLeave: () => void;
  devActionBusy: boolean;
  onDevAction: (action: DevAction) => void;
}

export function RoomHeader({
  gameState,
  activePlayerCount,
  watcherCount,
  isWatching,
  chatCount,
  onCopyInvite,
  onToggleScores,
  onToggleChat,
  onLeave,
  devActionBusy,
  onDevAction,
}: RoomHeaderProps) {
  const isLobby = isLobbyPhase(gameState.phase);
  const secondsLeft = useCountdown(gameState.phaseDeadlineAt ?? null);

  return (
    <header className="surface-midnight relative z-30 flex flex-wrap items-center justify-between gap-3 rounded-2xl px-3.5 sm:px-5 py-3">
      <div className="flex flex-wrap items-center gap-3 min-w-0">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="font-fantasy text-base sm:text-lg font-bold text-cream truncate max-w-[180px] sm:max-w-xs">
              {gameState.settings.roomName}
            </h1>
            <RoomCodeBadge code={gameState.roomCode} tone="forest" />
            {isWatching && (
              <span
                data-testid={TEST_IDS.watchingBadge}
                className="inline-flex items-center gap-1 rounded-full border border-gold-light/65 bg-midnight-blue/90 px-2.5 py-0.5 font-fantasy text-[10px] font-bold uppercase tracking-[0.14em] text-gold-bright"
              >
                <Eye className="h-3 w-3" />
                Watching
              </span>
            )}
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-medium text-moonlight">
            <span className="inline-flex items-center gap-1">
              <Users className="h-3.5 w-3.5 text-gold-bright" />
              {activePlayerCount}/{gameState.settings.maxPlayers}
            </span>
            {watcherCount > 0 && (
              <span
                data-testid={TEST_IDS.watcherCount}
                className="inline-flex items-center gap-1"
              >
                <Eye className="h-3.5 w-3.5 text-gold-bright" />
                {watcherCount} watching
              </span>
            )}
            {!isLobby && (
              <>
                <span className="font-fantasy font-semibold tracking-wide text-gold-bright">
                  Chapter {gameState.roundNumber}
                </span>
                <span className="inline-flex items-center gap-1">
                  <Layers className="h-3.5 w-3.5 text-gold-bright" />
                  {gameState.deckRemaining} cards left
                </span>
              </>
            )}
            {secondsLeft !== null && !isLobby && gameState.phase !== 'GAME_RESULTS' && (
              <span
                className={`inline-flex items-center gap-1 font-code font-bold ${
                  secondsLeft <= 15 ? 'text-[#F3A59E] animate-pulse' : 'text-cream'
                }`}
              >
                <Clock className="h-3.5 w-3.5" />
                {secondsLeft}s
              </span>
            )}
          </div>
        </div>
      </div>

      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={onCopyInvite}
          aria-label="Copy Invite"
          className="realm-pill-btn inline-flex min-h-[44px] min-w-[44px] sm:min-h-[40px] sm:min-w-0 items-center justify-center gap-1.5 rounded-full px-3 sm:px-3.5 py-2 text-xs font-bold cursor-pointer"
        >
          <Copy className="h-4 w-4 sm:h-3.5 sm:w-3.5 text-gold-bright" />
          <span className="hidden sm:inline">Copy Invite</span>
        </button>

        {!isLobby && (
          <button
            type="button"
            onClick={onToggleScores}
            className="lg:hidden realm-pill-btn inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1 rounded-full px-3 py-2 text-xs font-bold cursor-pointer"
            aria-label="Toggle scoreboard"
          >
            <Trophy className="h-4 w-4 text-gold-bright" />
          </button>
        )}

        <button
          type="button"
          onClick={onToggleChat}
          className="lg:hidden realm-pill-btn relative inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1 rounded-full px-3 py-2 text-xs font-bold cursor-pointer"
          aria-label="Toggle chat"
        >
          <Feather className="h-4 w-4 text-gold-bright" />
          {chatCount > 0 && (
            <span className="font-code text-[10px] font-bold text-gold-bright">{chatCount}</span>
          )}
        </button>

        {gameState.isDev && (
          <DevRoomMenu gameState={gameState} busy={devActionBusy} onAction={onDevAction} />
        )}

        <button
          type="button"
          onClick={onLeave}
          aria-label="Leave"
          className="inline-flex min-h-[44px] min-w-[44px] sm:min-h-[40px] sm:min-w-0 items-center justify-center gap-1.5 rounded-full border border-gold/35 bg-forest-deep/85 px-3 sm:px-3.5 py-2 text-xs font-bold text-moonlight hover:border-burgundy hover:text-cream transition cursor-pointer"
        >
          <LogOut className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
          <span className="hidden sm:inline">Leave</span>
        </button>
      </div>
    </header>
  );
}
