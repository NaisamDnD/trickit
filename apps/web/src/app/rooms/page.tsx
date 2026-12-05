'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowRight,
  Plus,
  RefreshCw,
  Search,
  Trophy,
  Users,
  X,
} from 'lucide-react';
import {
  AVATAR_PRESETS,
  DEFAULT_AVATAR_ID,
  DISPLAY_NAME_MAX_LENGTH,
  type PublicRoomSummary,
} from '@lick-it/shared';
import { useGame } from '@/lib/game-store';
import { useServerReachability } from '@/lib/server-reachability';
import { useDialogFocus } from '@/lib/use-dialog-focus';
import { EmptyState } from '@/components/EmptyState';
import { AvatarBadge } from '@/components/AvatarBadge';
import { WakingRealmNotice } from '@/components/WakingRealmNotice';
import {
  ChapterDivider,
  MidnightPanel,
  PageTurnShell,
  ParchmentSheet,
  WaxSealBadge,
} from '@/components/StorybookOrnaments';
import { AmbientFireflies, RealmBackdrop } from '@/components/FantasyAtmosphere';
import { playSound } from '@/lib/sound';

function pickHostAvatarId(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return AVATAR_PRESETS[hash % AVATAR_PRESETS.length]?.id ?? DEFAULT_AVATAR_ID;
}

