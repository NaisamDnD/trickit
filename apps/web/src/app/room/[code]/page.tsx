'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { motion } from 'framer-motion';
import {
  ArrowRight,
  BookOpen,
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
  Sparkles,
  Trophy,
  UserMinus,
  Users,
  Vote,
  X,
} from 'lucide-react';
import {
  AVATAR_PRESETS,
  MAX_PLAYERS,
  MIN_PLAYERS,
  type PlayerPublicState,
  type RoomVisibility,
} from '@lick-it/shared';
import { useGame } from '@/lib/game-store';
import { AvatarBadge } from '@/components/AvatarBadge';
import { CardTile } from '@/components/CardTile';
import { ScoreboardPanel } from '@/components/ScoreboardPanel';
import { RoomChatPanel } from '@/components/RoomChatPanel';
import { LoadingScreen } from '@/components/LoadingScreen';
import {
  ChapterDivider,
  PageTurnShell,
  ParchmentSheet,
  WaxSealBadge,
  WoodlandHorizon,
} from '@/components/StorybookOrnaments';
import { playSound } from '@/lib/sound';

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

  const {
    connectionStatus,
    gameState,
    chatMessages,
    identity,
    identityLoaded,
    kickedReason,
    clearKickedReason,
    pushToast,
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
    sendChat,
  } = useGame();

  // Guest join state when arriving via invite link
  const [guestName, setGuestName] = useState('');
  const [guestAvatar, setGuestAvatar] = useState<string>(AVATAR_PRESETS[0]?.id ?? 'fox');
  const [joining, setJoining] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);
  const autoJoinAttemptedRef = useRef(false);

  // Gameplay local selections
  const [selectedCardIds, setSelectedCardIds] = useState<string[]>([]);
  const [clueInput, setClueInput] = useState('');
  const [selectedVoteId, setSelectedVoteId] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [revealFlipped, setRevealFlipped] = useState(false);

  // Mobile drawers
  const [mobileDrawer, setMobileDrawer] = useState<'none' | 'scores' | 'chat'>('none');

  // Host settings draft
  const [settingsRoomName, setSettingsRoomName] = useState('');
  const [settingsVisibility, setSettingsVisibility] = useState<RoomVisibility>('public');
  const [settingsMaxPlayers, setSettingsMaxPlayers] = useState(8);
  const [settingsWinningScore, setSettingsWinningScore] = useState(30);
  const [settingsMaxRounds, setSettingsMaxRounds] = useState<string>('');
  const [settingsAllowLateJoin, setSettingsAllowLateJoin] = useState(false);
  const [settingsTimeout, setSettingsTimeout] = useState(90);

  const secondsLeft = useCountdown(gameState?.phaseDeadlineAt ?? null);

  // Sync guest form with loaded identity
  useEffect(() => {
    if (identityLoaded) {
      if (identity.displayName) setGuestName(identity.displayName);
      if (identity.avatarId) setGuestAvatar(identity.avatarId);
    }
  }, [identityLoaded, identity.displayName, identity.avatarId]);

  // Auto-join if user already has a saved nickname and arrives at /room/[code]
  useEffect(() => {
    if (!identityLoaded || connectionStatus !== 'connected') return;
    if (gameState && gameState.roomCode === routeCode) return;
    if (kickedReason) return;
    if (!identity.displayName.trim()) return;
    if (autoJoinAttemptedRef.current) return;

    autoJoinAttemptedRef.current = true;
    setJoining(true);
    void joinRoom(routeCode).then((res) => {
      setJoining(false);
      if (!res.ok) {
        setJoinError(res.error);
      }
    });
  }, [
    identityLoaded,
    connectionStatus,
    gameState,
    routeCode,
    identity.displayName,
    joinRoom,
    kickedReason,
  ]);

  // Reset local selections on phase or round change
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

  // Keep host settings form synced with authoritative server settings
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
  }, [gameState?.settings]);

  const playerMap = useMemo(() => {
    const map = new Map<string, PlayerPublicState>();
    if (gameState) {
      for (const p of gameState.players) map.set(p.id, p);
    }
    return map;
  }, [gameState]);

  const myPlayer = gameState ? playerMap.get(gameState.myPlayerId) ?? null : null;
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
    await updateIdentity({ displayName: trimmed, avatarId: guestAvatar });
    const res = await joinRoom(routeCode, { playerName: trimmed, avatar: guestAvatar });
    setJoining(false);
    if (!res.ok) {
      setJoinError(res.error);
    }
  };

  const handleCopyInvite = async () => {
    const url = typeof window !== 'undefined' ? window.location.href : '';
    try {
      await navigator.clipboard.writeText(url);
      pushToast('Invite link copied to clipboard!', 'success');
    } catch {
      pushToast(`Room code: ${routeCode}`, 'info');
    }
  };

  const handleLeave = async () => {
    await leaveRoom();
    router.push('/');
  };

  const handleSaveHostSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsedMaxRounds = settingsMaxRounds.trim()
      ? Math.max(1, Math.min(50, Number.parseInt(settingsMaxRounds, 10)))
      : null;

    const res = await updateSettings({
      roomName: settingsRoomName.trim() || 'Dreamweaver Salon',
      visibility: settingsVisibility,
      maxPlayers: settingsMaxPlayers,
      winningScore: settingsWinningScore,
      maxRounds: Number.isNaN(parsedMaxRounds) ? null : parsedMaxRounds,
      allowLateJoin: settingsAllowLateJoin,
      turnTimeoutSeconds: settingsTimeout,
    });
    if (res.ok) {
      pushToast('Room settings updated!', 'success');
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

  const handleSubmitClue = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedCardIds.length !== 1 || !clueInput.trim() || actionBusy) return;
    setActionBusy(true);
    await submitClue(selectedCardIds[0], clueInput.trim());
    setActionBusy(false);
  };

  const handleSubmitDecoyCards = async () => {
    if (!gameState || selectedCardIds.length !== gameState.requiredSubmissions || actionBusy) {
      return;
    }
    setActionBusy(true);
    await submitCards(selectedCardIds);
    setActionBusy(false);
  };

  const handleConfirmVote = async () => {
    if (!selectedVoteId || actionBusy) return;
    setActionBusy(true);
    await castVote(selectedVoteId);
    setActionBusy(false);
  };

  // Kicked view
  if (kickedReason) {
    return (
      <div className="surface-forest relative flex-1 overflow-x-hidden px-4 py-16">
        <WoodlandHorizon />
        <div className="relative z-10 mx-auto max-w-md text-center">
          <ParchmentSheet ornate className="p-8">
            <h1 className="font-display text-2xl font-bold text-[#342820]">Removed from Table</h1>
            <p className="mt-2 font-literary text-base text-[#645244]">{kickedReason}</p>
            <Link
              href="/"
              onClick={() => clearKickedReason()}
              className="wax-seal-btn mt-6 inline-flex min-h-[44px] items-center gap-2 rounded-full px-6 py-2.5 text-sm font-bold"
            >
              Return to Cover
            </Link>
          </ParchmentSheet>
        </div>
      </div>
    );
  }

  // Joining / Connecting spinner
  if (!identityLoaded || (joining && (!gameState || gameState.roomCode !== routeCode))) {
    return (
      <LoadingScreen
        title={`Entering room ${routeCode}...`}
        subtitle="Taking your seat at the enchanted table"
      />
    );
  }

  // Direct Invite Guest Entry card if not yet joined into this room
  if (!gameState || gameState.roomCode !== routeCode) {
    return (
      <div className="surface-forest relative flex-1 flex items-center justify-center overflow-x-hidden px-4 py-12 sm:py-16">
        <WoodlandHorizon />
        <div className="relative z-10 w-full max-w-md">
          <ParchmentSheet ornate className="p-6 sm:p-8">
            <div className="flex items-center justify-between gap-2 mb-4">
              <WaxSealBadge tone="burgundy">You&apos;re Invited</WaxSealBadge>
              <span className="font-code rounded-full bg-[#172B27] border border-[#B69A62]/60 px-3.5 py-1 text-xs font-bold tracking-[0.2em] text-[#D4BA82] shadow-xs">
                {routeCode}
              </span>
            </div>

            <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-[#342820]">
              Join this LICK IT table
            </h1>
            <p className="mt-1.5 font-literary text-base text-[#645244]">
              Inscribe your name and choose a storybook portrait to take your seat.
            </p>

            {joinError && (
              <div
                role="alert"
                className="mt-4 rounded-xl border border-[#713D46]/45 bg-[#713D46]/10 px-4 py-2.5 text-sm font-medium text-[#572C34]"
              >
                {joinError}
              </div>
            )}

            <form onSubmit={handleGuestJoin} className="mt-5 space-y-5">
              <div>
                <label
                  htmlFor="invite-nickname"
                  className="block text-xs font-bold uppercase tracking-[0.14em] text-[#645244]"
                >
                  Display Name
                </label>
                <input
                  id="invite-nickname"
                  type="text"
                  maxLength={24}
                  required
                  autoFocus
                  value={guestName}
                  onChange={(e) => setGuestName(e.target.value)}
                  placeholder="Enter your nickname..."
                  className="mt-1.5 w-full rounded-xl border border-[#D8C5A5] bg-[#F7EFE0] px-4 py-3 text-base font-semibold text-[#342820] placeholder:text-[#645244]/50 focus:border-[#713D46] focus:outline-none"
                />
              </div>

              <div>
                <span className="block text-xs font-bold uppercase tracking-[0.14em] text-[#645244] mb-2.5">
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
                        className={`flex items-center justify-center rounded-full p-0.5 transition cursor-pointer ${
                          active
                            ? 'scale-110 ring-2 ring-[#B69A62] ring-offset-2 ring-offset-[#F0E5CF]'
                            : 'opacity-80 hover:opacity-100 hover:scale-105'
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
                className="wax-seal-btn w-full min-h-[48px] inline-flex items-center justify-center gap-2 rounded-full px-6 py-3.5 text-base font-bold disabled:opacity-50 cursor-pointer"
              >
                {joining ? 'Joining...' : 'Join Table'}
                <ArrowRight className="h-4 w-4" />
              </button>
            </form>

            <div className="mt-5 text-center">
              <Link
                href="/rooms"
                className="text-xs font-bold text-[#645244] hover:text-[#713D46] underline decoration-[#B69A62]/50 underline-offset-4 transition"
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
  const isLobby = phase === 'WAITING_FOR_PLAYERS' || phase === 'LOBBY';
  const canStart = activePlayers.length >= MIN_PLAYERS;

  const sortedStandings = [...activePlayers].sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.seatIndex - b.seatIndex;
  });

  return (
    <div
      className="surface-forest relative flex-1 flex flex-col overflow-x-hidden"
      style={{
        backgroundImage:
          'radial-gradient(ellipse at 50% 0%, rgba(182, 154, 98, 0.14) 0%, rgba(23, 43, 39, 0.96) 46%, rgba(15, 31, 28, 1) 100%)',
      }}
    >
      {(isLobby || phase === 'GAME_RESULTS') && <WoodlandHorizon className="opacity-85" />}

      <div className="relative z-10 mx-auto w-full max-w-7xl px-3 sm:px-6 lg:px-8 py-4 sm:py-5 pb-safe flex-1 flex flex-col gap-4 sm:gap-5">
        {/* Top Gilded Tabletop Header Bar */}
        <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#B69A62]/35 bg-[#0F1F1C]/80 backdrop-blur-md px-3.5 sm:px-5 py-3 shadow-[0_10px_28px_rgba(8,18,15,0.45)]">
          <div className="flex flex-wrap items-center gap-3 min-w-0">
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="font-display text-lg sm:text-xl font-bold text-[#F0E5CF] truncate max-w-[180px] sm:max-w-xs">
                  {gameState.settings.roomName}
                </h1>
                <span className="inline-flex items-center gap-1 rounded-full bg-[#172B27] border border-[#B69A62]/55 px-2.5 py-0.5 font-code text-xs font-bold tracking-[0.18em] text-[#D4BA82]">
                  {gameState.roomCode}
                </span>
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-medium text-[#D8C5A5]/85">
                <span className="inline-flex items-center gap-1">
                  <Users className="h-3.5 w-3.5 text-[#B69A62]" />
                  {activePlayers.length}/{gameState.settings.maxPlayers}
                </span>
                {!isLobby && (
                  <>
                    <span className="font-literary font-semibold tracking-wide text-[#D4BA82]">
                      Chapter {gameState.roundNumber}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Layers className="h-3.5 w-3.5 text-[#B69A62]" />
                      {gameState.deckRemaining} cards left
                    </span>
                  </>
                )}
                {secondsLeft !== null && !isLobby && phase !== 'GAME_RESULTS' && (
                  <span
                    className={`inline-flex items-center gap-1 font-code font-bold ${
                      secondsLeft <= 15 ? 'text-[#E8928C] animate-pulse' : 'text-[#F0E5CF]'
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
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-[#B69A62]/45 bg-[#172B27] px-3.5 py-2 text-xs font-bold text-[#F0E5CF] hover:border-[#D4BA82] hover:bg-[#223C36] transition cursor-pointer"
            >
              <Copy className="h-3.5 w-3.5 text-[#D4BA82]" />
              <span className="hidden sm:inline">Copy Invite</span>
            </button>

            {/* Mobile Chronicle & Whispers Toggles */}
            {!isLobby && (
              <>
                <button
                  type="button"
                  onClick={() =>
                    setMobileDrawer((d) => (d === 'scores' ? 'none' : 'scores'))
                  }
                  className="lg:hidden inline-flex min-h-[40px] min-w-[40px] items-center justify-center gap-1 rounded-full border border-[#B69A62]/45 bg-[#172B27] px-3 py-2 text-xs font-bold text-[#F0E5CF] hover:border-[#D4BA82] cursor-pointer"
                  aria-label="Toggle scoreboard"
                >
                  <Trophy className="h-4 w-4 text-[#D4BA82]" />
                </button>
                <button
                  type="button"
                  onClick={() => setMobileDrawer((d) => (d === 'chat' ? 'none' : 'chat'))}
                  className="lg:hidden relative inline-flex min-h-[40px] min-w-[40px] items-center justify-center gap-1 rounded-full border border-[#B69A62]/45 bg-[#172B27] px-3 py-2 text-xs font-bold text-[#F0E5CF] hover:border-[#D4BA82] cursor-pointer"
                  aria-label="Toggle chat"
                >
                  <Feather className="h-4 w-4 text-[#D4BA82]" />
                  {chatMessages.length > 0 && (
                    <span className="font-code text-[10px] font-bold text-[#D4BA82]">
                      {chatMessages.length}
                    </span>
                  )}
                </button>
              </>
            )}

            <button
              type="button"
              onClick={handleLeave}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-[#B69A62]/30 bg-[#0F1F1C] px-3.5 py-2 text-xs font-bold text-[#D8C5A5] hover:border-[#713D46] hover:text-[#F0E5CF] transition cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Leave</span>
            </button>
          </div>
        </header>

        {/* Compact Live Player Strip during Active Gameplay */}
        {!isLobby && phase !== 'GAME_RESULTS' && (
          <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
            {activePlayers.map((p) => {
              const isSt = p.id === gameState.storytellerId;
              const isDone =
                phase === 'CARD_SUBMISSION'
                  ? !isSt && p.hasSubmitted
                  : phase === 'VOTING'
                    ? !isSt && p.hasVoted
                    : false;

              return (
                <div
                  key={p.id}
                  className={`flex items-center gap-2 shrink-0 rounded-full border px-2.5 py-1 text-xs transition ${
                    isSt
                      ? 'border-[#D4BA82]/70 bg-[#223C36]/90 text-[#F7EFE0]'
                      : isDone
                        ? 'border-[#4E9F7E]/60 bg-[#172B27]/90 text-[#F0E5CF]'
                        : 'border-[#B69A62]/25 bg-[#0F1F1C]/75 text-[#D8C5A5]'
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
                  <span className="font-code text-[11px] font-bold text-[#D4BA82]">
                    {p.score}
                  </span>
                  {isDone && (
                    <span
                      className="flex h-4 w-4 items-center justify-center rounded-full bg-[#4E9F7E] text-[#0F1F1C]"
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
                  PHASE 1: LOBBY / WAITING FOR PLAYERS ("Chapter I · The Gathering")
                 ============================================================== */}
              {isLobby && (
                <div className="space-y-5">
                  <ChapterDivider label="Chapter I · The Gathering" tone="dark" />

                  {/* Open-Book Two-Page Parchment Spread */}
                  <div className="grid gap-5 xl:grid-cols-12 items-stretch">
                    {/* Left Page: Room Seal & Gathering Circle */}
                    <ParchmentSheet ornate className="xl:col-span-7 p-5 sm:p-6 flex flex-col justify-between gap-5">
                      <div className="space-y-5">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                          <div className="min-w-0">
                            <span className="font-literary text-xs font-bold uppercase tracking-[0.2em] text-[#713D46]">
                              Table Invitation
                            </span>
                            <h2 className="mt-1 font-display text-2xl sm:text-3xl font-extrabold text-[#342820] leading-tight">
                              {gameState.settings.roomName}
                            </h2>
                            <p className="mt-1 text-sm text-[#645244]">
                              Gather at least <strong>{MIN_PLAYERS} players</strong> to open the
                              storybook (up to <strong>{gameState.settings.maxPlayers}</strong>).
                            </p>
                          </div>

                          <button
                            type="button"
                            onClick={handleCopyInvite}
                            className="flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-[#B69A62] bg-[#172B27] px-5 py-3 text-[#F0E5CF] hover:border-[#D4BA82] hover:bg-[#223C36] transition cursor-pointer shrink-0 shadow-md"
                          >
                            <span className="text-[10px] font-bold uppercase tracking-[0.2em] text-[#D8C5A5]/80">
                              Room Code
                            </span>
                            <span className="font-code text-2xl sm:text-3xl font-bold tracking-[0.22em] text-[#D4BA82]">
                              {gameState.roomCode}
                            </span>
                            <span className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-[#F0E5CF]/90">
                              <Copy className="h-3 w-3 text-[#D4BA82]" /> Copy Invite Link
                            </span>
                          </button>
                        </div>

                        <div className="gold-hairline" />

                        {/* Gathering Circle */}
                        <div>
                          <div className="flex items-center justify-between gap-2 mb-3">
                            <h3 className="font-display text-lg font-bold text-[#342820]">
                              Seated Players ({activePlayers.length} / {gameState.settings.maxPlayers})
                            </h3>
                          </div>

                          <div className="grid gap-2.5 grid-cols-1">
                            {activePlayers.map((player) => (
                              <div
                                key={player.id}
                                className="flex items-center justify-between gap-2.5 rounded-xl border border-[#D8C5A5] bg-[#F7EFE0]/85 p-3 shadow-xs"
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
                                    <div className="flex items-center gap-1.5">
                                      <span className="truncate font-display font-bold text-sm text-[#342820]">
                                        {player.name}
                                      </span>
                                      {player.id === gameState.myPlayerId && (
                                        <span className="text-[10px] font-bold uppercase text-[#713D46]">
                                          (You)
                                        </span>
                                      )}
                                    </div>
                                    <span className="text-xs font-medium text-[#645244]">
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
                                        ? 'bg-[#172B27] border-[#B69A62]/60 text-[#D4BA82]'
                                        : 'bg-[#F0E5CF] border-[#D8C5A5] text-[#645244]'
                                    }`}
                                  >
                                    {player.isReady || player.isHost ? 'Ready' : 'Not Ready'}
                                  </span>
                                  {gameState.isHost && player.id !== gameState.myPlayerId && (
                                    <button
                                      type="button"
                                      onClick={() => void kickPlayer(player.id)}
                                      title={`Remove ${player.name}`}
                                      aria-label={`Remove ${player.name}`}
                                      className="flex h-8 w-8 items-center justify-center rounded-full border border-[#D8C5A5] text-[#645244] hover:border-[#713D46] hover:text-[#713D46] transition cursor-pointer"
                                    >
                                      <UserMinus className="h-3.5 w-3.5" />
                                    </button>
                                  )}
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      </div>

                      {/* Primary Lobby Action Row */}
                      <div className="pt-2 border-t border-[#D8C5A5] flex flex-wrap items-center gap-3">
                        <button
                          type="button"
                          onClick={() => void setReady(!myPlayer?.isReady)}
                          className={`inline-flex min-h-[44px] items-center gap-2 rounded-full px-5 py-2.5 text-sm font-bold transition cursor-pointer ${
                            myPlayer?.isReady
                              ? 'bg-[#172B27] text-[#D4BA82] border border-[#B69A62]/70 shadow-sm'
                              : 'border border-[#B69A62]/60 bg-[#F7EFE0] text-[#342820] hover:border-[#172B27]'
                          }`}
                        >
                          <Check className="h-4 w-4" />
                          {myPlayer?.isReady ? 'Ready!' : 'Mark Ready'}
                        </button>

                        {gameState.isHost && (
                          <button
                            type="button"
                            disabled={!canStart}
                            onClick={() => void startGame()}
                            className="wax-seal-btn inline-flex min-h-[44px] items-center gap-2 rounded-full px-6 py-2.5 text-sm font-bold disabled:opacity-45 cursor-pointer"
                          >
                            <Play className="h-4 w-4 fill-current" />
                            {canStart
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
                              <h3 className="font-display text-lg font-bold text-[#342820]">
                                Chronicle Settings
                              </h3>
                            </div>
                            <button
                              type="submit"
                              className="rounded-full bg-[#172B27] border border-[#B69A62]/60 px-3.5 py-1.5 text-xs font-bold text-[#F0E5CF] hover:bg-[#223C36] transition cursor-pointer"
                            >
                              Save Settings
                            </button>
                          </div>

                          <div className="gold-hairline" />

                          <div className="space-y-3.5">
                            <div>
                              <label className="block text-[11px] font-bold uppercase tracking-[0.14em] text-[#645244]">
                                Room Name
                              </label>
                              <input
                                type="text"
                                maxLength={40}
                                value={settingsRoomName}
                                onChange={(e) => setSettingsRoomName(e.target.value)}
                                className="mt-1 w-full rounded-xl border border-[#D8C5A5] bg-[#F7EFE0] px-3 py-2 text-sm font-semibold text-[#342820] focus:border-[#713D46] focus:outline-none"
                              />
                            </div>

                            <div>
                              <span className="block text-[11px] font-bold uppercase tracking-[0.14em] text-[#645244]">
                                Visibility
                              </span>
                              <div className="mt-1 grid grid-cols-2 gap-2">
                                <button
                                  type="button"
                                  onClick={() => setSettingsVisibility('public')}
                                  className={`flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl border py-1.5 text-xs font-bold cursor-pointer transition ${
                                    settingsVisibility === 'public'
                                      ? 'border-[#172B27] bg-[#172B27] text-[#D4BA82]'
                                      : 'border-[#D8C5A5] bg-[#F7EFE0] text-[#645244]'
                                  }`}
                                >
                                  <Globe className="h-3.5 w-3.5" /> Public
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setSettingsVisibility('private')}
                                  className={`flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl border py-1.5 text-xs font-bold cursor-pointer transition ${
                                    settingsVisibility === 'private'
                                      ? 'border-[#713D46] bg-[#713D46] text-[#F7EFE0]'
                                      : 'border-[#D8C5A5] bg-[#F7EFE0] text-[#645244]'
                                  }`}
                                >
                                  <Lock className="h-3.5 w-3.5" /> Private
                                </button>
                              </div>
                            </div>

                            <div className="grid grid-cols-2 gap-3">
                              <div>
                                <label className="block text-[11px] font-bold uppercase tracking-[0.12em] text-[#645244]">
                                  Max Players ({settingsMaxPlayers})
                                </label>
                                <input
                                  type="range"
                                  min={MIN_PLAYERS}
                                  max={MAX_PLAYERS}
                                  value={settingsMaxPlayers}
                                  onChange={(e) => setSettingsMaxPlayers(Number(e.target.value))}
                                  className="mt-2 w-full accent-[#713D46] cursor-pointer"
                                />
                              </div>

                              <div>
                                <label className="block text-[11px] font-bold uppercase tracking-[0.12em] text-[#645244]">
                                  Goal ({settingsWinningScore} pts)
                                </label>
                                <input
                                  type="range"
                                  min={10}
                                  max={60}
                                  step={5}
                                  value={settingsWinningScore}
                                  onChange={(e) => setSettingsWinningScore(Number(e.target.value))}
                                  className="mt-2 w-full accent-[#B69A62] cursor-pointer"
                                />
                              </div>
                            </div>

                            <div className="grid grid-cols-2 gap-3">
                              <div>
                                <label className="block text-[11px] font-bold uppercase tracking-[0.12em] text-[#645244]">
                                  Max Rounds
                                </label>
                                <input
                                  type="number"
                                  min={1}
                                  max={50}
                                  placeholder="Unlimited"
                                  value={settingsMaxRounds}
                                  onChange={(e) => setSettingsMaxRounds(e.target.value)}
                                  className="mt-1 w-full rounded-xl border border-[#D8C5A5] bg-[#F7EFE0] px-3 py-1.5 text-sm font-semibold text-[#342820] focus:border-[#713D46] focus:outline-none"
                                />
                              </div>

                              <div>
                                <label className="block text-[11px] font-bold uppercase tracking-[0.12em] text-[#645244]">
                                  Turn Timer ({settingsTimeout}s)
                                </label>
                                <input
                                  type="range"
                                  min={30}
                                  max={180}
                                  step={15}
                                  value={settingsTimeout}
                                  onChange={(e) => setSettingsTimeout(Number(e.target.value))}
                                  className="mt-2 w-full accent-[#172B27] cursor-pointer"
                                />
                              </div>
                            </div>

                            <label className="inline-flex items-center gap-2.5 text-xs font-semibold text-[#342820] cursor-pointer pt-1">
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
                            <h3 className="font-display text-lg font-bold text-[#342820]">
                              Chronicle Rules
                            </h3>
                          </div>
                          <div className="gold-hairline" />
                          <dl className="space-y-2.5 text-sm">
                            <div className="flex justify-between border-b border-[#D8C5A5]/60 pb-2">
                              <dt className="text-[#645244]">Visibility</dt>
                              <dd className="font-bold capitalize text-[#342820]">
                                {gameState.settings.visibility}
                              </dd>
                            </div>
                            <div className="flex justify-between border-b border-[#D8C5A5]/60 pb-2">
                              <dt className="text-[#645244]">Winning Score</dt>
                              <dd className="font-code font-bold text-[#342820]">
                                {gameState.settings.winningScore} pts
                              </dd>
                            </div>
                            <div className="flex justify-between border-b border-[#D8C5A5]/60 pb-2">
                              <dt className="text-[#645244]">Max Rounds</dt>
                              <dd className="font-bold text-[#342820]">
                                {gameState.settings.maxRounds ?? 'Unlimited'}
                              </dd>
                            </div>
                            <div className="flex justify-between border-b border-[#D8C5A5]/60 pb-2">
                              <dt className="text-[#645244]">Turn Timer</dt>
                              <dd className="font-code font-bold text-[#342820]">
                                {gameState.settings.turnTimeoutSeconds}s
                              </dd>
                            </div>
                            <div className="flex justify-between">
                              <dt className="text-[#645244]">Late Join</dt>
                              <dd className="font-bold text-[#342820]">
                                {gameState.settings.allowLateJoin ? 'Allowed' : 'Closed'}
                              </dd>
                            </div>
                          </dl>
                          <p className="font-literary italic text-sm text-[#645244] pt-1">
                            Waiting for the Host to begin the tale...
                          </p>
                        </div>
                      )}
                    </ParchmentSheet>
                  </div>
                </div>
              )}

              {/* ==============================================================
                  PHASE 2: STORYTELLER SELECTION / CLUE SUBMISSION
                 ============================================================== */}
              {(phase === 'ROUND_START' ||
                phase === 'STORYTELLER_SELECTION' ||
                phase === 'CLUE_SUBMISSION') && (
                <div className="space-y-6">
                  {gameState.isStoryteller ? (
                    <ParchmentSheet ornate className="p-5 sm:p-6">
                      <div className="flex flex-wrap items-center gap-2">
                        <WaxSealBadge tone="gold">
                          <Sparkles className="h-3.5 w-3.5" />
                          You Are the Storyteller!
                        </WaxSealBadge>
                      </div>
                      <h2 className="mt-2.5 font-display text-2xl sm:text-3xl font-extrabold text-[#342820]">
                        Pick 1 card &amp; whisper a clue
                      </h2>
                      <p className="mt-1 font-literary text-base text-[#645244]">
                        Offer a word, phrase, poem, or memory — not too obvious, not too arcane.
                      </p>

                      <form
                        onSubmit={handleSubmitClue}
                        className="mt-5 flex flex-col sm:flex-row gap-3"
                      >
                        <input
                          type="text"
                          maxLength={140}
                          value={clueInput}
                          onChange={(e) => setClueInput(e.target.value)}
                          placeholder="Type your clue (e.g. 'A forgotten childhood dream')..."
                          className="flex-1 min-h-[48px] rounded-2xl border border-[#D8C5A5] bg-[#F7EFE0] px-4 py-3 text-base font-medium text-[#342820] placeholder:text-[#645244]/50 focus:border-[#713D46] focus:outline-none"
                        />
                        <button
                          type="submit"
                          disabled={selectedCardIds.length !== 1 || !clueInput.trim() || actionBusy}
                          className="wax-seal-btn inline-flex min-h-[48px] items-center justify-center gap-2 rounded-full px-6 py-3 text-sm font-bold disabled:opacity-45 cursor-pointer shrink-0"
                        >
                          {actionBusy ? 'Sending...' : 'Lock Clue & Card'}
                          <ArrowRight className="h-4 w-4" />
                        </button>
                      </form>
                    </ParchmentSheet>
                  ) : (
                    <div className="rounded-2xl border border-[#B69A62]/40 bg-[#0F1F1C]/80 p-6 text-center shadow-[0_14px_34px_rgba(8,18,15,0.45)]">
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
                      <span className="font-literary text-xs font-bold uppercase tracking-[0.2em] text-[#D4BA82]">
                        Storyteller&apos;s Turn
                      </span>
                      <h2 className="mt-1.5 font-display text-2xl font-bold text-[#F0E5CF]">
                        {storyteller?.name ?? 'The Storyteller'} is choosing a secret illustration...
                      </h2>
                      <p className="mt-1.5 font-literary italic text-base text-[#D8C5A5]/85">
                        Admire your private hand below and prepare a clever illusion.
                      </p>
                    </div>
                  )}

                  {/* Private Hand on the Midnight Forest Tabletop */}
                  <div>
                    <div className="flex items-center justify-between mb-3">
                      <h3 className="font-display text-lg font-bold text-[#F0E5CF]">
                        Your Hand ({gameState.myHand.length})
                      </h3>
                      {gameState.isStoryteller && (
                        <span className="rounded-full border border-[#B69A62]/50 bg-[#0F1F1C]/80 px-3 py-1 text-xs font-bold text-[#D4BA82]">
                          {selectedCardIds.length === 1
                            ? '1 card selected'
                            : 'Select 1 card for your clue'}
                        </span>
                      )}
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-3.5 sm:gap-4">
                      {gameState.myHand.map((cardId) => (
                        <CardTile
                          key={cardId}
                          cardId={cardId}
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
                    <div className="flex items-center justify-center gap-2 text-xs font-bold uppercase tracking-[0.18em] text-[#713D46]">
                      <Sparkles className="h-3.5 w-3.5 text-[#B69A62]" />
                      {storyteller?.name ?? 'Storyteller'}&apos;s Clue
                    </div>
                    <blockquote className="mt-2 font-literary italic text-3xl sm:text-5xl font-semibold text-[#342820] leading-tight">
                      &ldquo;{gameState.clue}&rdquo;
                    </blockquote>

                    {/* Submission Progress */}
                    <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                      <span className="font-code rounded-full bg-[#172B27] border border-[#B69A62]/55 px-3.5 py-1 text-xs font-bold text-[#D4BA82]">
                        {submittedCount} / {nonStorytellers.length} illusions woven
                      </span>
                      {gameState.requiredSubmissions === 2 && !gameState.isStoryteller && (
                        <span className="rounded-full bg-[#713D46]/12 border border-[#713D46]/40 px-3.5 py-1 text-xs font-bold text-[#572C34]">
                          Select 2 cards (3-player rules)
                        </span>
                      )}
                    </div>
                  </ParchmentSheet>

                  {gameState.isStoryteller ? (
                    <div className="rounded-2xl border border-[#B69A62]/40 bg-[#0F1F1C]/80 p-6 text-center shadow-[0_14px_34px_rgba(8,18,15,0.45)]">
                      <h3 className="font-display text-xl font-bold text-[#F0E5CF]">
                        Other players are weaving their decoy cards...
                      </h3>
                      <p className="mt-1 font-literary italic text-base text-[#D8C5A5]/85">
                        Wait by the candlelight while everyone matches your clue.
                      </p>
                      <div className="mt-4 flex flex-wrap justify-center gap-2">
                        {nonStorytellers.map((p) => (
                          <span
                            key={p.id}
                            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold ${
                              p.hasSubmitted
                                ? 'border-[#4E9F7E]/60 bg-[#172B27] text-[#F0E5CF]'
                                : 'border-[#B69A62]/30 bg-[#0F1F1C] text-[#D8C5A5]/70'
                            }`}
                          >
                            <AvatarBadge
                              avatarId={p.avatar}
                              size="xs"
                              className="!h-5 !w-5"
                            />
                            {p.name} {p.hasSubmitted ? '✓' : '...'}
                          </span>
                        ))}
                      </div>
                    </div>
                  ) : myPlayer?.hasSubmitted ? (
                    <div className="rounded-2xl border border-[#4E9F7E]/50 bg-[#0F1F1C]/85 p-6 text-center shadow-[0_14px_34px_rgba(8,18,15,0.45)]">
                      <WaxSealBadge tone="forest" className="mb-2">
                        <Check className="h-3.5 w-3.5 text-[#4E9F7E]" />
                        Illusion Sealed
                      </WaxSealBadge>
                      <h3 className="font-display text-xl font-bold text-[#F0E5CF]">
                        Decoy locked in!
                      </h3>
                      <p className="mt-1 font-literary italic text-base text-[#D8C5A5]/85">
                        Waiting for the rest of the table ({submittedCount}/{nonStorytellers.length})...
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <h3 className="font-display text-lg font-bold text-[#F0E5CF]">
                            Pick {gameState.requiredSubmissions}{' '}
                            {gameState.requiredSubmissions === 1 ? 'card' : 'cards'} matching the clue
                          </h3>
                          <p className="text-xs text-[#D8C5A5]/80">
                            Selected {selectedCardIds.length} of {gameState.requiredSubmissions}
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={
                            selectedCardIds.length !== gameState.requiredSubmissions || actionBusy
                          }
                          onClick={handleSubmitDecoyCards}
                          className="wax-seal-btn inline-flex min-h-[44px] items-center gap-2 rounded-full px-6 py-2.5 text-sm font-bold disabled:opacity-45 cursor-pointer"
                        >
                          {actionBusy
                            ? 'Submitting...'
                            : `Submit ${gameState.requiredSubmissions === 2 ? '2 Cards' : 'Card'}`}
                          <ArrowRight className="h-4 w-4" />
                        </button>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-3.5 sm:gap-4">
                        {gameState.myHand.map((cardId) => (
                          <CardTile
                            key={cardId}
                            cardId={cardId}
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
                  <ParchmentSheet className="p-5 sm:p-6 text-center">
                    <span className="font-literary text-xs font-bold uppercase tracking-[0.2em] text-[#713D46]">
                      {phase === 'CARD_REVEAL' ? 'Shuffling & Revealing' : 'Time to Vote'}
                    </span>
                    <blockquote className="mt-1.5 font-literary italic text-3xl sm:text-4xl font-semibold text-[#342820]">
                      &ldquo;{gameState.clue}&rdquo;
                    </blockquote>
                    <div className="mt-3 flex flex-wrap items-center justify-center gap-3 text-xs font-bold text-[#645244]">
                      <span>
                        Storyteller: <strong className="text-[#342820]">{storyteller?.name}</strong>
                      </span>
                      <span className="text-[#B69A62]">✦</span>
                      <span className="font-code text-[#342820]">
                        {votedCount} / {nonStorytellers.length} voted
                      </span>
                    </div>

                    {phase === 'VOTING' && !gameState.isStoryteller && !myPlayer?.hasVoted && (
                      <div className="mt-4 flex flex-wrap items-center justify-center gap-3">
                        <button
                          type="button"
                          disabled={!selectedVoteId || actionBusy}
                          onClick={handleConfirmVote}
                          className="wax-seal-btn inline-flex min-h-[44px] items-center gap-2 rounded-full px-6 py-2.5 text-sm font-bold disabled:opacity-45 cursor-pointer"
                        >
                          <Vote className="h-4 w-4" />
                          {actionBusy ? 'Voting...' : 'Confirm Vote'}
                        </button>
                      </div>
                    )}

                    {phase === 'VOTING' && myPlayer?.hasVoted && (
                      <p className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-[#172B27] border border-[#B69A62]/55 px-4 py-1.5 text-xs font-bold text-[#D4BA82]">
                        <Check className="h-3.5 w-3.5 text-[#4E9F7E]" /> Your vote is sealed! Waiting
                        for others...
                      </p>
                    )}

                    {phase === 'VOTING' && gameState.isStoryteller && (
                      <p className="mt-3 font-literary italic text-sm text-[#645244]">
                        As Storyteller, you watch in silence — see who recognizes your card.
                      </p>
                    )}
                  </ParchmentSheet>

                  {/* Revealed Anonymous Cards Gallery */}
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 gap-4 sm:gap-5">
                    {gameState.revealedSubmissions.map((sub) => {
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
                  PHASE 6: SCORE CALCULATION / ROUND RESULTS ("End of the Chapter")
                 ============================================================== */}
              {(phase === 'SCORE_CALCULATION' || phase === 'ROUND_RESULTS') && (
                <div className="space-y-6">
                  {gameState.lastRoundSummary && (
                    <ParchmentSheet ornate className="p-6">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                        <div>
                          <span className="font-literary text-xs font-bold uppercase tracking-[0.2em] text-[#713D46]">
                            Round {gameState.lastRoundSummary.roundNumber} Results
                          </span>
                          <h2 className="mt-1 font-display text-2xl sm:text-3xl font-extrabold text-[#342820]">
                            {gameState.lastRoundSummary.outcome === 'ALL_GUESSED'
                              ? 'Everyone guessed it!'
                              : gameState.lastRoundSummary.outcome === 'NONE_GUESSED'
                                ? 'Nobody guessed it!'
                                : 'Sweet spot!'}
                          </h2>
                          <p className="mt-1 font-literary text-base text-[#645244]">
                            {gameState.lastRoundSummary.outcome === 'ALL_GUESSED'
                              ? 'The clue was too clear — Storyteller earns 0, while all other players receive +2.'
                              : gameState.lastRoundSummary.outcome === 'NONE_GUESSED'
                                ? 'The clue was too veiled — Storyteller earns 0, while all other players receive +2.'
                                : 'Some travelers found the true card — +3 to the Storyteller and each keen guesser!'}
                          </p>
                          <p className="mt-2 font-literary italic text-lg text-[#342820]">
                            Clue: &ldquo;{gameState.lastRoundSummary.clue}&rdquo;
                          </p>
                        </div>

                        {gameState.isHost ? (
                          <button
                            type="button"
                            onClick={() => void nextRound()}
                            className="wax-seal-btn inline-flex min-h-[46px] items-center justify-center gap-2 rounded-full px-6 py-3 text-sm font-bold cursor-pointer shrink-0"
                          >
                            Next Round
                            <ArrowRight className="h-4 w-4" />
                          </button>
                        ) : (
                          <span className="rounded-full border border-[#D8C5A5] bg-[#F7EFE0] px-4 py-2 text-xs font-bold text-[#645244] shrink-0">
                            Waiting for host to turn the page...
                          </span>
                        )}
                      </div>
                    </ParchmentSheet>
                  )}

                  {/* Revealed Cards with Owners & Voter Medallions */}
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 gap-4 sm:gap-5">
                    {gameState.revealedSubmissions.map((sub) => {
                      const owner = sub.ownerId ? playerMap.get(sub.ownerId) ?? null : null;
                      const voters = (sub.voterIds ?? [])
                        .map((vid) => playerMap.get(vid))
                        .filter((p): p is PlayerPublicState => Boolean(p));

                      return (
                        <CardTile
                          key={sub.submissionId}
                          cardId={sub.cardId}
                          interactive={false}
                          isStorytellerCard={Boolean(sub.isStoryteller)}
                          isOwnCard={sub.ownerId === gameState.myPlayerId}
                          ownerPlayer={owner}
                          voters={voters}
                        />
                      );
                    })}
                  </div>

                  {/* Editorial Chapter Score Ledger */}
                  {gameState.lastRoundSummary && (
                    <ParchmentSheet className="p-5">
                      <h3 className="font-display text-lg font-bold text-[#342820] mb-3">
                        Points Earned This Round
                      </h3>
                      <div className="gold-hairline mb-3.5" />
                      <div className="grid gap-2.5 sm:grid-cols-2">
                        {gameState.lastRoundSummary.scoreBreakdowns.map((b) => {
                          const p = playerMap.get(b.playerId);
                          if (!p) return null;
                          return (
                            <div
                              key={b.playerId}
                              className="flex items-center justify-between gap-3 rounded-xl border border-[#D8C5A5] bg-[#F7EFE0]/85 p-3"
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <AvatarBadge avatarId={p.avatar} name={p.name} size="sm" />
                                <div className="min-w-0">
                                  <div className="truncate font-display text-sm font-bold text-[#342820]">
                                    {p.name}
                                  </div>
                                  <div className="truncate text-xs text-[#645244]">{b.reason}</div>
                                </div>
                              </div>
                              <div className="flex items-center gap-2 shrink-0">
                                <span
                                  className={`font-code rounded-full px-2.5 py-0.5 text-xs font-bold border ${
                                    b.totalDelta > 0
                                      ? 'bg-[#172B27] border-[#B69A62]/60 text-[#D4BA82]'
                                      : 'bg-[#F0E5CF] border-[#D8C5A5] text-[#645244]'
                                  }`}
                                >
                                  +{b.totalDelta}
                                </span>
                                <span className="font-code text-sm font-bold text-[#342820] min-w-[2ch] text-right">
                                  {b.newScore}
                                </span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </ParchmentSheet>
                  )}
                </div>
              )}

              {/* ==============================================================
                  PHASE 7: GAME RESULTS ("The Final Chapter")
                 ============================================================== */}
              {phase === 'GAME_RESULTS' && (
                <div className="space-y-6">
                  <motion.div
                    initial={{ opacity: 0, y: 16 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
                  >
                    <ParchmentSheet ornate className="p-7 sm:p-10 text-center">
                      <ChapterDivider label="The Final Chapter" tone="light" className="mb-5" />

                      <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-gradient-to-br from-[#E2C88E] via-[#C6A769] to-[#9B7E47] border-2 border-[#F7EFE0] text-[#172B27] shadow-[0_10px_28px_rgba(155,126,71,0.45)]">
                        <Crown className="h-8 w-8" />
                      </div>

                      <span className="font-literary text-xs font-bold uppercase tracking-[0.22em] text-[#713D46]">
                        Tale Complete
                      </span>
                      <h2 className="mt-2 font-display text-3xl sm:text-4xl font-extrabold text-[#342820]">
                        {gameState.winnerIds.length > 1
                          ? "It's a Tie for Victory!"
                          : `${playerMap.get(gameState.winnerIds[0])?.name ?? 'Champion'} Wins!`}
                      </h2>

                      {/* Winner Portraits */}
                      <div className="mt-6 flex flex-wrap justify-center gap-4">
                        {gameState.winnerIds.map((wid) => {
                          const winner = playerMap.get(wid);
                          if (!winner) return null;
                          return (
                            <div
                              key={wid}
                              className="flex flex-col items-center rounded-2xl border border-[#B69A62]/70 bg-[#F7EFE0] px-7 py-5 shadow-md"
                            >
                              <AvatarBadge
                                avatarId={winner.avatar}
                                name={winner.name}
                                size="lg"
                                isStoryteller
                              />
                              <span className="mt-2.5 font-display text-lg font-bold text-[#342820]">
                                {winner.name}
                              </span>
                              <span className="mt-0.5 font-code text-sm font-bold text-[#713D46]">
                                {winner.score} pts
                              </span>
                            </div>
                          );
                        })}
                      </div>

                      {/* Chronicled Final Standings */}
                      <div className="mt-7 max-w-md mx-auto text-left">
                        <div className="gold-hairline mb-4" />
                        <ul className="space-y-2">
                          {sortedStandings.map((p, idx) => (
                            <li
                              key={p.id}
                              className="flex items-center justify-between gap-3 rounded-xl border border-[#D8C5A5] bg-[#F7EFE0]/75 px-3.5 py-2"
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <span className="font-literary font-bold text-sm text-[#645244] w-5">
                                  #{idx + 1}
                                </span>
                                <AvatarBadge avatarId={p.avatar} name={p.name} size="xs" />
                                <span className="truncate font-display text-sm font-semibold text-[#342820]">
                                  {p.name}
                                </span>
                              </div>
                              <span className="font-code text-sm font-bold text-[#342820]">
                                {p.score} pts
                              </span>
                            </li>
                          ))}
                        </ul>
                      </div>

                      {/* Epilogue Actions */}
                      <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
                        {gameState.isHost && (
                          <button
                            type="button"
                            onClick={() => void playAgain()}
                            className="wax-seal-btn inline-flex min-h-[46px] items-center gap-2 rounded-full px-6 py-3 text-sm font-bold cursor-pointer"
                          >
                            <RotateCcw className="h-4 w-4" />
                            Play Again
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={handleLeave}
                          className="inline-flex min-h-[46px] items-center gap-2 rounded-full border border-[#B69A62]/65 bg-[#F7EFE0] px-6 py-3 text-sm font-bold text-[#342820] hover:bg-[#172B27] hover:text-[#F0E5CF] transition cursor-pointer"
                        >
                          Return to Cover
                        </button>
                      </div>
                    </ParchmentSheet>
                  </motion.div>
                </div>
              )}
            </PageTurnShell>
          </div>

          {/* Right Desktop Sidebar: Chronicle Ledger + Table Whispers */}
          <aside
            className={`hidden lg:flex flex-col gap-5 ${
              isLobby ? 'lg:col-span-4' : 'lg:col-span-3'
            }`}
          >
            {!isLobby && (
              <ScoreboardPanel
                players={activePlayers}
                myPlayerId={gameState.myPlayerId}
                storytellerId={gameState.storytellerId}
                winningScore={gameState.settings.winningScore}
                lastRoundSummary={gameState.lastRoundSummary}
                roundHistory={gameState.roundHistory}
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

        {/* Mobile Slide-Over Drawer for Chronicle Ledger / Table Whispers */}
        {mobileDrawer !== 'none' && (
          <div
            className="fixed inset-0 z-50 flex items-end bg-[#091412]/75 backdrop-blur-xs lg:hidden"
            onClick={() => setMobileDrawer('none')}
          >
            <div
              className="w-full max-h-[84vh] overflow-y-auto rounded-t-3xl border-t border-[#B69A62]/50 bg-[#172B27] p-4 pb-safe shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between mb-3 px-1">
                <span className="font-display text-lg font-bold text-[#F0E5CF]">
                  {mobileDrawer === 'scores' ? 'Chronicle Ledger' : 'Table Whispers'}
                </span>
                <button
                  type="button"
                  onClick={() => setMobileDrawer('none')}
                  aria-label="Close drawer"
                  className="flex h-9 w-9 items-center justify-center rounded-full border border-[#B69A62]/50 bg-[#0F1F1C] text-[#F0E5CF] cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {mobileDrawer === 'scores' ? (
                <ScoreboardPanel
                  players={activePlayers}
                  myPlayerId={gameState.myPlayerId}
                  storytellerId={gameState.storytellerId}
                  winningScore={gameState.settings.winningScore}
                  lastRoundSummary={gameState.lastRoundSummary}
                  roundHistory={gameState.roundHistory}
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
          </div>
        )}
      </div>
    </div>
  );
}
