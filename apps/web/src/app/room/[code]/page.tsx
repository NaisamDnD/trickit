'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { motion } from 'framer-motion';
import {
  ArrowRight,
  Check,
  Clock,
  Copy,
  Crown,
  Globe,
  Layers,
  Lock,
  LogOut,
  MessageCircle,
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
      <div className="mx-auto max-w-md px-4 py-16 text-center">
        <div className="rounded-3xl border border-sand bg-surface p-8 shadow-panel">
          <h1 className="font-display text-2xl font-bold text-ink">Removed from Table</h1>
          <p className="mt-2 text-sm text-plum/85">{kickedReason}</p>
          <Link
            href="/"
            onClick={() => clearKickedReason()}
            className="mt-6 inline-flex items-center gap-2 rounded-full bg-coral px-6 py-2.5 text-sm font-bold text-canvas"
          >
            Back to Home
          </Link>
        </div>
      </div>
    );
  }

  // Joining / Connecting spinner
  if (!identityLoaded || (joining && (!gameState || gameState.roomCode !== routeCode))) {
    return <LoadingScreen title={`Entering room ${routeCode}...`} subtitle="Taking your seat at the table" />;
  }

  // Instant Guest Entry card if not yet joined into this room
  if (!gameState || gameState.roomCode !== routeCode) {
    return (
      <div className="mx-auto w-full max-w-md px-4 py-12 sm:py-16">
        <div className="rounded-3xl border border-sand bg-surface/90 p-6 sm:p-8 shadow-panel">
          <div className="flex items-center justify-between gap-2 mb-4">
            <span className="text-xs font-bold uppercase tracking-[0.14em] text-coral">
              You&apos;re Invited
            </span>
            <span className="font-code rounded-full bg-canvas border border-sand px-3 py-1 text-xs font-bold tracking-widest text-ink">
              {routeCode}
            </span>
          </div>

          <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-ink">
            Join this LICK IT table
          </h1>
          <p className="mt-1.5 text-sm text-plum/80">
            Pick a display name and avatar to jump right in — no account required.
          </p>

          {joinError && (
            <div
              role="alert"
              className="mt-4 rounded-2xl border border-coral/40 bg-[#FFF2EF] px-4 py-2.5 text-sm font-medium text-ink"
            >
              {joinError}
            </div>
          )}

          <form onSubmit={handleGuestJoin} className="mt-5 space-y-4">
            <div>
              <label
                htmlFor="invite-nickname"
                className="block text-xs font-bold uppercase tracking-wider text-plum/80"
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
                className="mt-1.5 w-full rounded-2xl border border-sand bg-canvas px-4 py-3 text-base font-semibold text-ink focus:border-coral focus:outline-none"
              />
            </div>

            <div>
              <span className="block text-xs font-bold uppercase tracking-wider text-plum/80 mb-2">
                Choose Avatar
              </span>
              <div className="flex flex-wrap gap-2">
                {AVATAR_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => {
                      setGuestAvatar(preset.id);
                      playSound('cardSelect');
                    }}
                    className={`flex h-10 w-10 items-center justify-center rounded-full border-2 text-lg transition cursor-pointer ${
                      guestAvatar === preset.id
                        ? 'border-coral scale-110 ring-2 ring-coral/25'
                        : 'border-sand hover:scale-105'
                    }`}
                    style={{ backgroundColor: preset.bgColor }}
                    title={preset.name}
                  >
                    {preset.emoji}
                  </button>
                ))}
              </div>
            </div>

            <button
              type="submit"
              disabled={joining || connectionStatus !== 'connected'}
              className="w-full inline-flex items-center justify-center gap-2 rounded-full bg-coral px-6 py-3.5 text-base font-bold text-canvas shadow-card hover:brightness-105 disabled:opacity-50 transition cursor-pointer"
            >
              {joining ? 'Joining...' : 'Join Table'}
              <ArrowRight className="h-4 w-4" />
            </button>
          </form>

          <div className="mt-4 text-center">
            <Link href="/rooms" className="text-xs font-bold text-plum/70 hover:text-coral">
              Or browse other public rooms
            </Link>
          </div>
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

  return (
    <div className="mx-auto w-full max-w-7xl px-3 sm:px-6 lg:px-8 py-4 sm:py-6 pb-safe flex-1 flex flex-col gap-5">
      {/* Top Room Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-sand bg-surface/85 px-4 py-3 shadow-panel">
        <div className="flex flex-wrap items-center gap-3 min-w-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="font-display text-lg sm:text-xl font-bold text-ink truncate max-w-[200px] sm:max-w-xs">
                {gameState.settings.roomName}
              </h1>
              <span className="inline-flex items-center gap-1 rounded-full bg-canvas border border-sand px-2.5 py-0.5 font-code text-xs font-bold tracking-[0.16em] text-ink">
                {gameState.roomCode}
              </span>
            </div>
            <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-semibold text-plum/75">
              <span>
                <Users className="inline h-3.5 w-3.5 mr-1 text-teal" />
                {activePlayers.length}/{gameState.settings.maxPlayers}
              </span>
              {!isLobby && (
                <>
                  <span className="font-code">Round {gameState.roundNumber}</span>
                  <span>
                    <Layers className="inline h-3.5 w-3.5 mr-1 text-lavender" />
                    {gameState.deckRemaining} left
                  </span>
                </>
              )}
              {secondsLeft !== null && !isLobby && phase !== 'GAME_RESULTS' && (
                <span
                  className={`inline-flex items-center gap-1 font-code font-bold ${
                    secondsLeft <= 15 ? 'text-coral animate-pulse' : 'text-ink'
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
            className="inline-flex items-center gap-1.5 rounded-full border border-sand bg-canvas px-3.5 py-2 text-xs font-bold text-ink hover:border-coral transition cursor-pointer"
          >
            <Copy className="h-3.5 w-3.5 text-coral" />
            <span className="hidden sm:inline">Copy Invite</span>
          </button>

          {/* Mobile Scoreboard & Chat Toggles */}
          {!isLobby && (
            <>
              <button
                type="button"
                onClick={() =>
                  setMobileDrawer((d) => (d === 'scores' ? 'none' : 'scores'))
                }
                className="lg:hidden inline-flex items-center gap-1 rounded-full border border-sand bg-canvas px-3 py-2 text-xs font-bold text-ink cursor-pointer"
                aria-label="Toggle scoreboard"
              >
                <Trophy className="h-3.5 w-3.5 text-gold" />
              </button>
              <button
                type="button"
                onClick={() => setMobileDrawer((d) => (d === 'chat' ? 'none' : 'chat'))}
                className="lg:hidden relative inline-flex items-center gap-1 rounded-full border border-sand bg-canvas px-3 py-2 text-xs font-bold text-ink cursor-pointer"
                aria-label="Toggle chat"
              >
                <MessageCircle className="h-3.5 w-3.5 text-lavender" />
                {chatMessages.length > 0 && (
                  <span className="font-code text-[10px] text-coral">{chatMessages.length}</span>
                )}
              </button>
            </>
          )}

          <button
            type="button"
            onClick={handleLeave}
            className="inline-flex items-center gap-1.5 rounded-full border border-sand bg-canvas px-3.5 py-2 text-xs font-bold text-plum hover:text-coral hover:border-coral/40 transition cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Leave</span>
          </button>
        </div>
      </div>

      {/* Main Responsive Grid */}
      <div className="grid gap-6 lg:grid-cols-12 items-start flex-1">
        {/* Primary Table Area */}
        <div className={`${isLobby ? 'lg:col-span-8' : 'lg:col-span-9'} space-y-6 min-w-0`}>
          {/* ==============================================================
              PHASE 1: LOBBY / WAITING FOR PLAYERS
             ============================================================== */}
          {isLobby && (
            <div className="space-y-6">
              {/* Invite Hero Banner */}
              <div className="rounded-3xl border border-sand bg-gradient-to-br from-surface via-canvas to-surface p-6 shadow-panel">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <span className="text-xs font-bold uppercase tracking-[0.14em] text-teal">
                      Gathering Players
                    </span>
                    <h2 className="mt-1 font-display text-2xl sm:text-3xl font-extrabold text-ink">
                      Share your room code to begin
                    </h2>
                    <p className="mt-1 text-sm text-plum/80">
                      Need at least <strong>{MIN_PLAYERS} players</strong> to start. Supports up to{' '}
                      <strong>{gameState.settings.maxPlayers}</strong> players!
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleCopyInvite}
                    className="flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-coral/50 bg-canvas px-6 py-3 hover:border-coral transition cursor-pointer shrink-0"
                  >
                    <span className="text-[10px] font-bold uppercase tracking-widest text-plum/60">
                      Room Code
                    </span>
                    <span className="font-code text-2xl sm:text-3xl font-bold tracking-[0.22em] text-ink">
                      {gameState.roomCode}
                    </span>
                    <span className="mt-1 inline-flex items-center gap-1 text-[11px] font-bold text-coral">
                      <Copy className="h-3 w-3" /> Click to copy link
                    </span>
                  </button>
                </div>

                {/* Action Row */}
                <div className="mt-6 flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={() => void setReady(!myPlayer?.isReady)}
                    className={`inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-sm font-bold transition cursor-pointer ${
                      myPlayer?.isReady
                        ? 'bg-teal text-canvas shadow-sm'
                        : 'border border-sand bg-canvas text-ink hover:border-teal'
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
                      className="inline-flex items-center gap-2 rounded-full bg-coral px-6 py-2.5 text-sm font-bold text-canvas shadow-card hover:brightness-105 disabled:opacity-45 transition cursor-pointer"
                    >
                      <Play className="h-4 w-4 fill-current" />
                      {canStart
                        ? 'Start Game'
                        : `Waiting for ${MIN_PLAYERS - activePlayers.length} more...`}
                    </button>
                  )}
                </div>
              </div>

              {/* Player Grid */}
              <div className="rounded-3xl border border-sand bg-surface/80 p-5 shadow-panel">
                <h3 className="font-display text-lg font-bold text-ink mb-4">
                  Seated Players ({activePlayers.length} / {gameState.settings.maxPlayers})
                </h3>
                <div className="grid gap-3 sm:grid-cols-2">
                  {activePlayers.map((player) => (
                    <div
                      key={player.id}
                      className="flex items-center justify-between gap-3 rounded-2xl border border-sand bg-canvas p-3"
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
                            <span className="truncate font-bold text-sm text-ink">
                              {player.name}
                            </span>
                            {player.id === gameState.myPlayerId && (
                              <span className="text-[10px] font-bold uppercase text-coral">
                                (You)
                              </span>
                            )}
                          </div>
                          <span className="text-xs font-semibold text-plum/65">
                            {player.isHost ? 'Host' : player.isReady ? 'Ready to play' : 'Waiting'}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                            player.isReady || player.isHost
                              ? 'bg-teal/15 text-teal'
                              : 'bg-surface text-plum/60'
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
                            className="flex h-7 w-7 items-center justify-center rounded-full border border-sand text-plum/70 hover:border-coral hover:text-coral transition cursor-pointer"
                          >
                            <UserMinus className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Host Settings Panel */}
              {gameState.isHost && (
                <form
                  onSubmit={handleSaveHostSettings}
                  className="rounded-3xl border border-sand bg-surface/80 p-5 shadow-panel space-y-4"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Settings2 className="h-4 w-4 text-coral" />
                      <h3 className="font-display text-lg font-bold text-ink">Room Settings</h3>
                    </div>
                    <button
                      type="submit"
                      className="rounded-full bg-ink px-4 py-1.5 text-xs font-bold text-canvas hover:bg-coral transition cursor-pointer"
                    >
                      Save Settings
                    </button>
                  </div>

                  <div className="grid gap-4 sm:grid-cols-2">
                    <div>
                      <label className="block text-xs font-bold uppercase tracking-wider text-plum/75">
                        Room Name
                      </label>
                      <input
                        type="text"
                        maxLength={40}
                        value={settingsRoomName}
                        onChange={(e) => setSettingsRoomName(e.target.value)}
                        className="mt-1 w-full rounded-xl border border-sand bg-canvas px-3 py-2 text-sm font-semibold text-ink focus:border-coral focus:outline-none"
                      />
                    </div>

                    <div>
                      <span className="block text-xs font-bold uppercase tracking-wider text-plum/75">
                        Visibility
                      </span>
                      <div className="mt-1 grid grid-cols-2 gap-1.5">
                        <button
                          type="button"
                          onClick={() => setSettingsVisibility('public')}
                          className={`flex items-center justify-center gap-1 rounded-xl border py-2 text-xs font-bold cursor-pointer ${
                            settingsVisibility === 'public'
                              ? 'border-teal bg-teal/15 text-teal'
                              : 'border-sand bg-canvas text-plum'
                          }`}
                        >
                          <Globe className="h-3.5 w-3.5" /> Public
                        </button>
                        <button
                          type="button"
                          onClick={() => setSettingsVisibility('private')}
                          className={`flex items-center justify-center gap-1 rounded-xl border py-2 text-xs font-bold cursor-pointer ${
                            settingsVisibility === 'private'
                              ? 'border-lavender bg-lavender/15 text-lavender'
                              : 'border-sand bg-canvas text-plum'
                          }`}
                        >
                          <Lock className="h-3.5 w-3.5" /> Private
                        </button>
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-bold uppercase tracking-wider text-plum/75">
                        Max Players ({settingsMaxPlayers})
                      </label>
                      <input
                        type="range"
                        min={MIN_PLAYERS}
                        max={MAX_PLAYERS}
                        value={settingsMaxPlayers}
                        onChange={(e) => setSettingsMaxPlayers(Number(e.target.value))}
                        className="mt-2 w-full accent-coral cursor-pointer"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-bold uppercase tracking-wider text-plum/75">
                        Winning Score ({settingsWinningScore} pts)
                      </label>
                      <input
                        type="range"
                        min={10}
                        max={60}
                        step={5}
                        value={settingsWinningScore}
                        onChange={(e) => setSettingsWinningScore(Number(e.target.value))}
                        className="mt-2 w-full accent-gold cursor-pointer"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-bold uppercase tracking-wider text-plum/75">
                        Max Rounds (optional)
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={50}
                        placeholder="Unlimited"
                        value={settingsMaxRounds}
                        onChange={(e) => setSettingsMaxRounds(e.target.value)}
                        className="mt-1 w-full rounded-xl border border-sand bg-canvas px-3 py-2 text-sm font-semibold text-ink focus:border-coral focus:outline-none"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-bold uppercase tracking-wider text-plum/75">
                        Turn Timer ({settingsTimeout}s)
                      </label>
                      <input
                        type="range"
                        min={30}
                        max={180}
                        step={15}
                        value={settingsTimeout}
                        onChange={(e) => setSettingsTimeout(Number(e.target.value))}
                        className="mt-2 w-full accent-teal cursor-pointer"
                      />
                    </div>
                  </div>

                  <label className="inline-flex items-center gap-2.5 text-sm font-semibold text-ink cursor-pointer">
                    <input
                      type="checkbox"
                      checked={settingsAllowLateJoin}
                      onChange={(e) => setSettingsAllowLateJoin(e.target.checked)}
                      className="h-4 w-4 rounded accent-coral"
                    />
                    Allow late join as spectator / next round
                  </label>
                </form>
              )}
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
                <div className="rounded-3xl border-2 border-gold/60 bg-gradient-to-br from-[#FFF9EB] via-canvas to-surface p-5 sm:p-6 shadow-panel">
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.14em] text-gold">
                    <Sparkles className="h-4 w-4" />
                    You Are the Storyteller!
                  </div>
                  <h2 className="mt-1 font-display text-2xl sm:text-3xl font-extrabold text-ink">
                    Pick 1 card &amp; whisper a clue
                  </h2>
                  <p className="mt-1 text-sm text-plum/85">
                    Give a word, phrase, movie quote, or mood. Not too obvious, not too obscure!
                  </p>

                  <form onSubmit={handleSubmitClue} className="mt-5 flex flex-col sm:flex-row gap-3">
                    <input
                      type="text"
                      maxLength={140}
                      value={clueInput}
                      onChange={(e) => setClueInput(e.target.value)}
                      placeholder="Type your clue (e.g. 'A forgotten childhood dream')..."
                      className="flex-1 rounded-2xl border border-sand bg-canvas px-4 py-3 text-base font-medium text-ink placeholder:text-plum/45 focus:border-coral focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={selectedCardIds.length !== 1 || !clueInput.trim() || actionBusy}
                      className="inline-flex items-center justify-center gap-2 rounded-full bg-coral px-6 py-3 text-sm font-bold text-canvas shadow-card hover:brightness-105 disabled:opacity-45 transition cursor-pointer shrink-0"
                    >
                      {actionBusy ? 'Sending...' : 'Lock Clue & Card'}
                      <ArrowRight className="h-4 w-4" />
                    </button>
                  </form>
                </div>
              ) : (
                <div className="rounded-3xl border border-sand bg-surface/85 p-6 shadow-panel text-center">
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
                  <span className="text-xs font-bold uppercase tracking-[0.14em] text-gold">
                    Storyteller&apos;s Turn
                  </span>
                  <h2 className="mt-1 font-display text-2xl font-bold text-ink">
                    {storyteller?.name ?? 'The Storyteller'} is choosing a card &amp; clue...
                  </h2>
                  <p className="mt-1.5 text-sm text-plum/80">
                    Browse your hand below so you&apos;re ready to pick a clever decoy!
                  </p>
                </div>
              )}

              {/* Private Hand */}
              <div>
                <div className="flex items-center justify-between mb-3">
                  <h3 className="font-display text-lg font-bold text-ink">
                    Your Hand ({gameState.myHand.length})
                  </h3>
                  {gameState.isStoryteller && (
                    <span className="text-xs font-bold text-coral">
                      {selectedCardIds.length === 1
                        ? '1 card selected'
                        : 'Select 1 card for your clue'}
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-3 sm:gap-4">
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
              {/* Prominent Clue Banner */}
              <div className="rounded-3xl border border-sand bg-surface p-6 shadow-panel text-center">
                <div className="flex items-center justify-center gap-2 text-xs font-bold uppercase tracking-[0.14em] text-plum/70">
                  <Sparkles className="h-3.5 w-3.5 text-gold" />
                  {storyteller?.name ?? 'Storyteller'}&apos;s Clue
                </div>
                <blockquote className="mt-2 font-display italic text-2xl sm:text-4xl font-bold text-ink leading-snug">
                  &ldquo;{gameState.clue}&rdquo;
                </blockquote>

                {/* Submission Progress */}
                <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                  <span className="font-code rounded-full bg-canvas border border-sand px-3 py-1 text-xs font-bold text-ink">
                    {submittedCount} / {nonStorytellers.length} submitted
                  </span>
                  {gameState.requiredSubmissions === 2 && !gameState.isStoryteller && (
                    <span className="rounded-full bg-gold/25 border border-gold/50 px-3 py-1 text-xs font-bold text-ink">
                      Select 2 cards (3-player rules)
                    </span>
                  )}
                </div>
              </div>

              {gameState.isStoryteller ? (
                <div className="rounded-3xl border border-sand bg-canvas p-6 text-center shadow-panel">
                  <h3 className="font-display text-xl font-bold text-ink">
                    Other players are choosing decoy cards...
                  </h3>
                  <p className="mt-1 text-sm text-plum/80">
                    Sit tight while everyone tries to match your clue!
                  </p>
                  <div className="mt-4 flex flex-wrap justify-center gap-2">
                    {nonStorytellers.map((p) => (
                      <span
                        key={p.id}
                        className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold ${
                          p.hasSubmitted
                            ? 'border-teal/40 bg-teal/15 text-teal'
                            : 'border-sand bg-surface text-plum/70'
                        }`}
                      >
                        <AvatarBadge avatarId={p.avatar} size="xs" className="!h-5 !w-5 !text-xs" />
                        {p.name} {p.hasSubmitted ? '✓' : '...'}
                      </span>
                    ))}
                  </div>
                </div>
              ) : myPlayer?.hasSubmitted ? (
                <div className="rounded-3xl border border-teal/40 bg-[#EDF8F6] p-6 text-center shadow-panel">
                  <h3 className="font-display text-xl font-bold text-ink">
                    Decoy locked in!
                  </h3>
                  <p className="mt-1 text-sm text-plum/85">
                    Waiting for the rest of the table ({submittedCount}/{nonStorytellers.length})...
                  </p>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 className="font-display text-lg font-bold text-ink">
                        Pick {gameState.requiredSubmissions}{' '}
                        {gameState.requiredSubmissions === 1 ? 'card' : 'cards'} matching the clue
                      </h3>
                      <p className="text-xs text-plum/75">
                        Selected {selectedCardIds.length} of {gameState.requiredSubmissions}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={
                        selectedCardIds.length !== gameState.requiredSubmissions || actionBusy
                      }
                      onClick={handleSubmitDecoyCards}
                      className="inline-flex items-center gap-2 rounded-full bg-coral px-6 py-2.5 text-sm font-bold text-canvas shadow-card hover:brightness-105 disabled:opacity-45 transition cursor-pointer"
                    >
                      {actionBusy
                        ? 'Submitting...'
                        : `Submit ${gameState.requiredSubmissions === 2 ? '2 Cards' : 'Card'}`}
                      <ArrowRight className="h-4 w-4" />
                    </button>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-3 sm:gap-4">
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
              {/* Clue & Voting Header */}
              <div className="rounded-3xl border border-sand bg-surface p-5 sm:p-6 shadow-panel text-center">
                <span className="text-xs font-bold uppercase tracking-[0.14em] text-gold">
                  {phase === 'CARD_REVEAL' ? 'Shuffling & Revealing' : 'Time to Vote'}
                </span>
                <blockquote className="mt-1.5 font-display italic text-2xl sm:text-3xl font-bold text-ink">
                  &ldquo;{gameState.clue}&rdquo;
                </blockquote>
                <div className="mt-3 flex flex-wrap items-center justify-center gap-3 text-xs font-bold text-plum/80">
                  <span>
                    Storyteller: <strong className="text-ink">{storyteller?.name}</strong>
                  </span>
                  <span>·</span>
                  <span className="font-code">
                    {votedCount} / {nonStorytellers.length} voted
                  </span>
                </div>

                {phase === 'VOTING' && !gameState.isStoryteller && !myPlayer?.hasVoted && (
                  <div className="mt-4 flex flex-wrap items-center justify-center gap-3">
                    <button
                      type="button"
                      disabled={!selectedVoteId || actionBusy}
                      onClick={handleConfirmVote}
                      className="inline-flex items-center gap-2 rounded-full bg-coral px-6 py-2.5 text-sm font-bold text-canvas shadow-card hover:brightness-105 disabled:opacity-45 transition cursor-pointer"
                    >
                      <Vote className="h-4 w-4" />
                      {actionBusy ? 'Voting...' : 'Confirm Vote'}
                    </button>
                  </div>
                )}

                {phase === 'VOTING' && myPlayer?.hasVoted && (
                  <p className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-teal/15 px-3.5 py-1 text-xs font-bold text-teal">
                    <Check className="h-3.5 w-3.5" /> Your vote is locked in! Waiting for others...
                  </p>
                )}

                {phase === 'VOTING' && gameState.isStoryteller && (
                  <p className="mt-3 text-xs font-semibold text-plum/75">
                    As Storyteller, you don&apos;t vote — watch who spots your card!
                  </p>
                )}
              </div>

              {/* Revealed Anonymous Cards Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4 sm:gap-5">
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
                      disabled={phase === 'VOTING' && (isOwn || gameState.isStoryteller || Boolean(myPlayer?.hasVoted))}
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
              PHASE 6: SCORE CALCULATION / ROUND RESULTS
             ============================================================== */}
          {(phase === 'SCORE_CALCULATION' || phase === 'ROUND_RESULTS') && (
            <div className="space-y-6">
              {gameState.lastRoundSummary && (
                <div className="rounded-3xl border border-sand bg-gradient-to-br from-[#FFF9EB] via-surface to-canvas p-6 shadow-panel">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div>
                      <span className="text-xs font-bold uppercase tracking-[0.14em] text-gold">
                        Round {gameState.lastRoundSummary.roundNumber} Results
                      </span>
                      <h2 className="mt-1 font-display text-2xl sm:text-3xl font-extrabold text-ink">
                        {gameState.lastRoundSummary.outcome === 'ALL_GUESSED'
                          ? 'Everyone guessed it!'
                          : gameState.lastRoundSummary.outcome === 'NONE_GUESSED'
                            ? 'Nobody guessed it!'
                            : 'Sweet spot!'}
                      </h2>
                      <p className="mt-1 text-sm text-plum/85">
                        {gameState.lastRoundSummary.outcome === 'ALL_GUESSED'
                          ? 'The clue was too obvious — Storyteller gets 0, everyone else earns +2.'
                          : gameState.lastRoundSummary.outcome === 'NONE_GUESSED'
                            ? 'The clue was too mysterious — Storyteller gets 0, everyone else earns +2.'
                            : 'Some players found the Storyteller’s card — +3 to the Storyteller and each correct guesser!'}
                      </p>
                      <p className="mt-2 font-display italic text-base text-ink">
                        Clue: &ldquo;{gameState.lastRoundSummary.clue}&rdquo;
                      </p>
                    </div>

                    {gameState.isHost ? (
                      <button
                        type="button"
                        onClick={() => void nextRound()}
                        className="inline-flex items-center justify-center gap-2 rounded-full bg-coral px-6 py-3 text-sm font-bold text-canvas shadow-card hover:brightness-105 transition cursor-pointer shrink-0"
                      >
                        Next Round
                        <ArrowRight className="h-4 w-4" />
                      </button>
                    ) : (
                      <span className="rounded-full border border-sand bg-canvas px-4 py-2 text-xs font-bold text-plum/75 shrink-0">
                        Waiting for host to continue...
                      </span>
                    )}
                  </div>
                </div>
              )}

              {/* Revealed Cards with Owners & Voter Chips */}
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4 sm:gap-5">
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

              {/* Per-Player Point Breakdown */}
              {gameState.lastRoundSummary && (
                <div className="rounded-3xl border border-sand bg-surface/80 p-5 shadow-panel">
                  <h3 className="font-display text-lg font-bold text-ink mb-3">
                    Points Earned This Round
                  </h3>
                  <div className="grid gap-2.5 sm:grid-cols-2">
                    {gameState.lastRoundSummary.scoreBreakdowns.map((b) => {
                      const p = playerMap.get(b.playerId);
                      if (!p) return null;
                      return (
                        <div
                          key={b.playerId}
                          className="flex items-center justify-between gap-3 rounded-2xl border border-sand bg-canvas p-3"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <AvatarBadge avatarId={p.avatar} name={p.name} size="sm" />
                            <div className="min-w-0">
                              <div className="truncate text-sm font-bold text-ink">{p.name}</div>
                              <div className="truncate text-xs text-plum/70">{b.reason}</div>
                            </div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span
                              className={`font-code rounded-full px-2.5 py-0.5 text-xs font-bold ${
                                b.totalDelta > 0
                                  ? 'bg-teal/15 text-teal'
                                  : 'bg-surface text-plum/60'
                              }`}
                            >
                              +{b.totalDelta}
                            </span>
                            <span className="font-code text-sm font-bold text-ink">
                              {b.newScore}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ==============================================================
              PHASE 7: GAME RESULTS (VICTORY PODIUM)
             ============================================================== */}
          {phase === 'GAME_RESULTS' && (
            <div className="space-y-6">
              <motion.div
                initial={{ opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                className="rounded-3xl border-2 border-gold/60 bg-gradient-to-br from-[#FFF8E6] via-canvas to-surface p-8 text-center shadow-panel"
              >
                <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-gold text-ink shadow-md">
                  <Crown className="h-8 w-8" />
                </div>
                <span className="text-xs font-bold uppercase tracking-[0.16em] text-coral">
                  Game Complete
                </span>
                <h2 className="mt-2 font-display text-3xl sm:text-4xl font-extrabold text-ink">
                  {gameState.winnerIds.length > 1
                    ? "It's a Tie for Victory!"
                    : `${playerMap.get(gameState.winnerIds[0])?.name ?? 'Champion'} Wins!`}
                </h2>

                {/* Winner Avatars */}
                <div className="mt-5 flex flex-wrap justify-center gap-4">
                  {gameState.winnerIds.map((wid) => {
                    const winner = playerMap.get(wid);
                    if (!winner) return null;
                    return (
                      <div
                        key={wid}
                        className="flex flex-col items-center rounded-2xl border border-gold/50 bg-canvas px-6 py-4 shadow-sm"
                      >
                        <AvatarBadge
                          avatarId={winner.avatar}
                          name={winner.name}
                          size="lg"
                          isStoryteller
                        />
                        <span className="mt-2 font-display text-lg font-bold text-ink">
                          {winner.name}
                        </span>
                        <span className="font-code text-sm font-bold text-teal">
                          {winner.score} pts
                        </span>
                      </div>
                    );
                  })}
                </div>

                {/* Actions */}
                <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
                  {gameState.isHost && (
                    <button
                      type="button"
                      onClick={() => void playAgain()}
                      className="inline-flex items-center gap-2 rounded-full bg-coral px-6 py-3 text-sm font-bold text-canvas shadow-card hover:brightness-105 transition cursor-pointer"
                    >
                      <RotateCcw className="h-4 w-4" />
                      Play Again
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleLeave}
                    className="inline-flex items-center gap-2 rounded-full border border-sand bg-canvas px-6 py-3 text-sm font-bold text-ink hover:bg-surface transition cursor-pointer"
                  >
                    Back to Home
                  </button>
                </div>
              </motion.div>
            </div>
          )}
        </div>

        {/* Right Desktop Sidebar: Scoreboard + Table Chat */}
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

      {/* Mobile Collapsible Drawer for Scoreboard / Chat */}
      {mobileDrawer !== 'none' && (
        <div
          className="fixed inset-0 z-40 flex items-end bg-ink/50 backdrop-blur-xs lg:hidden"
          onClick={() => setMobileDrawer('none')}
        >
          <div
            className="w-full max-h-[82vh] overflow-y-auto rounded-t-3xl border-t border-sand bg-canvas p-4 pb-safe shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-3">
              <span className="font-display text-lg font-bold text-ink">
                {mobileDrawer === 'scores' ? 'Scoreboard' : 'Table Chat'}
              </span>
              <button
                type="button"
                onClick={() => setMobileDrawer('none')}
                className="flex h-8 w-8 items-center justify-center rounded-full border border-sand bg-surface text-ink"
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
  );
}
