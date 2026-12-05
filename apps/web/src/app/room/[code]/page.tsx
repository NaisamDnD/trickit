'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { m } from 'framer-motion';
import {
  ArrowRight,
  BookOpen,
  Bot,
  Check,
  Clock,
  Copy,
  Crown,
  Feather,
  Globe,
  Layers,
  Lock,
  LogOut,
  Play,
  RotateCcw,
  Settings2,
  Share2,
  Sparkles,
  Trophy,
  UserMinus,
  Users,
  Vote,
  X,
} from 'lucide-react';
import {
  AVATAR_PRESETS,
  BOT_DIFFICULTIES,
  CLUE_MAX_LENGTH,
  DEFAULT_AVATAR_ID,
  DEFAULT_ROOM_SETTINGS,
  DISPLAY_NAME_MAX_LENGTH,
  MAX_PLAYERS,
  MIN_PLAYERS,
  ROOM_NAME_MAX_LENGTH,
  SETTINGS_LIMITS,
  isLobbyPhase,
  isResultsPhase,
  type BotDifficulty,
  type GamePhase,
  type PlayerPublicState,
  type RoomVisibility,
} from '@lick-it/shared';
import { useToast } from '@/lib/app-providers';
import { useGame } from '@/lib/game-store';
import { useServerReachability } from '@/lib/server-reachability';
import { useDialogFocus } from '@/lib/use-dialog-focus';
import {
  resolveRoomGoneFromError,
  type RoomTerminalState,
} from '@/lib/room-terminal';
import { AvatarBadge } from '@/components/AvatarBadge';
import { CardTile } from '@/components/CardTile';
import { ScoreboardPanel } from '@/components/ScoreboardPanel';
import type { LiveRoundTransition } from '@/components/board/LanternTrailBoard';
import { RoomChatPanel } from '@/components/RoomChatPanel';
import { LoadingScreen } from '@/components/LoadingScreen';
import {
  ChapterDivider,
  MidnightPanel,
  PageTurnShell,
  ParchmentSheet,
  WaxSealBadge,
} from '@/components/StorybookOrnaments';
import {
  AmbientFireflies,
  RealmBackdrop,
  type RealmEnvironment,
} from '@/components/FantasyAtmosphere';
import { playSound } from '@/lib/sound';
import { useTurnNudge } from '@/lib/turn-nudge';
import { isBotThinking } from '@/lib/bot-thinking';
import { FirstGameGuide } from '@/components/FirstGameGuide';
import { BotThinkingBadge } from '@/components/BotThinkingBadge';
import { StorySoFarRecap } from '@/components/StorySoFarRecap';
import { WakingRealmNotice } from '@/components/WakingRealmNotice';
import { shareOrDownloadGameResults } from '@/lib/share-results';

// Phases that share one screen map to the same view, so the page only scrolls to top when the screen actually changes.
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

// The host form offers a coarser slice of SETTINGS_LIMITS; clamping keeps it inside what the server accepts.
const WINNING_SCORE_SLIDER = {
  min: Math.max(10, SETTINGS_LIMITS.winningScore.min),
  max: Math.min(60, SETTINGS_LIMITS.winningScore.max),
  step: 5,
};
const TURN_TIMER_SLIDER = {
  min: Math.max(30, SETTINGS_LIMITS.turnTimeoutSeconds.min),
  max: Math.min(180, SETTINGS_LIMITS.turnTimeoutSeconds.max),
  step: 15,
};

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