export default function PublicRoomsPage() {
  const router = useRouter();
  const {
    publicRooms,
    refreshPublicRooms,
    joinRoom,
    identity,
    updateIdentity,
    connectionStatus,
  } = useGame();
  const { isSlowConnecting } = useServerReachability();

  const [query, setQuery] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [joiningCode, setJoiningCode] = useState<string | null>(null);
  const [guestNameModalRoom, setGuestNameModalRoom] = useState<PublicRoomSummary | null>(null);
  const [guestName, setGuestName] = useState(identity.displayName || '');
  const [guestAvatar, setGuestAvatar] = useState(identity.avatarId || DEFAULT_AVATAR_ID);
  const [joinError, setJoinError] = useState<string | null>(null);
  const guestModalRef = useRef<HTMLDivElement | null>(null);
  const closeGuestModal = useCallback(() => setGuestNameModalRoom(null), []);

  useDialogFocus({
    open: Boolean(guestNameModalRoom),
    onClose: closeGuestModal,
    containerRef: guestModalRef,
  });

  useEffect(() => {
    if (connectionStatus === 'connected') {
      void refreshPublicRooms();
    }
  }, [connectionStatus, refreshPublicRooms]);

  useEffect(() => {
    if (identity.displayName) setGuestName(identity.displayName);
    if (identity.avatarId) setGuestAvatar(identity.avatarId);
  }, [identity.displayName, identity.avatarId]);

  const filteredRooms = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return publicRooms;
    return publicRooms.filter(
      (r) =>
        r.roomName.toLowerCase().includes(q) ||
        r.roomCode.toLowerCase().includes(q) ||
        r.hostName.toLowerCase().includes(q),
    );
  }, [publicRooms, query]);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await refreshPublicRooms();
    } finally {
      setTimeout(() => setRefreshing(false), 350);
    }
  };

  const handleJoinClick = async (room: PublicRoomSummary) => {
    setJoinError(null);
    if (!identity.displayName.trim()) {
      setGuestNameModalRoom(room);
      return;
    }

    setJoiningCode(room.roomCode);
    try {
      const res = await joinRoom(room.roomCode);
      if (!res.ok) {
        setJoinError(res.error);
        return;
      }
      router.push(`/room/${res.data.roomCode}`);
    } finally {
      setJoiningCode(null);
    }
  };

  const handleGuestModalSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!guestNameModalRoom) return;
    const trimmed = guestName.trim();
    if (!trimmed) return;

    setJoiningCode(guestNameModalRoom.roomCode);
    try {
      await updateIdentity({ displayName: trimmed, avatarId: guestAvatar });
      const res = await joinRoom(guestNameModalRoom.roomCode, {
        playerName: trimmed,
        avatar: guestAvatar,
      });

      if (!res.ok) {
        setJoinError(res.error);
        return;
      }
      setGuestNameModalRoom(null);
      router.push(`/room/${res.data.roomCode}`);
    } finally {
      setJoiningCode(null);
    }
  };

  return (
    <PageTurnShell
      chapterKey="rooms"
      className="relative min-h-[calc(100dvh-4rem)] overflow-x-hidden"
    >
      {/* Full-Page Moonlit Woodland Clearing Fantasy Environment */}
      <RealmBackdrop environment="clearing" fixed />
      <AmbientFireflies count={12} className="fixed" />

      {/* Moonlit Clearing Header */}
      <section className="relative z-10 px-4 sm:px-6 lg:px-8 pt-10 pb-8 sm:pt-12">
        <div className="mx-auto max-w-6xl">
          <MidnightPanel ornate className="p-6 sm:p-8">
            <ChapterDivider
              label="The Moonlit Clearing · Open Tables"
              tone="dark"
              className="max-w-md mx-auto sm:mx-0"
            />

            <div className="mt-4 flex flex-col sm:flex-row sm:items-end justify-between gap-5">
              <div>
                <h1 className="font-fantasy text-3xl sm:text-4xl lg:text-5xl font-bold text-[#FFF8E8] text-shadow-realm">
                  Public Game Rooms
                </h1>
                <p className="mt-2 max-w-xl font-display text-lg text-[#E6D6BC]">
                  Take a seat beneath the lantern willow, or light a new clearing for travelers to
                  gather.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={handleRefresh}
                  disabled={refreshing}
                  className="realm-pill-btn inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full px-4 py-2.5 text-sm font-semibold cursor-pointer disabled:opacity-75"
                >
                  <RefreshCw className={`h-4 w-4 text-[#EBD191] ${refreshing ? 'animate-spin' : ''}`} />
                  Refresh
                </button>
                <Link
                  href="/"
                  className="wax-seal-btn inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full px-5 py-2.5 text-sm font-bold"
                >
                  <Plus className="h-4 w-4 text-[#EBD191]" />
                  Create Room
                </Link>
              </div>
            </div>

            {/* Search Scroll Input */}
            <div className="mt-6 max-w-lg">
              <label htmlFor="rooms-search-input" className="sr-only">
                Search public rooms
              </label>
              <div className="relative">
                <Search className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 h-4 w-4 text-[#5F4D3E]" />
                <input
                  id="rooms-search-input"
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search by room name, host, or code..."
                  className="w-full rounded-full border border-[#D4BA82]/80 bg-[#FFFBF2] pl-11 pr-4 py-3 text-base sm:text-sm font-semibold text-[#2E221A] placeholder:font-display placeholder:text-[#5F4D3E] shadow-panel focus:border-[#EBD191] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#EBD191]"
                />
              </div>
            </div>
          </MidnightPanel>
        </div>
      </section>

      {/* Open Tables Grid */}
      <section className="relative z-10 mx-auto max-w-6xl px-4 sm:px-6 lg:px-8 pb-16">
        {joinError && (
          <div
            role="alert"
            className="mb-6 rounded-2xl border border-[#D4BA82]/65 bg-[#F8F0DF] px-4 py-3 text-sm font-semibold text-[#50242D] shadow-panel"
          >
            {joinError}
          </div>
        )}

        {isSlowConnecting && publicRooms.length === 0 ? (
          <div className="mx-auto max-w-xl">
            <WakingRealmNotice
              variant="panel"
              actionLabel="Public tables will appear automatically once connected."
            />
          </div>
        ) : filteredRooms.length === 0 ? (
          <EmptyState
            title={query ? 'No tables match your inquiry' : 'The clearing is quiet tonight'}
            description={
              query
                ? 'Try clearing your search scroll or open a fresh salon beneath the willow.'
                : 'Be the first Storyteller this evening. Open a public table and share your invitation seal.'
            }
            action={
              <Link
                href="/"
                className="wax-seal-btn inline-flex min-h-[46px] items-center gap-2 rounded-full px-6 py-3 text-sm font-bold"
              >
                <Plus className="h-4 w-4 text-[#EBD191]" />
                Host a Public Table
              </Link>
            }
          />
        ) : (
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {filteredRooms.map((room) => {
              const isFull = room.playerCount >= room.maxPlayers;
              const canJoin = !isFull && (!room.inProgress || room.allowLateJoin);
              const pct = Math.min(100, Math.round((room.playerCount / room.maxPlayers) * 100));
              const hostAvatarId = pickHostAvatarId(room.hostName || room.roomCode);

              return (
                <ParchmentSheet
                  key={room.roomId}
                  ornate
                  className="flex flex-col justify-between p-5 sm:p-6 transition-transform duration-200 hover:-translate-y-1"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <WaxSealBadge tone={room.inProgress ? 'gold' : 'midnight'}>
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${
                            room.inProgress ? 'bg-[#713D46]' : 'bg-[#6CC9A3]'
                          }`}
                        />
                        {room.inProgress ? 'In Progress' : 'Open Clearing'}
                      </WaxSealBadge>
                      <span className="rounded-lg border border-[#B69A62]/70 bg-[#FFFBF2] px-2.5 py-1 font-code text-xs font-bold tracking-[0.16em] text-[#172B27]">
                        {room.roomCode}
                      </span>
                    </div>

                    <h2 className="mt-4 font-display text-xl font-bold text-[#172B27] truncate">
                      {room.roomName}
                    </h2>

                    <div className="mt-3 flex items-center gap-3 rounded-xl border border-[#C6A76C]/60 bg-[#FFFBF2]/85 px-3 py-2">
                      <AvatarBadge
                        avatarId={hostAvatarId}
                        name={room.hostName}
                        size="sm"
                        isHost
                      />
                      <div className="min-w-0">
                        <p className="font-fantasy text-[10px] uppercase tracking-[0.16em] text-[#5F4D3E]">
                          Table Host
                        </p>
                        <p className="truncate text-sm font-bold text-[#2E221A]">
                          {room.hostName}
                        </p>
                      </div>
                    </div>

                    <div className="mt-4">
                      <div className="flex items-center justify-between text-xs font-semibold text-[#5F4D3E]">
                        <span className="inline-flex items-center gap-1.5">
                          <Users className="h-3.5 w-3.5 text-[#172B27]" />
                          {room.playerCount} / {room.maxPlayers} seated
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                          <Trophy className="h-3.5 w-3.5 text-[#B69A62]" />
                          {room.winningScore} pts
                        </span>
                      </div>
                      <div className="mt-2 h-2.5 w-full overflow-hidden rounded-full border border-[#B69A62]/50 bg-[#D8C5A5]/65">
                        <div
                          className={`h-full rounded-full transition-all ${
                            isFull
                              ? 'bg-[#713D46]'
                              : 'bg-gradient-to-r from-[#B69A62] via-[#D4BA82] to-[#EBD191]'
                          }`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={!canJoin || joiningCode === room.roomCode}
                    onClick={() => handleJoinClick(room)}
                    className={`mt-5 w-full inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full px-4 py-2.5 text-sm font-bold transition cursor-pointer disabled:cursor-not-allowed ${
                      canJoin
                        ? 'wax-seal-btn disabled:opacity-75 disabled:saturate-50'
                        : 'border border-[#B69A62]/75 bg-[#E5D5B8] text-[#3B2E23]'
                    }`}
                  >
                    {joiningCode === room.roomCode
                      ? 'Joining Clearing...'
                      : isFull
                        ? 'Table Full'
                        : room.inProgress && !room.allowLateJoin
                          ? 'Chapter in Progress'
                          : 'Join Table'}
                    {canJoin && <ArrowRight className="h-4 w-4 text-[#EBD191]" />}
                  </button>
                </ParchmentSheet>
              );
            })}
          </div>
        )}
      </section>

      {/* Instant Parchment Guest Modal if user hasn't set a nickname yet */}
      {guestNameModalRoom &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[60] flex items-center justify-center bg-[#080F18]/82 backdrop-blur-xs p-4"
            onClick={closeGuestModal}
          >
            <div
              ref={guestModalRef}
              role="dialog"
              aria-modal="true"
              aria-labelledby="rooms-guest-modal-title"
              tabIndex={-1}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md focus:outline-none"
            >
              <ParchmentSheet ornate className="p-6 sm:p-7">
                <form onSubmit={handleGuestModalSubmit} className="space-y-4">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="font-fantasy text-xs font-bold uppercase tracking-[0.2em] text-[#713D46]">
                        Sign the Guest Book
                      </p>
                      <h2
                        id="rooms-guest-modal-title"
                        className="mt-1 font-display text-2xl font-bold text-[#172B27]"
                      >
                        Join {guestNameModalRoom.roomName}
                      </h2>
                    </div>
                    <button
                      type="button"
                      onClick={closeGuestModal}
                      aria-label="Close modal"
                      className="flex h-11 w-11 sm:h-9 sm:w-9 items-center justify-center rounded-full border border-[#D8C5A5] bg-[#FFFBF2] text-[#5F4D3E] hover:text-[#172B27] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#713D46]"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>

                  <p className="font-display text-base text-[#5F4D3E]">
                    Inscribe your name and choose an illustrated portrait crest before sitting down.
                  </p>

                  <div>
                    <label
                      htmlFor="rooms-guest-nickname"
                      className="block font-fantasy text-xs font-bold uppercase tracking-[0.14em] text-[#5F4D3E]"
                    >
                      Display Name
                    </label>
                    <input
                      id="rooms-guest-nickname"
                      type="text"
                      maxLength={DISPLAY_NAME_MAX_LENGTH}
                      required
                      autoFocus
                      value={guestName}
                      onChange={(e) => setGuestName(e.target.value)}
                      placeholder="Your nickname..."
                      className="mt-1.5 w-full rounded-xl border border-[#B69A62]/70 bg-[#FFFBF2] px-4 py-3 text-base font-semibold text-[#2E221A] placeholder:text-[#5F4D3E] focus:border-[#713D46] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#713D46]"
                    />
                  </div>

                  <div className="grid grid-cols-6 gap-2">
                    {AVATAR_PRESETS.map((preset) => {
                      const selected = guestAvatar === preset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => {
                            setGuestAvatar(preset.id);
                            playSound('cardSelect');
                          }}
                          title={preset.name}
                          aria-label={`Choose ${preset.name} portrait`}
                          aria-pressed={selected}
                          className={`flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full p-0.5 transition-transform cursor-pointer ${
                            selected
                              ? 'scale-110 ring-2 ring-[#713D46] ring-offset-2 ring-offset-[#F0E5CF]'
                              : 'opacity-85 hover:opacity-100 hover:scale-105'
                          }`}
                        >
                          <AvatarBadge avatarId={preset.id} name={preset.name} size="sm" />
                        </button>
                      );
                    })}
                  </div>

                  <div className="flex justify-end gap-2 pt-2">
                    <button
                      type="button"
                      onClick={closeGuestModal}
                      className="min-h-[44px] rounded-full border border-[#B69A62]/65 bg-[#FFFBF2] px-4 py-2 text-sm font-semibold text-[#5F4D3E] hover:text-[#172B27] cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={joiningCode === guestNameModalRoom.roomCode}
                      className="wax-seal-btn min-h-[44px] rounded-full px-6 py-2 text-sm font-bold disabled:opacity-75 disabled:saturate-50 cursor-pointer"
                    >
                      {joiningCode === guestNameModalRoom.roomCode ? 'Joining...' : 'Join Room'}
                    </button>
                  </div>
                </form>
              </ParchmentSheet>
            </div>
          </div>,
          document.body,
        )}
    </PageTurnShell>
  );
}
