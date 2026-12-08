'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  isLobbyPhase,
  isSeated,
  isWatcher,
  type DevAction,
  type GamePhase,
  type PlayerPublicState,
  type SanitizedGameState,
} from '@trickit/shared';
import { useToast } from '@/lib/app-providers';
import { useGame } from '@/lib/game-store';
import { useServerReachability } from '@/lib/server-reachability';
import { useTurnNudge } from '@/lib/turn-nudge';
import {
  AmbientFireflies,
  RealmBackdrop,
  type RealmEnvironment,
} from '@/components/FantasyAtmosphere';
import { FirstGameGuide } from '@/components/FirstGameGuide';
import { VesperCompanion } from '@/components/VesperCompanion';
import { WakingRealmNotice } from '@/components/WakingRealmNotice';
import { CluePanel } from './CluePanel';
import { GameResultsPanel } from './GameResultsPanel';
import { LobbyPanel } from './LobbyPanel';
import { MobileDrawer, type MobileDrawerTab } from './MobileDrawer';
import { MobilePlayerStrip } from './MobilePlayerStrip';
import { RoomHeader } from './RoomHeader';
import { RoomSidebar } from './RoomSidebar';
import { RoundResultsPanel } from './RoundResultsPanel';
import { StorytellerPeekPanel } from './StorytellerPeekPanel';
import { SubmissionPanel } from './SubmissionPanel';
import { VotePanel } from './VotePanel';
import { useLiveRoundTransition } from './useLiveRoundTransition';
import { useRoomActions } from './useRoomActions';
import { useRoundSelection } from './useRoundSelection';

// Phases that share one screen map to the same view so scroll-to-top only fires when the screen changes.
const PHASE_VIEW: Record<GamePhase, string> = {
  WAITING_FOR_PLAYERS: 'lobby',
  LOBBY: 'lobby',
  CLUE_SUBMISSION: 'clue',
  CARD_SUBMISSION: 'submission',
  CARD_REVEAL: 'voting',
  VOTING: 'voting',
  ROUND_RESULTS: 'results',
  GAME_RESULTS: 'game_results',
};

export interface ActiveRoomProps {
  gameState: SanitizedGameState;
  routeCode: string;
}