export default function RoomPage() {
  const params = useParams<{ code: string }>();
  const router = useRouter();
  const routeCode = String(params?.code ?? '').trim().toUpperCase();
  const pushToast = useToast();
  const { isSlowConnecting } = useServerReachability();

  const {
    connectionStatus,
    gameState,
    chatMessages,
    identity,
    identityLoaded,
    roomTerminalState,
    clearRoomTerminalState,
    takeOverRoom,
    updateIdentity,
    joinRoom,
    leaveRoom,
    setReady,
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
  } = useGame();

  useTurnNudge(gameState?.roomCode === routeCode ? gameState : null);

  // Guest join state when arriving via invite link
  const [guestName, setGuestName] = useState('');
  const [guestAvatar, setGuestAvatar] = useState<string>(DEFAULT_AVATAR_ID);
  const [joining, setJoining] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);
  const [notFoundForCode, setNotFoundForCode] = useState<string | null>(null);
  const autoJoinAttemptedRef = useRef(false);

  // Gameplay local selections
  const [selectedCardIds, setSelectedCardIds] = useState<string[]>([]);
  const [clueInput, setClueInput] = useState('');
  const [selectedVoteId, setSelectedVoteId] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [botBusy, setBotBusy] = useState(false);
  const [sharingResults, setSharingResults] = useState(false);
  const [revealFlipped, setRevealFlipped] = useState(false);

  // Mobile drawers
  const [mobileDrawer, setMobileDrawer] = useState<'none' | 'scores' | 'chat'>('none');
  const mobileDrawerRef = useRef<HTMLDivElement | null>(null);
  const closeMobileDrawer = useCallback(() => setMobileDrawer('none'), []);

  useDialogFocus({
    open: mobileDrawer !== 'none',
    onClose: closeMobileDrawer,
    containerRef: mobileDrawerRef,
  });

  // Track live round score transitions across phase mounts so the featured results board
  // animates live hops without replaying on initial page reload or reconnect.
  const initializedRoomRef = useRef<string | null>(null);
  const prevRoundSummaryNumRef = useRef<number | null>(null);
  const prevScoresByPlayerRef = useRef<Record<string, number>>({});
  const [liveRoundTransition, setLiveRoundTransition] = useState<LiveRoundTransition | null>(null);

  // Host settings draft
  const [settingsRoomName, setSettingsRoomName] = useState('');
  const [settingsVisibility, setSettingsVisibility] = useState<RoomVisibility>(
    DEFAULT_ROOM_SETTINGS.visibility,
  );
  const [settingsMaxPlayers, setSettingsMaxPlayers] = useState(DEFAULT_ROOM_SETTINGS.maxPlayers);
  const [settingsWinningScore, setSettingsWinningScore] = useState(
    DEFAULT_ROOM_SETTINGS.winningScore,
  );
  const [settingsMaxRounds, setSettingsMaxRounds] = useState<string>('');
  const [settingsAllowLateJoin, setSettingsAllowLateJoin] = useState(
    DEFAULT_ROOM_SETTINGS.allowLateJoin,
  );
  const [settingsTimeout, setSettingsTimeout] = useState(DEFAULT_ROOM_SETTINGS.turnTimeoutSeconds);
  const [settingsBotDifficulty, setSettingsBotDifficulty] = useState<BotDifficulty>(
    DEFAULT_ROOM_SETTINGS.botDifficulty,
  );

  const secondsLeft = useCountdown(gameState?.phaseDeadlineAt ?? null);

  // Reset room-entry refs/errors whenever navigating to a different room code (M12).
  useEffect(() => {
    autoJoinAttemptedRef.current = false;
    setJoinError(null);
    setNotFoundForCode(null);
    setMobileDrawer('none');
  }, [routeCode]);

  const activeTerminal: RoomTerminalState | null = useMemo(() => {
    if (
      roomTerminalState &&
      (!roomTerminalState.roomCode || roomTerminalState.roomCode === routeCode)
    ) {
      return roomTerminalState;
    }
    if (notFoundForCode === routeCode) {
      return resolveRoomGoneFromError('ROOM_NOT_FOUND', joinError || undefined, routeCode)!.terminal;
    }
    return null;
  }, [roomTerminalState, routeCode, notFoundForCode, joinError]);

  useEffect(() => {
    if (identityLoaded) {
      if (identity.displayName) setGuestName(identity.displayName);
      if (identity.avatarId) setGuestAvatar(identity.avatarId);
    }
  }, [identityLoaded, identity.displayName, identity.avatarId]);

  useEffect(() => {
    if (!identityLoaded || connectionStatus !== 'connected') return;
    if (gameState && gameState.roomCode === routeCode) return;
    if (activeTerminal) return;
    if (!identity.displayName.trim()) return;
    if (autoJoinAttemptedRef.current) return;

    let cancelled = false;
    autoJoinAttemptedRef.current = true;
    setJoining(true);
    void joinRoom(routeCode)
      .then((res) => {
        if (cancelled) return;
        if (!res.ok) {
          setJoinError(res.error);
          if (res.code === 'ROOM_NOT_FOUND') {
            setNotFoundForCode(routeCode);
          }
        }
      })
      .finally(() => {
        if (!cancelled) setJoining(false);
      });

    return () => {
      cancelled = true;
    };
  }, [
    identityLoaded,
    connectionStatus,
    gameState,
    routeCode,
    identity.displayName,
    joinRoom,
    activeTerminal,
  ]);

  useEffect(() => {
    setSelectedCardIds([]);
    setClueInput('');
    setSelectedVoteId(null);
    setActionBusy(false);

    if (gameState?.phase === 'CARD_REVEAL') {
      setRevealFlipped(false);
      const t = setTimeout(() => setRevealFlipped(true), 240);
      return () => clearTimeout(t);
    }
    setRevealFlipped(true);
  }, [gameState?.phase, gameState?.roundNumber]);

  const roomViewStage =
    !gameState || gameState.roomCode !== routeCode ? 'entry' : PHASE_VIEW[gameState.phase];

  // Arriving from a scrolled homepage (or changing screens in place) would otherwise leave the room header under the sticky navbar.
  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
  }, [routeCode, roomViewStage, gameState?.roundNumber]);

  useEffect(() => {
    if (!gameState) return;
    setSettingsRoomName(gameState.settings.roomName);
    setSettingsVisibility(gameState.settings.visibility);
    setSettingsMaxPlayers(gameState.settings.maxPlayers);
    setSettingsWinningScore(gameState.settings.winningScore);
    setSettingsMaxRounds(
      gameState.settings.maxRounds !== null ? String(gameState.settings.maxRounds) : '',
    );
    setSettingsAllowLateJoin(gameState.settings.allowLateJoin);
    setSettingsTimeout(gameState.settings.turnTimeoutSeconds);
    setSettingsBotDifficulty(gameState.settings.botDifficulty);
  }, [gameState?.settings]);

  useEffect(() => {
    if (!gameState || gameState.roomCode !== routeCode) return;

    const currentScores: Record<string, number> = {};
    for (const p of gameState.players) {
      currentScores[p.id] = p.score;
    }
    const roundNum = gameState.lastRoundSummary?.roundNumber ?? null;
    const inLobby = isLobbyPhase(gameState.phase);

    // First snapshot for this room (fresh load / reconnect): record baseline without animating
    if (initializedRoomRef.current !== gameState.roomCode) {
      initializedRoomRef.current = gameState.roomCode;
      prevRoundSummaryNumRef.current = roundNum;
      prevScoresByPlayerRef.current = currentScores;
      setLiveRoundTransition(null);
      return;
    }

    if (inLobby) {
      prevRoundSummaryNumRef.current = roundNum;
      prevScoresByPlayerRef.current = currentScores;
      setLiveRoundTransition(null);
      return;
    }

    const roundChanged = roundNum !== null && roundNum !== prevRoundSummaryNumRef.current;
    const anyIncreased = gameState.players.some(
      (p) => p.score > (prevScoresByPlayerRef.current[p.id] ?? p.score),
    );

    if (roundChanged || anyIncreased) {
      const fromScores: Record<string, number> = {};
      const breakdownMap = new Map(
        (gameState.lastRoundSummary?.scoreBreakdowns ?? []).map((b) => [b.playerId, b]),
      );
      for (const p of gameState.players) {
        const prev = prevScoresByPlayerRef.current[p.id];
        if (prev !== undefined) {
          fromScores[p.id] = prev;
        } else {
          const b = breakdownMap.get(p.id);
          fromScores[p.id] = b ? Math.max(0, b.newScore - b.totalDelta) : p.score;
        }
      }
      const key = `${gameState.roomCode}-r${roundNum ?? gameState.roundNumber}-${gameState.players
        .map((p) => `${p.id}:${p.score}`)
        .join(',')}`;
      setLiveRoundTransition({ key, fromScores });
    }

    prevRoundSummaryNumRef.current = roundNum;
    prevScoresByPlayerRef.current = currentScores;
  }, [gameState, routeCode]);

  const playerMap = useMemo(() => {
    const map = new Map<string, PlayerPublicState>();
    if (gameState) {
      for (const p of gameState.players) map.set(p.id, p);
    }
    return map;
  }, [gameState]);

  const myPlayer = gameState ? playerMap.get(gameState.myPlayerId) ?? null : null;
  const hostPlayer = gameState ? gameState.players.find((p) => p.isHost) ?? null : null;
  const storyteller =
    gameState?.storytellerId ? playerMap.get(gameState.storytellerId) ?? null : null;

  const handleGuestJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    setJoinError(null);
    const trimmed = guestName.trim();
    if (!trimmed) {
      setJoinError('Please enter a nickname to sit at the table.');
      return;
    }
    setJoining(true);
    try {
      await updateIdentity({ displayName: trimmed, avatarId: guestAvatar });
      const res = await joinRoom(routeCode, { playerName: trimmed, avatar: guestAvatar });
      if (!res.ok) {
        setJoinError(res.error);
        if (res.code === 'ROOM_NOT_FOUND') {
          setNotFoundForCode(routeCode);
        }
      }
    } finally {
      setJoining(false);
    }
  };

  const handleTakeOverTab = async () => {
    if (joining) return;
    setJoining(true);
    try {
      await takeOverRoom(routeCode);
    } finally {
      setJoining(false);
    }
  };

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

  const handleShareResults = async () => {
    if (!gameState || sharingResults) return;
    setSharingResults(true);
    try {
      const outcome = await shareOrDownloadGameResults({
        roomName: gameState.settings.roomName,
        players: gameState.players,
        winnerIds: gameState.winnerIds,
        roundHistory: gameState.roundHistory,
      });
      if (outcome === 'downloaded') {
        pushToast('Results card saved', 'success');
      }
    } catch {
      pushToast('Could not share results. Please try again.', 'error');
    } finally {
      setSharingResults(false);
    }
  };

  const handleSaveHostSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsedMaxRounds = settingsMaxRounds.trim()
      ? Math.max(
          SETTINGS_LIMITS.maxRounds.min,
          Math.min(SETTINGS_LIMITS.maxRounds.max, Number.parseInt(settingsMaxRounds, 10)),
        )
      : null;

    const res = await updateSettings({
      roomName: settingsRoomName.trim() || DEFAULT_ROOM_SETTINGS.roomName,
      visibility: settingsVisibility,
      maxPlayers: settingsMaxPlayers,
      winningScore: settingsWinningScore,
      maxRounds: Number.isNaN(parsedMaxRounds) ? null : parsedMaxRounds,
      allowLateJoin: settingsAllowLateJoin,
      turnTimeoutSeconds: settingsTimeout,
      botDifficulty: settingsBotDifficulty,
    });
    if (res.ok) {
      pushToast('Room settings updated', 'success');
    }
  };

  const toggleHandCard = (cardId: string, maxSelect: number) => {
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
  };

  const handleSubmitClue = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (selectedCardIds.length !== 1 || !clueInput.trim() || actionBusy) return;
    setActionBusy(true);
    try {
      await submitClue(selectedCardIds[0], clueInput.trim());
    } finally {
      setActionBusy(false);
    }
  };

  const handleSubmitDecoyCards = async () => {
    if (!gameState || selectedCardIds.length !== gameState.requiredSubmissions || actionBusy) {
      return;
    }
    setActionBusy(true);
    try {
      await submitCards(selectedCardIds);
    } finally {
      setActionBusy(false);
    }
  };

  const handleConfirmVote = async () => {
    if (!selectedVoteId || actionBusy) return;
    setActionBusy(true);
    try {
      await castVote(selectedVoteId);
    } finally {
      setActionBusy(false);
    }
  };

  const handleStartGame = async () => {
    if (actionBusy) return;
    setActionBusy(true);
    try {
      await startGame();
    } finally {
      setActionBusy(false);
    }
  };

  const handleNextRound = async () => {
    if (actionBusy) return;
    setActionBusy(true);
    try {
      await nextRound();
    } finally {
      setActionBusy(false);
    }
  };

  const handlePlayAgain = async () => {
    if (actionBusy) return;
    setActionBusy(true);
    try {
      await playAgain();
    } finally {
      setActionBusy(false);
    }
  };

  const handleAddBot = async () => {
    if (botBusy) return;
    setBotBusy(true);
    try {
      await addBot();
    } finally {
      setBotBusy(false);
    }
  };

  const handleRemoveBot = async (playerId: string) => {
    if (botBusy) return;
    setBotBusy(true);
    try {
      await removeBot(playerId);
    } finally {
      setBotBusy(false);
    }
  };

  const handleKickPlayer = async (playerId: string) => {
    if (botBusy) return;
    setBotBusy(true);
    try {
      await kickPlayer(playerId);
    } finally {
      setBotBusy(false);
    }
  };

  // Dedicated terminal state (kicked, room gone/expired/not found, server restart, session superseded).
  // Rendered BEFORE slow-connecting / loading screens so waking/reconnecting banners stay suppressed.
  if (activeTerminal) {
    const isNotFound = activeTerminal.kind === 'room_not_found';
    return (
      <div className="relative flex-1 flex items-center justify-center overflow-x-hidden px-4 py-16">
        <RealmBackdrop environment="clearing" fixed />
        <AmbientFireflies count={8} />
        <div className="relative z-10 mx-auto w-full max-w-md text-center">
          <ParchmentSheet ornate className="p-7 sm:p-8">
            <img
              src="/assets/characters/vesper-thinking.webp"
              alt="Vesper the Lantern-Keeper"
              className="mx-auto mb-3 h-28 w-auto drop-shadow-md"
              draggable={false}
            />
            {isNotFound && routeCode && (
              <div className="mb-3 flex justify-center">
                <span className="font-code rounded-full bg-[#202A46] border border-[#D4BA82]/65 px-3.5 py-1 text-xs font-bold tracking-[0.2em] text-[#EBD191]">
                  {routeCode}
                </span>
              </div>
            )}
            <h1 className="font-fantasy text-2xl font-bold text-[#2E221A]">
              {activeTerminal.title}
            </h1>
            <p className="mt-2 font-display text-base text-[#5F4D3E]">{activeTerminal.message}</p>

            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
              {activeTerminal.canTakeOver ? (
                <>
                  <button
                    type="button"
                    disabled={joining}
                    onClick={() => void handleTakeOverTab()}
                    className="wax-seal-btn inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full px-6 py-2.5 text-sm font-bold disabled:opacity-75 disabled:saturate-50 cursor-pointer"
                  >
                    {joining ? 'Reconnecting...' : 'Use this tab instead'}
                  </button>
                  <Link
                    href="/"
                    onClick={() => clearRoomTerminalState()}
                    className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full border border-[#B69A62]/75 bg-[#FFFBF2] px-5 py-2.5 text-sm font-bold text-[#2E221A] hover:bg-[#202A46] hover:text-[#F8F0DF] transition"
                  >
                    Return to Realm
                  </Link>
                </>
              ) : isNotFound ? (
                <>
                  <Link
                    href="/"
                    onClick={() => {
                      setNotFoundForCode(null);
                      clearRoomTerminalState();
                    }}
                    className="wax-seal-btn inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full px-6 py-2.5 text-sm font-bold"
                  >
                    Create table
                  </Link>
                  <Link
                    href="/rooms"
                    onClick={() => {
                      setNotFoundForCode(null);
                      clearRoomTerminalState();
                    }}
                    className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full border border-[#B69A62]/75 bg-[#FFFBF2] px-5 py-2.5 text-sm font-bold text-[#2E221A] hover:bg-[#202A46] hover:text-[#F8F0DF] transition"
                  >
                    Browse tables
                  </Link>
                </>
              ) : (
                <>
                  <Link
                    href="/"
                    onClick={() => clearRoomTerminalState()}
                    className="wax-seal-btn inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full px-6 py-2.5 text-sm font-bold"
                  >
                    Return to Realm
                  </Link>
                  <Link
                    href="/rooms"
                    onClick={() => clearRoomTerminalState()}
                    className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full border border-[#B69A62]/75 bg-[#FFFBF2] px-5 py-2.5 text-sm font-bold text-[#2E221A] hover:bg-[#202A46] hover:text-[#F8F0DF] transition"
                  >
                    Browse tables
                  </Link>
                </>
              )}
            </div>
          </ParchmentSheet>
        </div>
      </div>
    );
  }

  // Slow initial server wake-up screen (Render free-tier cold start > ~3s)
  if (isSlowConnecting && (!gameState || gameState.roomCode !== routeCode)) {
    return (
      <WakingRealmNotice
        variant="fullscreen"
        actionLabel={`Preparing room ${routeCode} once the server wakes`}
      />
    );
  }

  // Joining / Connecting spinner
  if (!identityLoaded || (joining && (!gameState || gameState.roomCode !== routeCode))) {
    return (
      <LoadingScreen
        title={`Entering room ${routeCode}...`}
        subtitle="Vesper is preparing your seat around the enchanted table"
      />
    );
  }

  // Direct Invite Guest Entry card if not yet joined into this room
  if (!gameState || gameState.roomCode !== routeCode) {
    return (
      <div className="relative flex-1 flex items-center justify-center overflow-x-hidden px-4 py-12 sm:py-16">
        <RealmBackdrop environment="clearing" fixed />
        <AmbientFireflies count={10} />
        <div className="relative z-10 w-full max-w-md">
          <ParchmentSheet ornate className="p-6 sm:p-8">
            <div className="flex items-center justify-between gap-2 mb-4">
              <WaxSealBadge tone="burgundy">You&apos;re Invited</WaxSealBadge>
              <span className="font-code rounded-full bg-[#202A46] border border-[#D4BA82]/65 px-3.5 py-1 text-xs font-bold tracking-[0.2em] text-[#EBD191] shadow-xs">
                {routeCode}
              </span>
            </div>

            <div className="flex items-center gap-3">
              <div className="min-w-0 flex-1">
                <h1 className="font-fantasy text-2xl sm:text-3xl font-bold text-[#172B27]">
                  Join this LICK IT table
                </h1>
                <p className="mt-1.5 font-display text-base text-[#5F4D3E]">
                  Inscribe your name and choose a storybook portrait to take your seat.
                </p>
              </div>
              <img
                src="/assets/characters/vesper-thinking.webp"
                alt="Vesper welcoming you"
                className="hidden sm:block h-24 w-auto shrink-0 drop-shadow-md select-none"
                draggable={false}
              />
            </div>

            {joinError && (
              <div
                role="alert"
                className="mt-4 rounded-xl border border-[#713D46]/45 bg-[#713D46]/10 px-4 py-2.5 text-sm font-medium text-[#50242D]"
              >
                {joinError}
              </div>
            )}

            <form onSubmit={handleGuestJoin} className="mt-5 space-y-5">
              <div>
                <label
                  htmlFor="invite-nickname"
                  className="block font-fantasy text-xs font-bold uppercase tracking-[0.14em] text-[#5F4D3E]"
                >
                  Display Name
                </label>
                <input
                  id="invite-nickname"
                  type="text"
                  maxLength={DISPLAY_NAME_MAX_LENGTH}
                  required
                  autoFocus
                  value={guestName}
                  onChange={(e) => setGuestName(e.target.value)}
                  placeholder="Enter your nickname..."
                  className="mt-1.5 w-full rounded-xl border border-[#B69A62]/75 bg-[#FFFBF2] px-4 py-3 text-base font-semibold text-[#2E221A] placeholder:text-[#5F4D3E] focus:border-[#713D46] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#713D46]"
                />
              </div>

              <div>
                <span className="block font-fantasy text-xs font-bold uppercase tracking-[0.14em] text-[#5F4D3E] mb-2.5">
                  Choose Portrait
                </span>
                <div className="grid grid-cols-6 gap-2">
                  {AVATAR_PRESETS.map((preset) => {
                    const active = guestAvatar === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => {
                          setGuestAvatar(preset.id);
                          playSound('cardSelect');
                        }}
                        aria-label={`Choose ${preset.name} portrait`}
                        aria-pressed={active}
                        className={`flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full p-0.5 transition cursor-pointer ${
                          active
                            ? 'scale-110 ring-2 ring-[#713D46] ring-offset-2 ring-offset-[#F0E5CF]'
                            : 'opacity-85 hover:opacity-100 hover:scale-105'
                        }`}
                        title={preset.name}
                      >
                        <AvatarBadge avatarId={preset.id} name={preset.name} size="sm" />
                      </button>
                    );
                  })}
                </div>
              </div>

              <button
                type="submit"
                disabled={joining || connectionStatus !== 'connected'}
                className="wax-seal-btn w-full min-h-[48px] inline-flex items-center justify-center gap-2 rounded-full px-6 py-3.5 text-base font-bold disabled:opacity-75 disabled:saturate-50 cursor-pointer"
              >
                {joining ? 'Joining...' : 'Join Table'}
                <ArrowRight className="h-4 w-4 text-[#EBD191]" />
              </button>
            </form>

            <div className="mt-5 text-center">
              <Link
                href="/rooms"
                className="text-xs font-bold text-[#5F4D3E] hover:text-[#713D46] underline decoration-[#B69A62]/55 underline-offset-4 transition"
              >
                Or browse other public tables
              </Link>
            </div>
          </ParchmentSheet>
        </div>
      </div>
    );
  }

  // Active Room State
  const phase = gameState.phase;
  const activePlayers = gameState.players.filter((p) => !p.isSpectator);
  const nonStorytellers = activePlayers.filter((p) => p.id !== gameState.storytellerId);
  const submittedCount = nonStorytellers.filter((p) => p.hasSubmitted).length;
  const votedCount = nonStorytellers.filter((p) => p.hasVoted).length;
  const isLobby = isLobbyPhase(phase);
  const inResults = isResultsPhase(phase);
  const canStart = activePlayers.length >= MIN_PLAYERS;
  const isTableFull = activePlayers.length >= gameState.settings.maxPlayers;

  const isClueActionActive =
    phase === 'CLUE_SUBMISSION' && gameState.isStoryteller;
  const isSubmitActionActive =
    phase === 'CARD_SUBMISSION' && !gameState.isStoryteller && !myPlayer?.hasSubmitted;
  const isVoteActionActive =
    phase === 'VOTING' && !gameState.isStoryteller && !myPlayer?.hasVoted;
  const hasMobileStickyBar = isClueActionActive || isSubmitActionActive || isVoteActionActive;

  const handGridClass =
    gameState.myHand.length === 7
      ? 'grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3.5 sm:gap-4'
      : 'grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-3.5 sm:gap-4';

  // Dynamic Fantasy World Environment per Game Phase!
  const realmEnvironment: RealmEnvironment = isLobby
    ? 'clearing'
    : phase === 'GAME_RESULTS'
      ? 'sanctuary'
      : 'tabletop';

  return (
    <div className="relative flex-1 flex flex-col overflow-x-hidden">
      {/* Phase-Aware Full-Bleed Painted Environment */}
      <RealmBackdrop environment={realmEnvironment} fixed />
      <FirstGameGuide phase={phase} />
      {(isLobby || phase === 'GAME_RESULTS') && (
        <AmbientFireflies count={isLobby ? 10 : 14} className="fixed" />
      )}

      <div
        className={`relative z-10 mx-auto w-full max-w-7xl px-3 sm:px-6 lg:px-8 py-4 sm:py-5 ${
          hasMobileStickyBar ? 'pb-32 md:pb-5' : 'pb-safe'
        } flex-1 flex flex-col gap-4 sm:gap-5`}
      >
        {/* Top Gilded Midnight Tabletop Header Bar */}
        <header className="surface-midnight flex flex-wrap items-center justify-between gap-3 rounded-2xl px-3.5 sm:px-5 py-3">
          <div className="flex flex-wrap items-center gap-3 min-w-0">
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="font-fantasy text-base sm:text-lg font-bold text-[#FFF8E8] truncate max-w-[180px] sm:max-w-xs">
                  {gameState.settings.roomName}
                </h1>
                <span className="inline-flex items-center gap-1 rounded-full bg-[#172B27]/90 border border-[#D4BA82]/60 px-2.5 py-0.5 font-code text-xs font-bold tracking-[0.18em] text-[#EBD191]">
                  {gameState.roomCode}
                </span>
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-medium text-[#D8C5A5]">
                <span className="inline-flex items-center gap-1">
                  <Users className="h-3.5 w-3.5 text-[#EBD191]" />
                  {activePlayers.length}/{gameState.settings.maxPlayers}
                </span>
                {!isLobby && (
                  <>
                    <span className="font-fantasy font-semibold tracking-wide text-[#EBD191]">
                      Chapter {gameState.roundNumber}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Layers className="h-3.5 w-3.5 text-[#EBD191]" />
                      {gameState.deckRemaining} cards left
                    </span>
                  </>
                )}
                {secondsLeft !== null && !isLobby && phase !== 'GAME_RESULTS' && (
                  <span
                    className={`inline-flex items-center gap-1 font-code font-bold ${
                      secondsLeft <= 15 ? 'text-[#F3A59E] animate-pulse' : 'text-[#FFF8E8]'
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
              onClick={handleCopyInvite}
              aria-label="Copy Invite"
              className="realm-pill-btn inline-flex min-h-[44px] min-w-[44px] sm:min-h-[40px] sm:min-w-0 items-center justify-center gap-1.5 rounded-full px-3 sm:px-3.5 py-2 text-xs font-bold cursor-pointer"
            >
              <Copy className="h-4 w-4 sm:h-3.5 sm:w-3.5 text-[#EBD191]" />
              <span className="hidden sm:inline">Copy Invite</span>
            </button>

            {!isLobby && (
              <button
                type="button"
                onClick={() =>
                  setMobileDrawer((d) => (d === 'scores' ? 'none' : 'scores'))
                }
                className="lg:hidden realm-pill-btn inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1 rounded-full px-3 py-2 text-xs font-bold cursor-pointer"
                aria-label="Toggle scoreboard"
              >
                <Trophy className="h-4 w-4 text-[#EBD191]" />
              </button>
            )}

            <button
              type="button"
              onClick={() => setMobileDrawer((d) => (d === 'chat' ? 'none' : 'chat'))}
              className="lg:hidden realm-pill-btn relative inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1 rounded-full px-3 py-2 text-xs font-bold cursor-pointer"
              aria-label="Toggle chat"
            >
              <Feather className="h-4 w-4 text-[#EBD191]" />
              {chatMessages.length > 0 && (
                <span className="font-code text-[10px] font-bold text-[#EBD191]">
                  {chatMessages.length}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={handleLeave}
              aria-label="Leave"
              className="inline-flex min-h-[44px] min-w-[44px] sm:min-h-[40px] sm:min-w-0 items-center justify-center gap-1.5 rounded-full border border-[#B69A62]/35 bg-[#0D1B18]/85 px-3 sm:px-3.5 py-2 text-xs font-bold text-[#D8C5A5] hover:border-[#713D46] hover:text-[#FFF8E8] transition cursor-pointer"
            >
              <LogOut className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
              <span className="hidden sm:inline">Leave</span>
            </button>
          </div>
        </header>

        {/* Slow reconnect banner while already inside a room */}
        {isSlowConnecting && (
          <WakingRealmNotice
            variant="panel"
            compact
            actionLabel="Reconnecting to your table…"
          />
        )}

        {/* Compact Live Player Strip during Active Gameplay (mobile only; desktop uses sidebar board) */}
        {!isLobby && phase !== 'GAME_RESULTS' && (
          <div className="flex lg:hidden items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
            {activePlayers.map((p) => {
              const isSt = p.id === gameState.storytellerId;
              const isThinking = isBotThinking(p, phase, gameState.storytellerId);
              const isDone =
                phase === 'CARD_SUBMISSION'
                  ? !isSt && p.hasSubmitted
                  : phase === 'VOTING'
                    ? !isSt && p.hasVoted
                    : false;

              return (
                <div
                  key={p.id}
                  className={`flex items-center gap-2 shrink-0 rounded-full border px-2.5 py-1 text-xs backdrop-blur-xs transition ${
                    isSt
                      ? 'border-[#EBD191]/80 bg-[#202A46]/90 text-[#FFF8E8] shadow-[0_0_16px_rgba(235,209,145,0.22)]'
                      : isDone
                        ? 'border-[#4EA898]/70 bg-[#172B27]/90 text-[#F8F0DF]'
                        : 'border-[#D4BA82]/30 bg-[#131A2F]/80 text-[#D8C5A5]'
                  }`}
                >
                  <AvatarBadge
                    avatarId={p.avatar}
                    name={p.name}
                    size="xs"
                    isStoryteller={isSt}
                    isConnected={p.isConnected}
                    showStatusDot
                  />
                  <span className="font-display font-semibold max-w-[84px] truncate">
                    {p.name}
                  </span>
                  {p.isBot && (
                    <span className="rounded-full border border-[#D4BA82]/50 bg-[#202A46]/90 px-1.5 py-[1px] font-fantasy text-[9px] font-bold uppercase tracking-wider text-[#EBD191]">
                      Bot
                    </span>
                  )}
                  {isThinking && <BotThinkingBadge tone="dark" variant="dots" />}
                  <span className="font-code text-[11px] font-bold text-[#EBD191]">
                    {p.score}
                  </span>
                  {isDone && (
                    <span
                      className="flex h-4 w-4 items-center justify-center rounded-full bg-[#4EA898] text-[#0D1B18]"
                      title={phase === 'VOTING' ? 'Voted' : 'Submitted'}
                    >
                      <Check className="h-2.5 w-2.5 stroke-[3]" />
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* Main Responsive Grid */}
        <div className="grid gap-6 lg:grid-cols-12 items-start flex-1">
          {/* Primary Tabletop Area */}
          <div className={`${isLobby ? 'lg:col-span-8' : 'lg:col-span-9'} min-w-0`}>
            <PageTurnShell chapterKey={phase} className="space-y-6">
              {/* ==============================================================
                  PHASE 1: LOBBY / WAITING FOR PLAYERS ("The Moonlit Clearing")
                 ============================================================== */}
              {isLobby && (
                <div className="space-y-5">
                  <ChapterDivider label="The Moonlit Clearing · The Gathering" tone="dark" />

                  {/* Visual Magical Table Gathering Showcase (Companions Around the Lantern Table) */}
                  <MidnightPanel ornate className="p-5 sm:p-6">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <div className="min-w-0">
                        <span className="font-fantasy text-[11px] font-semibold uppercase tracking-[0.2em] text-[#EBD191]">
                          Magical Gathering Table
                        </span>
                        <h2 className="mt-1 font-display text-2xl sm:text-3xl font-bold text-[#FFF8E8] leading-tight">
                          {gameState.settings.roomName}
                        </h2>
                        <p className="mt-1 text-sm text-[#D8C5A5]">
                          Gather at least{' '}
                          <strong className="text-[#FFF8E8]">{MIN_PLAYERS} players</strong> to open
                          the storybook (up to{' '}
                          <strong className="text-[#FFF8E8]">{gameState.settings.maxPlayers}</strong>
                          ).
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={handleCopyInvite}
                        className="flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-[#EBD191]/80 bg-[#0D1B18]/85 px-5 py-3 text-[#F8F0DF] hover:border-[#FFF8E8] hover:bg-[#172B27] transition cursor-pointer shrink-0 shadow-lg"
                      >
                        <span className="font-fantasy text-[10px] font-bold uppercase tracking-[0.22em] text-[#D8C5A5]">
                          Invitation Seal
                        </span>
                        <span className="font-code text-2xl sm:text-3xl font-bold tracking-[0.22em] text-[#EBD191]">
                          {gameState.roomCode}
                        </span>
                        <span className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-[#F8F0DF]/90">
                          <Copy className="h-3 w-3 text-[#EBD191]" /> Copy Invite Link
                        </span>
                      </button>
                    </div>

                    {/* Visual Companion Circle Around the Glowing Storybook */}
                    <div
                      aria-hidden="true"
                      className="mt-5 flex flex-wrap items-center justify-center gap-3 rounded-2xl border border-[#D4BA82]/30 bg-[#0E1824]/60 px-4 py-4"
                    >
                      {activePlayers.map((p) => (
                        <div
                          key={`seat-${p.id}`}
                          title={p.isBot ? `${p.name} (Bot)` : p.name}
                          className="relative flex flex-col items-center gap-1 px-1.5"
                        >
                          <div
                            className={`rounded-full p-0.5 ${
                              p.isReady || p.isHost
                                ? 'ring-2 ring-[#EBD191] shadow-[0_0_14px_rgba(235,209,145,0.45)]'
                                : 'opacity-85'
                            }`}
                          >
                            <AvatarBadge
                              avatarId={p.avatar}
                              name={p.name}
                              size="md"
                              isHost={p.isHost}
                              isConnected={p.isConnected}
                              showStatusDot
                            />
                          </div>
                          {p.isBot && (
                            <span className="absolute -bottom-1.5 rounded-full border border-[#D4BA82]/70 bg-[#202A46] px-1.5 py-[0.5px] font-fantasy text-[8px] font-bold uppercase tracking-wider text-[#EBD191] shadow-xs">
                              Bot
                            </span>
                          )}
                        </div>
                      ))}

                      {/* Empty glowing lantern seats waiting for companions */}
                      {Array.from({
                        length: Math.max(0, Math.min(4, MIN_PLAYERS - activePlayers.length)),
                      }).map((_, i) => (
                        <div
                          key={`empty-seat-${i}`}
                          className="flex flex-col items-center gap-1 px-1.5 opacity-60"
                        >
                          <div className="flex h-11 w-11 items-center justify-center rounded-full border border-dashed border-[#D4BA82]/50 bg-[#131A2F]/70 text-[#EBD191]/60">
                            <Sparkles className="h-4 w-4" />
                          </div>
                        </div>
                      ))}
                    </div>
                  </MidnightPanel>

                  {/* Open-Book Two-Page Parchment Spread */}
                  <div className="grid gap-5 xl:grid-cols-12 items-stretch">
                    {/* Left Page: Seated Companions Roster */}
                    <ParchmentSheet
                      ornate
                      className="xl:col-span-7 p-5 sm:p-6 flex flex-col justify-between gap-5"
                    >
                      <div>
                        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                          <h3 className="font-fantasy text-base sm:text-lg font-bold text-[#172B27]">
                            Seated Players ({activePlayers.length} / {gameState.settings.maxPlayers})
                          </h3>
                          {gameState.isHost && (
                            <span
                              title={
                                isTableFull
                                  ? 'Table is full'
                                  : 'Add an automated companion to the table'
                              }
                              className="inline-flex shrink-0"
                            >
                              <button
                                type="button"
                                disabled={isTableFull || botBusy}
                                onClick={() => void handleAddBot()}
                                title={
                                  isTableFull
                                    ? 'Table is full'
                                    : 'Add an automated companion to the table'
                                }
                                className="inline-flex min-h-[44px] sm:min-h-[38px] items-center gap-1.5 rounded-full border border-[#B69A62]/80 bg-[#FFFBF2] px-3.5 py-1.5 font-fantasy text-xs font-bold tracking-wide text-[#2E221A] shadow-xs hover:border-[#713D46] hover:bg-[#F7EFE0] hover:text-[#713D46] transition disabled:opacity-70 disabled:cursor-not-allowed cursor-pointer"
                              >
                                <Bot className="h-3.5 w-3.5 text-[#713D46]" />
                                Add bot
                              </button>
                            </span>
                          )}
                        </div>

                        <div className="gold-hairline mb-4" />

                        <div className="grid gap-2.5 grid-cols-1">
                          {activePlayers.map((player) => (
                            <div
                              key={player.id}
                              className="flex items-center justify-between gap-2.5 rounded-xl border border-[#C6A76C]/65 bg-[#FFFBF2]/92 p-3 shadow-xs"
                            >
                              <div className="flex items-center gap-3 min-w-0">
                                <AvatarBadge
                                  avatarId={player.avatar}
                                  name={player.name}
                                  size="md"
                                  isHost={player.isHost}
                                  isConnected={player.isConnected}
                                  showStatusDot
                                />
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <span className="truncate font-display font-bold text-sm text-[#2E221A]">
                                      {player.name}
                                    </span>
                                    {player.isBot && (
                                      <span className="inline-flex items-center rounded-full border border-[#B69A62]/70 bg-[#F0E5CF] px-1.5 py-[1px] font-fantasy text-[9px] font-bold uppercase tracking-wider text-[#5F4D3E]">
                                        Bot
                                      </span>
                                    )}
                                    {player.id === gameState.myPlayerId && (
                                      <span className="text-[10px] font-bold uppercase text-[#713D46]">
                                        (You)
                                      </span>
                                    )}
                                  </div>
                                  <span className="text-xs font-medium text-[#5F4D3E]">
                                    {player.isHost
                                      ? 'Host'
                                      : player.isReady
                                        ? 'Ready to play'
                                        : 'Waiting'}
                                  </span>
                                </div>
                              </div>

                              <div className="flex items-center gap-1.5 shrink-0">
                                <span
                                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold border ${
                                    player.isReady || player.isHost
                                      ? 'bg-[#202A46] border-[#D4BA82]/65 text-[#EBD191]'
                                      : 'bg-[#F0E5CF] border-[#C6A76C]/65 text-[#5F4D3E]'
                                  }`}
                                >
                                  {player.isReady || player.isHost ? 'Ready' : 'Not Ready'}
                                </span>
                                {gameState.isHost && player.id !== gameState.myPlayerId && (
                                  player.isBot ? (
                                    <button
                                      type="button"
                                      disabled={botBusy}
                                      onClick={() => void handleRemoveBot(player.id)}
                                      title={`Remove bot ${player.name}`}
                                      aria-label={`Remove bot ${player.name}`}
                                      className="flex h-11 w-11 sm:h-9 sm:w-9 items-center justify-center rounded-full border border-[#C6A76C]/65 text-[#5F4D3E] hover:border-[#713D46] hover:bg-[#713D46]/10 hover:text-[#713D46] transition disabled:opacity-70 cursor-pointer"
                                    >
                                      <X className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
                                    </button>
                                  ) : (
                                    <button
                                      type="button"
                                      disabled={botBusy}
                                      onClick={() => void handleKickPlayer(player.id)}
                                      title={`Remove ${player.name}`}
                                      aria-label={`Remove ${player.name}`}
                                      className="flex h-11 w-11 sm:h-9 sm:w-9 items-center justify-center rounded-full border border-[#C6A76C]/65 text-[#5F4D3E] hover:border-[#713D46] hover:text-[#713D46] transition disabled:opacity-70 cursor-pointer"
                                    >
                                      <UserMinus className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
                                    </button>
                                  )
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>

                      {/* Primary Lobby Action Row */}
                      <div className="pt-3 border-t border-[#C6A76C]/55 flex flex-wrap items-center gap-3">
                        <button
                          type="button"
                          onClick={() => void setReady(!myPlayer?.isReady)}
                          className={`inline-flex min-h-[44px] items-center gap-2 rounded-full px-5 py-2.5 text-sm font-bold transition cursor-pointer ${
                            myPlayer?.isReady
                              ? 'bg-[#202A46] text-[#EBD191] border border-[#D4BA82]/75 shadow-sm'
                              : 'border border-[#B69A62]/70 bg-[#FFFBF2] text-[#2E221A] hover:border-[#202A46]'
                          }`}
                        >
                          <Check className="h-4 w-4" />
                          {myPlayer?.isReady ? 'Ready' : 'Mark Ready'}
                        </button>

                        {gameState.isHost && (
                          <button
                            type="button"
                            disabled={!canStart || actionBusy}
                            onClick={() => void handleStartGame()}
                            className="wax-seal-btn inline-flex min-h-[46px] items-center gap-2 rounded-full px-7 py-2.5 text-sm font-bold disabled:opacity-75 disabled:saturate-50 cursor-pointer"
                          >
                            <Play className="h-4 w-4 fill-current text-[#EBD191]" />
                            {actionBusy
                              ? 'Starting...'
                              : canStart
                                ? 'Start Game'
                                : `Waiting for ${MIN_PLAYERS - activePlayers.length} more...`}
                          </button>
                        )}
                      </div>
                    </ParchmentSheet>

                    {/* Right Page: Chronicle Settings */}
                    <ParchmentSheet className="xl:col-span-5 p-5 sm:p-6 flex flex-col justify-between">
                      {gameState.isHost ? (
                        <form onSubmit={handleSaveHostSettings} className="space-y-4">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <Settings2 className="h-4 w-4 text-[#713D46]" />
                              <h3 className="font-fantasy text-base font-bold text-[#172B27]">
                                Chronicle Settings
                              </h3>
                            </div>
                            <button
                              type="submit"
                              className="min-h-[44px] sm:min-h-[36px] rounded-full bg-[#202A46] border border-[#D4BA82]/60 px-4 py-1.5 text-xs font-bold text-[#F8F0DF] hover:bg-[#172B27] transition cursor-pointer"
                            >
                              Save Settings
                            </button>
                          </div>

                          <div className="gold-hairline" />

                          <div className="space-y-3.5">
                            <div>
                              <label
                                htmlFor="settings-room-name"
                                className="block font-fantasy text-[11px] font-bold uppercase tracking-[0.14em] text-[#5F4D3E]"
                              >
                                Room Name
                              </label>
                              <input
                                id="settings-room-name"
                                type="text"
                                maxLength={ROOM_NAME_MAX_LENGTH}
                                value={settingsRoomName}
                                onChange={(e) => setSettingsRoomName(e.target.value)}
                                className="mt-1 w-full rounded-xl border border-[#C6A76C]/70 bg-[#FFFBF2] px-3 py-2 text-base sm:text-sm font-semibold text-[#2E221A] focus:border-[#713D46] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#713D46]"
                              />
                            </div>

                            <div>
                              <span className="block font-fantasy text-[11px] font-bold uppercase tracking-[0.14em] text-[#5F4D3E]">
                                Visibility
                              </span>
                              <div className="mt-1 grid grid-cols-2 gap-2" role="group" aria-label="Room visibility">
                                <button
                                  type="button"
                                  aria-pressed={settingsVisibility === 'public'}
                                  onClick={() => setSettingsVisibility('public')}
                                  className={`flex min-h-[44px] sm:min-h-[38px] items-center justify-center gap-1.5 rounded-xl border py-1.5 text-xs font-bold cursor-pointer transition ${
                                    settingsVisibility === 'public'
                                      ? 'border-[#202A46] bg-[#202A46] text-[#EBD191]'
                                      : 'border-[#C6A76C]/60 bg-[#FFFBF2] text-[#5F4D3E]'
                                  }`}
                                >
                                  <Globe className="h-3.5 w-3.5" /> Public
                                </button>
                                <button
                                  type="button"
                                  aria-pressed={settingsVisibility === 'private'}
                                  onClick={() => setSettingsVisibility('private')}
                                  className={`flex min-h-[44px] sm:min-h-[38px] items-center justify-center gap-1.5 rounded-xl border py-1.5 text-xs font-bold cursor-pointer transition ${
                                    settingsVisibility === 'private'
                                      ? 'border-[#713D46] bg-[#713D46] text-[#F8F0DF]'
                                      : 'border-[#C6A76C]/60 bg-[#FFFBF2] text-[#5F4D3E]'
                                  }`}
                                >
                                  <Lock className="h-3.5 w-3.5" /> Private
                                </button>
                              </div>
                            </div>

                            <div className="grid grid-cols-2 gap-3">
                              <div>
                                <label
                                  htmlFor="settings-max-players"
                                  className="block text-[11px] font-bold uppercase tracking-[0.12em] text-[#5F4D3E]"
                                >
                                  Max Players ({settingsMaxPlayers})
                                </label>
                                <input
                                  id="settings-max-players"
                                  type="range"
                                  min={MIN_PLAYERS}
                                  max={MAX_PLAYERS}
                                  value={settingsMaxPlayers}
                                  onChange={(e) => setSettingsMaxPlayers(Number(e.target.value))}
                                  className="mt-2 w-full accent-[#713D46] cursor-pointer"
                                />
                              </div>

                              <div>
                                <label
                                  htmlFor="settings-winning-score"
                                  className="block text-[11px] font-bold uppercase tracking-[0.12em] text-[#5F4D3E]"
                                >
                                  Goal ({settingsWinningScore} pts)
                                </label>
                                <input
                                  id="settings-winning-score"
                                  type="range"
                                  min={WINNING_SCORE_SLIDER.min}
                                  max={WINNING_SCORE_SLIDER.max}
                                  step={WINNING_SCORE_SLIDER.step}
                                  value={settingsWinningScore}
                                  onChange={(e) => setSettingsWinningScore(Number(e.target.value))}
                                  className="mt-2 w-full accent-[#B69A62] cursor-pointer"
                                />
                              </div>
                            </div>

                            <div className="grid grid-cols-2 gap-3">
                              <div>
                                <label
                                  htmlFor="settings-max-rounds"
                                  className="block text-[11px] font-bold uppercase tracking-[0.12em] text-[#5F4D3E]"
                                >
                                  Max Rounds
                                </label>
                                <input
                                  id="settings-max-rounds"
                                  type="number"
                                  min={SETTINGS_LIMITS.maxRounds.min}
                                  max={SETTINGS_LIMITS.maxRounds.max}
                                  placeholder="Unlimited"
                                  value={settingsMaxRounds}
                                  onChange={(e) => setSettingsMaxRounds(e.target.value)}
                                  className="mt-1 w-full rounded-xl border border-[#C6A76C]/70 bg-[#FFFBF2] px-3 py-1.5 text-base sm:text-sm font-semibold text-[#2E221A] placeholder:text-[#5F4D3E] focus:border-[#713D46] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#713D46]"
                                />
                              </div>

                              <div>
                                <label
                                  htmlFor="settings-turn-timer"
                                  className="block text-[11px] font-bold uppercase tracking-[0.12em] text-[#5F4D3E]"
                                >
                                  Turn Timer ({settingsTimeout}s)
                                </label>
                                <input
                                  id="settings-turn-timer"
                                  type="range"
                                  min={TURN_TIMER_SLIDER.min}
                                  max={TURN_TIMER_SLIDER.max}
                                  step={TURN_TIMER_SLIDER.step}
                                  value={settingsTimeout}
                                  onChange={(e) => setSettingsTimeout(Number(e.target.value))}
                                  className="mt-2 w-full accent-[#202A46] cursor-pointer"
                                />
                              </div>
                            </div>

                            <div>
                              <label
                                htmlFor="settings-bot-difficulty"
                                className="block font-fantasy text-[11px] font-bold uppercase tracking-[0.14em] text-[#5F4D3E]"
                              >
                                Bot difficulty
                              </label>
                              <select
                                id="settings-bot-difficulty"
                                value={settingsBotDifficulty}
                                onChange={(e) =>
                                  setSettingsBotDifficulty(e.target.value as BotDifficulty)
                                }
                                className="mt-1 w-full rounded-xl border border-[#C6A76C]/70 bg-[#FFFBF2] px-3 py-2 text-base sm:text-sm font-semibold text-[#2E221A] focus:border-[#713D46] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#713D46] cursor-pointer"
                              >
                                {BOT_DIFFICULTIES.map((difficulty) => (
                                  <option key={difficulty} value={difficulty}>
                                    {difficulty.charAt(0).toUpperCase() + difficulty.slice(1)}
                                  </option>
                                ))}
                              </select>
                            </div>

                            <label className="inline-flex items-center gap-2.5 text-xs font-semibold text-[#2E221A] cursor-pointer pt-1">
                              <input
                                type="checkbox"
                                checked={settingsAllowLateJoin}
                                onChange={(e) => setSettingsAllowLateJoin(e.target.checked)}
                                className="h-4 w-4 rounded accent-[#713D46]"
                              />
                              Allow late join as spectator / next round
                            </label>
                          </div>
                        </form>
                      ) : (
                        <div className="space-y-4">
                          <div className="flex items-center gap-2">
                            <BookOpen className="h-4 w-4 text-[#713D46]" />
                            <h3 className="font-fantasy text-base font-bold text-[#172B27]">
                              Chronicle Rules
                            </h3>
                          </div>
                          <div className="gold-hairline" />
                          <dl className="space-y-2.5 text-sm">
                            <div className="flex justify-between border-b border-[#D8C5A5]/60 pb-2">
                              <dt className="text-[#5F4D3E]">Visibility</dt>
                              <dd className="font-bold capitalize text-[#2E221A]">
                                {gameState.settings.visibility}
                              </dd>
                            </div>
                            <div className="flex justify-between border-b border-[#D8C5A5]/60 pb-2">
                              <dt className="text-[#5F4D3E]">Winning Score</dt>
                              <dd className="font-code font-bold text-[#2E221A]">
                                {gameState.settings.winningScore} pts
                              </dd>
                            </div>
                            <div className="flex justify-between border-b border-[#D8C5A5]/60 pb-2">
                              <dt className="text-[#5F4D3E]">Max Rounds</dt>
                              <dd className="font-bold text-[#2E221A]">
                                {gameState.settings.maxRounds ?? 'Unlimited'}
                              </dd>
                            </div>
                            <div className="flex justify-between border-b border-[#D8C5A5]/60 pb-2">
                              <dt className="text-[#5F4D3E]">Turn Timer</dt>
                              <dd className="font-code font-bold text-[#2E221A]">
                                {gameState.settings.turnTimeoutSeconds}s
                              </dd>
                            </div>
                            <div className="flex justify-between">
                              <dt className="text-[#5F4D3E]">Late Join</dt>
                              <dd className="font-bold text-[#2E221A]">
                                {gameState.settings.allowLateJoin ? 'Allowed' : 'Closed'}
                              </dd>
                            </div>
                          </dl>
                          <p className="font-display text-sm text-[#5F4D3E] pt-1">
                            Waiting for the Host to begin the tale...
                          </p>
                        </div>
                      )}
                    </ParchmentSheet>
                  </div>
                </div>
              )}

              {/* ==============================================================
                  PHASE 2: CLUE SUBMISSION
                 ============================================================== */}
              {phase === 'CLUE_SUBMISSION' && (
                <div className="space-y-6">
                  {gameState.isStoryteller ? (
                    <ParchmentSheet ornate className="p-5 sm:p-6">
                      <div className="flex flex-wrap items-center gap-2">
                        <WaxSealBadge tone="gold">
                          <Sparkles className="h-3.5 w-3.5" />
                          You Are the Storyteller!
                        </WaxSealBadge>
                      </div>
                      <h2 className="mt-2.5 font-fantasy text-2xl sm:text-3xl font-bold text-[#172B27]">
                        Pick 1 card &amp; whisper a clue
                      </h2>
                      <p className="mt-1 font-display text-base text-[#5F4D3E]">
                        Offer a word, phrase, poem, or memory — not too obvious, not too arcane.
                      </p>

                      <form
                        onSubmit={handleSubmitClue}
                        className="mt-5 flex flex-col sm:flex-row gap-3"
                      >
                        <label htmlFor="storyteller-clue-input" className="sr-only">
                          Your clue
                        </label>
                        <input
                          id="storyteller-clue-input"
                          type="text"
                          maxLength={CLUE_MAX_LENGTH}
                          value={clueInput}
                          onChange={(e) => setClueInput(e.target.value)}
                          placeholder="Type your clue (e.g. 'A forgotten childhood dream')..."
                          className="flex-1 min-h-[48px] rounded-2xl border border-[#B69A62]/75 bg-[#FFFBF2] px-4 py-3 text-base font-medium text-[#2E221A] placeholder:text-[#5F4D3E] focus:border-[#713D46] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#713D46]"
                        />
                        <button
                          type="submit"
                          disabled={selectedCardIds.length !== 1 || !clueInput.trim() || actionBusy}
                          className="wax-seal-btn hidden md:inline-flex min-h-[48px] items-center justify-center gap-2 rounded-full px-6 py-3 text-sm font-bold disabled:opacity-75 disabled:saturate-50 cursor-pointer shrink-0"
                        >
                          {actionBusy ? 'Sending...' : 'Lock Clue & Card'}
                          <ArrowRight className="h-4 w-4 text-[#EBD191]" />
                        </button>
                      </form>
                    </ParchmentSheet>
                  ) : (
                    <MidnightPanel ornate className="p-6 text-center">
                      <div className="flex justify-center mb-3">
                        {storyteller && (
                          <AvatarBadge
                            avatarId={storyteller.avatar}
                            name={storyteller.name}
                            size="lg"
                            isStoryteller
                          />
                        )}
                      </div>
                      <span className="inline-flex flex-wrap items-center justify-center gap-1.5 font-fantasy text-xs font-bold uppercase tracking-[0.2em] text-[#EBD191]">
                        Storyteller&apos;s Turn
                        {storyteller?.isBot && (
                          <span className="rounded-full border border-[#D4BA82]/55 bg-[#202A46]/90 px-1.5 py-[1px] text-[9px] font-bold tracking-wider text-[#EBD191]">
                            Bot
                          </span>
                        )}
                        {isBotThinking(storyteller, phase, gameState.storytellerId) && (
                          <BotThinkingBadge tone="dark" className="normal-case tracking-normal" />
                        )}
                      </span>
                      <h2 className="mt-1.5 font-display text-2xl font-bold text-[#FFF8E8]">
                        {storyteller?.name ?? 'The Storyteller'} is choosing a secret
                        illustration...
                      </h2>
                      <p className="mt-1.5 font-display text-base text-[#D8C5A5]">
                        Admire your private hand below and prepare a clever illusion.
                      </p>
                    </MidnightPanel>
                  )}

                  {/* Private Hand on the Painted Velvet Tabletop */}
                  <div>
                    <div className="flex items-center justify-between mb-3">
                      <h3 className="font-fantasy text-base sm:text-lg font-bold text-[#FFF8E8] text-shadow-realm">
                        Your Hand ({gameState.myHand.length})
                      </h3>
                      {gameState.isStoryteller && (
                        <span className="rounded-full border border-[#D4BA82]/55 bg-[#131A2F]/85 backdrop-blur-xs px-3 py-1 text-xs font-bold text-[#EBD191]">
                          {selectedCardIds.length === 1
                            ? '1 card selected'
                            : 'Select 1 card for your clue'}
                        </span>
                      )}
                    </div>
                    <div className={handGridClass}>
                      {gameState.myHand.map((cardId, idx) => (
                        <CardTile
                          key={cardId}
                          cardId={cardId}
                          cardLabel={`Card ${idx + 1} of ${gameState.myHand.length}`}
                          selected={selectedCardIds.includes(cardId)}
                          selectionColor="gold"
                          interactive={gameState.isStoryteller}
                          onSelect={
                            gameState.isStoryteller
                              ? () => toggleHandCard(cardId, 1)
                              : undefined
                          }
                        />
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* ==============================================================
                  PHASE 3: CARD SUBMISSION (DECOYS)
                 ============================================================== */}
              {phase === 'CARD_SUBMISSION' && (
                <div className="space-y-6">
                  {/* Illuminated Clue Scroll */}
                  <ParchmentSheet ornate className="p-6 text-center">
                    <div className="flex items-center justify-center gap-2 font-fantasy text-xs font-bold uppercase tracking-[0.2em] text-[#713D46]">
                      <Sparkles className="h-3.5 w-3.5 text-[#B69A62]" />
                      {storyteller?.name ?? 'Storyteller'}&apos;s Clue
                    </div>
                    <blockquote className="mt-2 font-display italic text-3xl sm:text-5xl font-semibold text-[#172B27] leading-tight">
                      &ldquo;{gameState.clue}&rdquo;
                    </blockquote>

                    <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                      <span className="font-code rounded-full bg-[#202A46] border border-[#D4BA82]/60 px-3.5 py-1 text-xs font-bold text-[#EBD191]">
                        {submittedCount} / {nonStorytellers.length} illusions woven
                      </span>
                      {gameState.requiredSubmissions === 2 && !gameState.isStoryteller && (
                        <span className="rounded-full bg-[#713D46]/14 border border-[#713D46]/45 px-3.5 py-1 text-xs font-bold text-[#50242D]">
                          Select 2 cards (3-player rules)
                        </span>
                      )}
                    </div>
                  </ParchmentSheet>

                  {gameState.isStoryteller ? (
                    <MidnightPanel className="p-6 text-center">
                      <h3 className="font-display text-xl font-bold text-[#FFF8E8]">
                        Other players are weaving their decoy cards...
                      </h3>
                      <p className="mt-1 font-display text-base text-[#D8C5A5]">
                        Wait by the candlelight while everyone matches your clue.
                      </p>
                      <div className="mt-4 flex flex-wrap justify-center gap-2">
                        {nonStorytellers.map((p) => {
                          const thinking = isBotThinking(p, phase, gameState.storytellerId);
                          return (
                            <span
                              key={p.id}
                              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold ${
                                p.hasSubmitted
                                  ? 'border-[#4EA898]/70 bg-[#172B27] text-[#F8F0DF]'
                                  : 'border-[#D4BA82]/30 bg-[#0E1824] text-[#D8C5A5]/75'
                              }`}
                            >
                              <AvatarBadge
                                avatarId={p.avatar}
                                size="xs"
                                className="!h-5 !w-5"
                              />
                              {p.name}
                              {p.isBot && (
                                <span className="rounded-full border border-[#D4BA82]/45 bg-[#202A46]/90 px-1.5 py-[0.5px] font-fantasy text-[9px] font-bold uppercase tracking-wider text-[#EBD191]">
                                  Bot
                                </span>
                              )}
                              {p.hasSubmitted ? (
                                '✓'
                              ) : thinking ? (
                                <BotThinkingBadge tone="dark" variant="dots" />
                              ) : (
                                '...'
                              )}
                            </span>
                          );
                        })}
                      </div>
                    </MidnightPanel>
                  ) : myPlayer?.hasSubmitted ? (
                    <MidnightPanel className="p-6 text-center border-[#4EA898]/60">
                      <WaxSealBadge tone="forest" className="mb-2">
                        <Check className="h-3.5 w-3.5 text-[#6CC9A3]" />
                        Illusion Sealed
                      </WaxSealBadge>
                      <h3 className="font-display text-xl font-bold text-[#FFF8E8]">
                        Decoy locked in!
                      </h3>
                      <p className="mt-1 font-display text-base text-[#D8C5A5]">
                        Waiting for the rest of the table ({submittedCount}/{nonStorytellers.length}
                        )...
                      </p>
                      <div className="mt-4 flex flex-wrap justify-center gap-2">
                        {nonStorytellers.map((p) => {
                          const thinking = isBotThinking(p, phase, gameState.storytellerId);
                          return (
                            <span
                              key={p.id}
                              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold ${
                                p.hasSubmitted
                                  ? 'border-[#4EA898]/70 bg-[#172B27] text-[#F8F0DF]'
                                  : 'border-[#D4BA82]/30 bg-[#0E1824] text-[#D8C5A5]/75'
                              }`}
                            >
                              <AvatarBadge
                                avatarId={p.avatar}
                                size="xs"
                                className="!h-5 !w-5"
                              />
                              {p.name}
                              {p.isBot && (
                                <span className="rounded-full border border-[#D4BA82]/45 bg-[#202A46]/90 px-1.5 py-[0.5px] font-fantasy text-[9px] font-bold uppercase tracking-wider text-[#EBD191]">
                                  Bot
                                </span>
                              )}
                              {p.hasSubmitted ? (
                                '✓'
                              ) : thinking ? (
                                <BotThinkingBadge tone="dark" variant="dots" />
                              ) : (
                                '...'
                              )}
                            </span>
                          );
                        })}
                      </div>
                    </MidnightPanel>
                  ) : (
                    <div className="space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <h3 className="font-fantasy text-base sm:text-lg font-bold text-[#FFF8E8] text-shadow-realm">
                            Pick {gameState.requiredSubmissions}{' '}
                            {gameState.requiredSubmissions === 1 ? 'card' : 'cards'} matching the
                            clue
                          </h3>
                          <p className="text-xs text-[#E6D6BC] text-shadow-realm">
                            Selected {selectedCardIds.length} of {gameState.requiredSubmissions}
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={
                            selectedCardIds.length !== gameState.requiredSubmissions || actionBusy
                          }
                          onClick={handleSubmitDecoyCards}
                          className="wax-seal-btn hidden md:inline-flex min-h-[44px] items-center gap-2 rounded-full px-6 py-2.5 text-sm font-bold disabled:opacity-75 disabled:saturate-50 cursor-pointer"
                        >
                          {actionBusy
                            ? 'Submitting...'
                            : `Submit ${gameState.requiredSubmissions === 2 ? '2 Cards' : 'Card'}`}
                          <ArrowRight className="h-4 w-4 text-[#EBD191]" />
                        </button>
                      </div>

                      <div className={handGridClass}>
                        {gameState.myHand.map((cardId, idx) => (
                          <CardTile
                            key={cardId}
                            cardId={cardId}
                            cardLabel={`Card ${idx + 1} of ${gameState.myHand.length}`}
                            selected={selectedCardIds.includes(cardId)}
                            selectionColor="coral"
                            onSelect={() => toggleHandCard(cardId, gameState.requiredSubmissions)}
                          />
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* ==============================================================
                  PHASE 4 & 5: CARD REVEAL & VOTING
                 ============================================================== */}
              {(phase === 'CARD_REVEAL' || phase === 'VOTING') && (
                <div className="space-y-6">
                  {/* Clue & Voting Scroll */}
                  <ParchmentSheet ornate className="p-5 sm:p-6 text-center">
                    <span className="font-fantasy text-xs font-bold uppercase tracking-[0.2em] text-[#713D46]">
                      {phase === 'CARD_REVEAL' ? 'Shuffling & Revealing' : 'Time to Vote'}
                    </span>
                    <blockquote className="mt-1.5 font-display italic text-3xl sm:text-4xl font-semibold text-[#172B27]">
                      &ldquo;{gameState.clue}&rdquo;
                    </blockquote>
                    <div className="mt-3 flex flex-wrap items-center justify-center gap-3 text-xs font-bold text-[#5F4D3E]">
                      <span>
                        Storyteller:{' '}
                        <strong className="text-[#172B27]">{storyteller?.name}</strong>
                      </span>
                      <span className="text-[#B69A62]">✦</span>
                      <span className="font-code text-[#172B27]">
                        {votedCount} / {nonStorytellers.length} voted
                      </span>
                    </div>

                    {phase === 'VOTING' && !gameState.isStoryteller && !myPlayer?.hasVoted && (
                      <div className="mt-4 hidden md:flex flex-wrap items-center justify-center gap-3">
                        <button
                          type="button"
                          disabled={!selectedVoteId || actionBusy}
                          onClick={handleConfirmVote}
                          className="wax-seal-btn inline-flex min-h-[44px] items-center gap-2 rounded-full px-6 py-2.5 text-sm font-bold disabled:opacity-75 disabled:saturate-50 cursor-pointer"
                        >
                          <Vote className="h-4 w-4 text-[#EBD191]" />
                          {actionBusy ? 'Voting...' : 'Confirm Vote'}
                        </button>
                      </div>
                    )}

                    {phase === 'VOTING' && myPlayer?.hasVoted && (
                      <p className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-[#202A46] border border-[#D4BA82]/60 px-4 py-1.5 text-xs font-bold text-[#EBD191]">
                        <Check className="h-3.5 w-3.5 text-[#6CC9A3]" /> Your vote is sealed!
                        Waiting for others...
                      </p>
                    )}

                    {phase === 'VOTING' && gameState.isStoryteller && (
                      <p className="mt-3 font-display text-sm text-[#5F4D3E]">
                        As Storyteller, you watch in silence — see who recognizes your card.
                      </p>
                    )}

                    {phase === 'VOTING' &&
                      (myPlayer?.hasVoted || gameState.isStoryteller) &&
                      nonStorytellers.some((p) => isBotThinking(p, phase, gameState.storytellerId)) && (
                        <div className="mt-3 flex flex-wrap items-center justify-center gap-1.5">
                          {nonStorytellers.map((p) => {
                            const thinking = isBotThinking(p, phase, gameState.storytellerId);
                            return (
                              <span
                                key={p.id}
                                className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                                  p.hasVoted
                                    ? 'border-[#4EA898]/60 bg-[#EDF8F6] text-[#172B27]'
                                    : 'border-[#C6A76C]/70 bg-[#FFFBF2] text-[#5F4D3E]'
                                }`}
                              >
                                <span className="truncate max-w-[96px]">{p.name}</span>
                                {p.hasVoted ? (
                                  <Check className="h-3 w-3 text-[#2E7D6B]" />
                                ) : thinking ? (
                                  <BotThinkingBadge tone="light" variant="dots" />
                                ) : (
                                  '…'
                                )}
                              </span>
                            );
                          })}
                        </div>
                      )}
                  </ParchmentSheet>

                  {/* Revealed Anonymous Cards Gallery */}
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 gap-4 sm:gap-5">
                    {gameState.revealedSubmissions.map((sub, idx) => {
                      const isOwn = gameState.mySubmittedCardIds.includes(sub.cardId);
                      const canVoteCard =
                        phase === 'VOTING' &&
                        !gameState.isStoryteller &&
                        !myPlayer?.hasVoted &&
                        !isOwn;
                      const isSelected =
                        selectedVoteId === sub.submissionId ||
                        gameState.myVotedSubmissionId === sub.submissionId;

                      return (
                        <CardTile
                          key={sub.submissionId}
                          cardId={sub.cardId}
                          cardLabel={`Revealed card ${idx + 1} of ${gameState.revealedSubmissions.length}`}
                          faceDown={phase === 'CARD_REVEAL' && !revealFlipped}
                          isOwnCard={isOwn}
                          selected={isSelected}
                          selectionColor={myPlayer?.hasVoted ? 'teal' : 'coral'}
                          disabled={
                            phase === 'VOTING' &&
                            (isOwn || gameState.isStoryteller || Boolean(myPlayer?.hasVoted))
                          }
                          interactive={canVoteCard}
                          onSelect={
                            canVoteCard
                              ? () => {
                                  playSound('cardSelect');
                                  setSelectedVoteId(sub.submissionId);
                                }
                              : undefined
                          }
                        />
                      );
                    })}
                  </div>
                </div>
              )}

              {/* ==============================================================
                  PHASE 6: ROUND RESULTS
                 ============================================================== */}
              {phase === 'ROUND_RESULTS' && (
                <div className="space-y-6">
                  {gameState.lastRoundSummary && (
                    <ParchmentSheet ornate className="p-6">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                        <div>
                          <span className="font-fantasy text-xs font-bold uppercase tracking-[0.2em] text-[#713D46]">
                            Round {gameState.lastRoundSummary.roundNumber} Results
                          </span>
                          <h2 className="mt-1 font-display text-2xl sm:text-3xl font-extrabold text-[#172B27]">
                            {gameState.lastRoundSummary.outcome === 'ALL_GUESSED'
                              ? 'Everyone guessed it'
                              : gameState.lastRoundSummary.outcome === 'NONE_GUESSED'
                                ? 'Nobody guessed it'
                                : 'Sweet spot'}
                          </h2>
                          <p className="mt-1 font-display text-base text-[#5F4D3E]">
                            {gameState.lastRoundSummary.outcome === 'ALL_GUESSED'
                              ? 'The clue was too clear — Storyteller earns 0, while all other players receive +2.'
                              : gameState.lastRoundSummary.outcome === 'NONE_GUESSED'
                                ? 'The clue was too veiled — Storyteller earns 0, while all other players receive +2.'
                                : 'Some travelers found the true card — +3 to the Storyteller and each keen guesser'}
                          </p>
                          <p className="mt-2 font-display italic text-lg text-[#2E221A]">
                            Clue: &ldquo;{gameState.lastRoundSummary.clue}&rdquo;
                          </p>
                        </div>

                        {gameState.isHost ? (
                          <button
                            type="button"
                            disabled={actionBusy}
                            onClick={() => void handleNextRound()}
                            className="wax-seal-btn inline-flex min-h-[46px] items-center justify-center gap-2 rounded-full px-6 py-3 text-sm font-bold disabled:opacity-75 disabled:saturate-50 cursor-pointer shrink-0"
                          >
                            {actionBusy ? 'Advancing...' : 'Next Round'}
                            <ArrowRight className="h-4 w-4 text-[#EBD191]" />
                          </button>
                        ) : (
                          <span className="rounded-full border border-[#C6A76C]/70 bg-[#FFFBF2] px-4 py-2 text-xs font-bold text-[#5F4D3E] shrink-0">
                            Waiting for host to turn the page...
                          </span>
                        )}
                      </div>
                    </ParchmentSheet>
                  )}

                  {/* Revealed Cards with Gilded Storyteller Halo, Owners & Voter Medallions (shown BEFORE big scoreboard) */}
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 gap-4 sm:gap-5">
                    {gameState.revealedSubmissions.map((sub, idx) => {
                      const owner = sub.ownerId ? playerMap.get(sub.ownerId) ?? null : null;
                      const voters = (sub.voterIds ?? [])
                        .map((vid) => playerMap.get(vid))
                        .filter((p): p is PlayerPublicState => Boolean(p));

                      return (
                        <CardTile
                          key={sub.submissionId}
                          cardId={sub.cardId}
                          cardLabel={`Revealed card ${idx + 1} of ${gameState.revealedSubmissions.length}`}
                          interactive={false}
                          isStorytellerCard={Boolean(sub.isStoryteller)}
                          isOwnCard={sub.ownerId === gameState.myPlayerId}
                          ownerPlayer={owner}
                          voters={voters}
                        />
                      );
                    })}
                  </div>

                  {/* Prominent Illustrated Game Board (visible to both desktop & mobile without opening drawer) */}
                  <ScoreboardPanel
                    variant="featured"
                    players={activePlayers}
                    myPlayerId={gameState.myPlayerId}
                    storytellerId={gameState.storytellerId}
                    winningScore={gameState.settings.winningScore}
                    lastRoundSummary={gameState.lastRoundSummary}
                    roundHistory={gameState.roundHistory}
                    phase={phase}
                    winnerIds={gameState.winnerIds}
                    playSounds
                    liveRoundTransition={liveRoundTransition}
                  />

                  {/* Animated Chapter Score Ledger */}
                  {gameState.lastRoundSummary && (
                    <ParchmentSheet className="p-4 sm:p-5">
                      <h3 className="font-fantasy text-lg font-bold text-[#172B27] mb-3">
                        Points Earned This Round
                      </h3>
                      <div className="gold-hairline mb-3.5" />
                      <div className="grid gap-2.5 sm:grid-cols-2 min-w-0">
                        {gameState.lastRoundSummary.scoreBreakdowns.map((b, idx) => {
                          const p = playerMap.get(b.playerId);
                          if (!p) return null;
                          return (
                            <m.div
                              key={b.playerId}
                              initial={{ opacity: 0, y: 8 }}
                              animate={{ opacity: 1, y: 0 }}
                              transition={{ delay: idx * 0.05, duration: 0.25 }}
                              className="flex items-start justify-between gap-2.5 min-w-0 rounded-xl border border-[#C6A76C]/60 bg-[#FFFBF2]/92 p-3"
                            >
                              <div className="flex items-start gap-2.5 min-w-0 flex-1">
                                <AvatarBadge avatarId={p.avatar} name={p.name} size="sm" />
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                                    <span className="truncate font-display text-sm font-bold text-[#2E221A]">
                                      {p.name}
                                    </span>
                                    {p.isBot && (
                                      <span className="shrink-0 rounded-full border border-[#B69A62]/70 bg-[#F0E5CF] px-1.5 py-[1px] font-fantasy text-[9px] font-bold uppercase tracking-wider text-[#5F4D3E]">
                                        Bot
                                      </span>
                                    )}
                                  </div>
                                  <div className="mt-0.5 break-words text-xs leading-snug text-[#5F4D3E]">
                                    {b.reason}
                                  </div>
                                </div>
                              </div>
                              <div className="flex items-center gap-1.5 shrink-0 pt-0.5">
                                <span
                                  className={`font-code rounded-full px-2.5 py-0.5 text-xs font-bold border ${
                                    b.totalDelta > 0
                                      ? 'bg-[#202A46] border-[#D4BA82]/65 text-[#EBD191]'
                                      : 'bg-[#F0E5CF] border-[#C6A76C]/60 text-[#5F4D3E]'
                                  }`}
                                >
                                  +{b.totalDelta}
                                </span>
                                <span className="font-code text-sm font-bold text-[#2E221A] min-w-[2ch] text-right">
                                  {b.newScore}
                                </span>
                              </div>
                            </m.div>
                          );
                        })}
                      </div>
                    </ParchmentSheet>
                  )}
                </div>
              )}

              {/* ==============================================================
                  PHASE 7: GAME RESULTS ("The Floating Starlit Sanctuary")
                 ============================================================== */}
              {phase === 'GAME_RESULTS' && (
                <div className="space-y-6">
                  <m.div
                    initial={{ opacity: 0, y: 16 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
                  >
                    <ParchmentSheet ornate className="p-7 sm:p-10 text-center">
                      <ChapterDivider label="The Final Chapter" tone="light" className="mb-5" />

                      <div className="flex items-center justify-center gap-5 mb-4">
                        <img
                          src="/assets/characters/vesper-hero.webp"
                          alt="Vesper celebrating the champion"
                          className="hidden sm:block h-36 w-auto drop-shadow-[0_12px_20px_rgba(30,20,12,0.35)] select-none"
                          draggable={false}
                        />
                        <div className="flex flex-col items-center">
                          <div className="mb-3 flex h-16 w-16 items-center justify-center rounded-full bg-gradient-to-br from-[#F2DC9F] via-[#CFAF6B] to-[#9B7E43] border-2 border-[#FFF8E8] text-[#172B27] shadow-[0_10px_28px_rgba(155,126,67,0.48)]">
                            <Crown className="h-8 w-8" />
                          </div>
                          <span className="font-fantasy text-xs font-bold uppercase tracking-[0.22em] text-[#713D46]">
                            Tale Complete
                          </span>
                          <h2 className="mt-1.5 font-fantasy text-3xl sm:text-4xl font-bold text-[#172B27]">
                            {gameState.winnerIds.length > 1
                              ? "It's a Tie for Victory!"
                              : `${playerMap.get(gameState.winnerIds[0])?.name ?? 'Champion'} wins`}
                          </h2>
                        </div>
                      </div>

                      {/* Winner Portraits */}
                      <div className="mt-6 flex flex-wrap justify-center gap-4">
                        {gameState.winnerIds.map((wid) => {
                          const winner = playerMap.get(wid);
                          if (!winner) return null;
                          return (
                            <div
                              key={wid}
                              className="flex flex-col items-center rounded-2xl border border-[#B69A62]/80 bg-[#FFFBF2] px-7 py-5 shadow-md"
                            >
                              <AvatarBadge
                                avatarId={winner.avatar}
                                name={winner.name}
                                size="lg"
                                isStoryteller
                              />
                              <div className="mt-2.5 flex items-center gap-1.5">
                                <span className="font-display text-lg font-bold text-[#172B27]">
                                  {winner.name}
                                </span>
                                {winner.isBot && (
                                  <span className="rounded-full border border-[#B69A62]/70 bg-[#F0E5CF] px-1.5 py-[1px] font-fantasy text-[9px] font-bold uppercase tracking-wider text-[#5F4D3E]">
                                    Bot
                                  </span>
                                )}
                              </div>
                              <span className="mt-0.5 font-code text-sm font-bold text-[#713D46]">
                                {winner.score} pts
                              </span>
                            </div>
                          );
                        })}
                      </div>

                      {/* Featured Illustrated Finale Board & Tied Standings */}
                      <div className="mt-7 text-left">
                        <ScoreboardPanel
                          variant="featured"
                          players={activePlayers}
                          myPlayerId={gameState.myPlayerId}
                          storytellerId={gameState.storytellerId}
                          winningScore={gameState.settings.winningScore}
                          lastRoundSummary={gameState.lastRoundSummary}
                          roundHistory={gameState.roundHistory}
                          phase={phase}
                          winnerIds={gameState.winnerIds}
                          playSounds
                          liveRoundTransition={liveRoundTransition}
                        />
                      </div>

                      {/* Epilogue Actions */}
                      <div className="mt-8 flex flex-col items-center gap-3">
                        <div className="flex flex-wrap items-center justify-center gap-3">
                          {gameState.isHost && (
                            <button
                              type="button"
                              disabled={actionBusy}
                              onClick={() => void handlePlayAgain()}
                              className="wax-seal-btn inline-flex min-h-[46px] items-center gap-2 rounded-full px-6 py-3 text-sm font-bold disabled:opacity-75 disabled:saturate-50 cursor-pointer"
                            >
                              <RotateCcw className="h-4 w-4 text-[#EBD191]" />
                              {actionBusy ? 'Starting...' : 'Play Again'}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => void handleShareResults()}
                            disabled={sharingResults}
                            data-testid="share-results-btn"
                            className="realm-pill-btn inline-flex min-h-[46px] items-center gap-2 rounded-full px-6 py-3 text-sm font-bold disabled:opacity-60 cursor-pointer"
                          >
                            <Share2 className="h-4 w-4 text-[#EBD191]" />
                            {sharingResults ? 'Preparing…' : 'Share results'}
                          </button>
                          <button
                            type="button"
                            onClick={handleLeave}
                            className="inline-flex min-h-[46px] items-center gap-2 rounded-full border border-[#B69A62]/70 bg-[#FFFBF2] px-6 py-3 text-sm font-bold text-[#2E221A] hover:bg-[#202A46] hover:text-[#F8F0DF] transition cursor-pointer"
                          >
                            Return to Realm
                          </button>
                        </div>
                        {!gameState.isHost && (
                          <p className="font-display text-sm text-[#5F4D3E]">
                            {hostPlayer && !hostPlayer.isConnected
                              ? 'The host is currently disconnected…'
                              : 'Waiting for the host to begin a new tale…'}
                          </p>
                        )}
                      </div>
                    </ParchmentSheet>
                  </m.div>

                  {/* End-of-Game Scrollable Round Recap ("Story so far") */}
                  <StorySoFarRecap
                    roundHistory={gameState.roundHistory}
                    players={gameState.players}
                  />
                </div>
              )}
            </PageTurnShell>
          </div>

          {/* Right Desktop Sidebar: Illustrated Lantern Trail Board (hidden during results to avoid duplicate board) + Table Whispers */}
          <aside
            className={`hidden lg:flex flex-col gap-5 ${
              isLobby ? 'lg:col-span-4' : 'lg:col-span-3'
            }`}
          >
            {!isLobby && !inResults && (
              <ScoreboardPanel
                players={activePlayers}
                myPlayerId={gameState.myPlayerId}
                storytellerId={gameState.storytellerId}
                winningScore={gameState.settings.winningScore}
                lastRoundSummary={gameState.lastRoundSummary}
                roundHistory={gameState.roundHistory}
                phase={phase}
                winnerIds={gameState.winnerIds}
                playSounds={false}
                disableAnimation={false}
                liveRoundTransition={liveRoundTransition}
              />
            )}
            <RoomChatPanel
              messages={chatMessages}
              myPlayerId={gameState.myPlayerId}
              onSend={async (txt) => {
                await sendChat(txt);
              }}
            />
          </aside>
        </div>

        {/* Mobile Sticky Bottom Action Bar (clue + selection count + primary CTA) */}
        {hasMobileStickyBar && (
          <div
            data-testid="mobile-action-bar"
            className="fixed inset-x-0 bottom-0 z-40 md:hidden border-t border-[#D4BA82]/55 bg-[#0E1824]/96 backdrop-blur-md px-3.5 pt-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-[0_-10px_28px_rgba(4,10,16,0.72)]"
          >
            <div className="mx-auto flex max-w-lg items-center justify-between gap-3">
              <div className="min-w-0 flex-1">
                {isClueActionActive && (
                  <>
                    <p className="truncate font-display text-xs italic text-[#FFF8E8]">
                      {clueInput.trim() ? `“${clueInput.trim()}”` : 'Enter your clue above'}
                    </p>
                    <p className="text-[11px] font-semibold text-[#EBD191]">
                      {selectedCardIds.length} / 1 card selected
                    </p>
                  </>
                )}
                {isSubmitActionActive && (
                  <>
                    <p className="truncate font-display text-xs italic text-[#FFF8E8]">
                      &ldquo;{gameState.clue}&rdquo;
                    </p>
                    <p className="text-[11px] font-semibold text-[#EBD191]">
                      Selected {selectedCardIds.length} of {gameState.requiredSubmissions}
                    </p>
                  </>
                )}
                {isVoteActionActive && (
                  <>
                    <p className="truncate font-display text-xs italic text-[#FFF8E8]">
                      &ldquo;{gameState.clue}&rdquo;
                    </p>
                    <p className="text-[11px] font-semibold text-[#EBD191]">
                      {selectedVoteId ? '1 / 1 card chosen' : 'Select a card to vote'}
                    </p>
                  </>
                )}
              </div>

              {isClueActionActive && (
                <button
                  type="button"
                  disabled={selectedCardIds.length !== 1 || !clueInput.trim() || actionBusy}
                  onClick={() => void handleSubmitClue()}
                  className="wax-seal-btn inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-full px-4 py-2.5 text-sm font-bold disabled:opacity-75 disabled:saturate-50 cursor-pointer"
                >
                  {actionBusy ? 'Sending...' : 'Lock Clue & Card'}
                  <ArrowRight className="h-4 w-4 text-[#EBD191]" />
                </button>
              )}

              {isSubmitActionActive && (
                <button
                  type="button"
                  disabled={
                    selectedCardIds.length !== gameState.requiredSubmissions || actionBusy
                  }
                  onClick={() => void handleSubmitDecoyCards()}
                  className="wax-seal-btn inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-full px-4 py-2.5 text-sm font-bold disabled:opacity-75 disabled:saturate-50 cursor-pointer"
                >
                  {actionBusy
                    ? 'Submitting...'
                    : `Submit ${gameState.requiredSubmissions === 2 ? '2 Cards' : 'Card'}`}
                  <ArrowRight className="h-4 w-4 text-[#EBD191]" />
                </button>
              )}

              {isVoteActionActive && (
                <button
                  type="button"
                  disabled={!selectedVoteId || actionBusy}
                  onClick={() => void handleConfirmVote()}
                  className="wax-seal-btn inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-full px-4 py-2.5 text-sm font-bold disabled:opacity-75 disabled:saturate-50 cursor-pointer"
                >
                  <Vote className="h-4 w-4 text-[#EBD191]" />
                  {actionBusy ? 'Voting...' : 'Confirm Vote'}
                </button>
              )}
            </div>
          </div>
        )}

        {/* Mobile Slide-Over Drawer for Chronicle Ledger / Table Whispers (portaled above Navbar) */}
        {mobileDrawer !== 'none' &&
          typeof document !== 'undefined' &&
          createPortal(
            <div
              className="fixed inset-0 z-[60] flex items-end bg-[#080F18]/80 backdrop-blur-xs lg:hidden"
              onClick={closeMobileDrawer}
            >
              <div
                ref={mobileDrawerRef}
                role="dialog"
                aria-modal="true"
                aria-labelledby="mobile-drawer-title"
                tabIndex={-1}
                className="w-full max-h-[84vh] overflow-y-auto rounded-t-3xl border-t border-[#D4BA82]/55 bg-[#131A2F] p-4 pb-safe shadow-2xl focus:outline-none"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-center justify-between mb-3 px-1">
                  <span
                    id="mobile-drawer-title"
                    className="font-fantasy text-base font-bold text-[#F8F0DF]"
                  >
                    {mobileDrawer === 'scores' && !isLobby ? 'Lantern Trail' : 'Table Whispers'}
                  </span>
                  <button
                    type="button"
                    onClick={closeMobileDrawer}
                    aria-label="Close drawer"
                    className="flex h-11 w-11 items-center justify-center rounded-full border border-[#D4BA82]/50 bg-[#0E1824] text-[#F8F0DF] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#EBD191]"
                  >
                    <X className="h-5 w-5" />
                  </button>
                </div>

                {mobileDrawer === 'scores' && !isLobby ? (
                  <ScoreboardPanel
                    players={activePlayers}
                    myPlayerId={gameState.myPlayerId}
                    storytellerId={gameState.storytellerId}
                    winningScore={gameState.settings.winningScore}
                    lastRoundSummary={gameState.lastRoundSummary}
                    roundHistory={gameState.roundHistory}
                    phase={phase}
                    winnerIds={gameState.winnerIds}
                    playSounds={false}
                    disableAnimation
                  />
                ) : (
                  <RoomChatPanel
                    messages={chatMessages}
                    myPlayerId={gameState.myPlayerId}
                    onSend={async (txt) => {
                      await sendChat(txt);
                    }}
                  />
                )}
              </div>
            </div>,
            document.body,
          )}
      </div>
    </div>
  );
}