export function ActiveRoom({ gameState, routeCode }: ActiveRoomProps) {
  const router = useRouter();
  const pushToast = useToast();
  const { isSlowConnecting } = useServerReachability();
  const {
    chatMessages,
    leaveRoom,
    setReady,
    setWatcher,
    updateSettings,
    startGame,
    submitClue,
    submitCards,
    castVote,
    nextRound,
    playAgain,
    kickPlayer,
    addBot,
    removeBot,
    sendChat,
    devAction,
  } = useGame();

  useTurnNudge(gameState);

  const [mobileDrawer, setMobileDrawer] = useState<MobileDrawerTab>('none');
  const closeMobileDrawer = useCallback(() => setMobileDrawer('none'), []);

  const { actionBusy, seatBusy, runAction, runSeatAction, resetActionBusy } = useRoomActions();
  const {
    selectedCardIds,
    clueInput,
    setClueInput,
    selectedVoteId,
    selectVote,
    revealFlipped,
    toggleHandCard,
  } = useRoundSelection(gameState.phase, gameState.roundNumber, resetActionBusy);
  const liveRoundTransition = useLiveRoundTransition(gameState);

  useEffect(() => {
    setMobileDrawer('none');
  }, [routeCode]);

  const roomViewStage = PHASE_VIEW[gameState.phase];

  // Arriving from a scrolled homepage or changing screens in place would otherwise leave the room header under the sticky navbar.
  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
  }, [routeCode, roomViewStage, gameState.roundNumber]);

  const playerMap = useMemo(() => {
    const map = new Map<string, PlayerPublicState>();
    for (const p of gameState.players) map.set(p.id, p);
    return map;
  }, [gameState.players]);

  const myPlayer = playerMap.get(gameState.myPlayerId) ?? null;
  const hostPlayer = gameState.players.find((p) => p.isHost) ?? null;
  const storyteller = gameState.storytellerId
    ? playerMap.get(gameState.storytellerId) ?? null
    : null;
  const activePlayers = gameState.players.filter(isSeated);
  const watchers = gameState.players.filter(isWatcher);
  const isWatching = isWatcher(myPlayer);
  const isPlayerSeated = isSeated(myPlayer);
  const nonStorytellers = activePlayers.filter((p) => p.id !== gameState.storytellerId);

  const phase = gameState.phase;
  const isLobby = isLobbyPhase(phase);

  const hasMobileStickyBar =
    isPlayerSeated &&
    ((phase === 'CLUE_SUBMISSION' && gameState.isStoryteller) ||
      (phase === 'CARD_SUBMISSION' && !gameState.isStoryteller && !myPlayer?.hasSubmitted) ||
      (phase === 'VOTING' && !gameState.isStoryteller && !myPlayer?.hasVoted));

  const handGridClass =
    gameState.myHand.length === 7
      ? 'grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3.5 sm:gap-4'
      : 'grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-3.5 sm:gap-4';

  const realmEnvironment: RealmEnvironment = isLobby
    ? 'clearing'
    : phase === 'GAME_RESULTS'
      ? 'sanctuary'
      : 'tabletop';

  const handleCopyInvite = async () => {
    const url = typeof window !== 'undefined' ? window.location.href : '';
    try {
      await navigator.clipboard.writeText(url);
      pushToast('Invite link copied', 'success');
    } catch {
      pushToast(`Room code: ${routeCode}`, 'info');
    }
  };

  const handleLeave = async () => {
    await leaveRoom();
    router.push('/');
  };

  const handleSubmitClue = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (selectedCardIds.length !== 1 || !clueInput.trim()) return;
    void runAction(() => submitClue(selectedCardIds[0]!, clueInput.trim()));
  };

  const handleSubmitCards = () => {
    if (selectedCardIds.length !== gameState.requiredSubmissions) return;
    void runAction(() => submitCards(selectedCardIds));
  };

  const handleConfirmVote = () => {
    if (!selectedVoteId) return;
    void runAction(() => castVote(selectedVoteId));
  };

  const handleSendChat = useCallback(
    async (txt: string) => {
      await sendChat(txt);
    },
    [sendChat],
  );

  const handleDevAction = useCallback(
    (action: DevAction) => {
      void runAction(() => devAction(action));
    },
    [devAction, runAction],
  );

  const renderPhasePanel = () => {
    switch (roomViewStage) {
      case 'lobby':
        return (
          <LobbyPanel
            gameState={gameState}
            activePlayers={activePlayers}
            watchers={watchers}
            myPlayer={myPlayer}
            actionBusy={actionBusy}
            seatBusy={seatBusy}
            onCopyInvite={() => void handleCopyInvite()}
            onSetReady={(ready) => void setReady(ready)}
            onSetWatcher={(watching) => void runSeatAction(() => setWatcher(watching))}
            onStartGame={() => void runAction(startGame)}
            onAddBot={() => void runSeatAction(addBot)}
            onRemoveBot={(id) => void runSeatAction(() => removeBot(id))}
            onKickPlayer={(id) => void runSeatAction(() => kickPlayer(id))}
            onSaveSettings={updateSettings}
          />
        );
      case 'clue':
        return (
          <CluePanel
            gameState={gameState}
            storyteller={storyteller}
            myPlayer={myPlayer}
            handGridClass={handGridClass}
            selectedCardIds={selectedCardIds}
            clueInput={clueInput}
            onClueChange={setClueInput}
            onToggleCard={(cardId) => toggleHandCard(cardId, 1)}
            onSubmitClue={handleSubmitClue}
            actionBusy={actionBusy}
          />
        );
      case 'submission':
        return (
          <SubmissionPanel
            gameState={gameState}
            storyteller={storyteller}
            myPlayer={myPlayer}
            nonStorytellers={nonStorytellers}
            handGridClass={handGridClass}
            selectedCardIds={selectedCardIds}
            onToggleCard={(cardId) => toggleHandCard(cardId, gameState.requiredSubmissions)}
            onSubmitCards={handleSubmitCards}
            actionBusy={actionBusy}
          />
        );
      case 'voting':
        return (
          <VotePanel
            gameState={gameState}
            storyteller={storyteller}
            myPlayer={myPlayer}
            nonStorytellers={nonStorytellers}
            selectedVoteId={selectedVoteId}
            revealFlipped={revealFlipped}
            onSelectVote={selectVote}
            onConfirmVote={handleConfirmVote}
            actionBusy={actionBusy}
          />
        );
      case 'results':
        return (
          <RoundResultsPanel
            gameState={gameState}
            activePlayers={activePlayers}
            playerMap={playerMap}
            liveRoundTransition={liveRoundTransition}
            actionBusy={actionBusy}
            onNextRound={() => void runAction(nextRound)}
          />
        );
      case 'game_results':
        return (
          <GameResultsPanel
            gameState={gameState}
            activePlayers={activePlayers}
            playerMap={playerMap}
            hostPlayer={hostPlayer}
            liveRoundTransition={liveRoundTransition}
            actionBusy={actionBusy}
            onPlayAgain={() => void runAction(playAgain)}
            onLeave={() => void handleLeave()}
          />
        );
      default:
        return null;
    }
  };

  return (
    <div className="relative flex-1 flex flex-col overflow-x-hidden">
      <RealmBackdrop environment={realmEnvironment} fixed />
      {isPlayerSeated && <FirstGameGuide phase={phase} />}
      {(isLobby || phase === 'GAME_RESULTS') && (
        <AmbientFireflies count={isLobby ? 10 : 14} className="fixed" />
      )}

      <div
        className={`relative z-10 mx-auto w-full max-w-7xl px-3 sm:px-6 lg:px-8 py-4 sm:py-5 ${
          hasMobileStickyBar ? 'pb-32 md:pb-5' : 'pb-safe'
        } flex-1 flex flex-col gap-4 sm:gap-5`}
      >
        <RoomHeader
          gameState={gameState}
          activePlayerCount={activePlayers.length}
          watcherCount={watchers.length}
          isWatching={isWatching}
          chatCount={chatMessages.length}
          onCopyInvite={() => void handleCopyInvite()}
          onToggleScores={() => setMobileDrawer((d) => (d === 'scores' ? 'none' : 'scores'))}
          onToggleChat={() => setMobileDrawer((d) => (d === 'chat' ? 'none' : 'chat'))}
          onLeave={() => void handleLeave()}
          devActionBusy={actionBusy}
          onDevAction={handleDevAction}
        />

        {isSlowConnecting && (
          <WakingRealmNotice
            variant="panel"
            compact
            actionLabel="Reconnecting to your table…"
          />
        )}

        {!isLobby && phase !== 'GAME_RESULTS' && (
          <MobilePlayerStrip
            players={activePlayers}
            phase={phase}
            storytellerId={gameState.storytellerId}
          />
        )}

        <div className="grid gap-6 lg:grid-cols-12 items-start flex-1">
          <div className={`${isLobby ? 'lg:col-span-8' : 'lg:col-span-9'} min-w-0`}>
            <VesperCompanion gameState={gameState} />
            <div className="mt-4">{renderPhasePanel()}</div>
          </div>

          <RoomSidebar
            gameState={gameState}
            activePlayers={activePlayers}
            isWatching={isWatching}
            chatMessages={chatMessages}
            liveRoundTransition={liveRoundTransition}
            onSendChat={handleSendChat}
          />
        </div>

        <MobileDrawer
          tab={mobileDrawer}
          onClose={closeMobileDrawer}
          gameState={gameState}
          activePlayers={activePlayers}
          chatMessages={chatMessages}
          onSendChat={handleSendChat}
        />
      </div>

      {gameState.isDev && <StorytellerPeekPanel gameState={gameState} />}
    </div>
  );
}
