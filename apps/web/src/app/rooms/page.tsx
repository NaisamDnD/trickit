'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowRight,
  Eye,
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
  MAX_SPECTATORS,
  type PublicRoomSummary,
} from '@trickit/shared';
import { useGame } from '@/lib/game-store';
import { useServerReachability } from '@/lib/server-reachability';
import { EmptyState } from '@/components/EmptyState';
import { AvatarBadge } from '@/components/AvatarBadge';
import { WakingRealmNotice } from '@/components/WakingRealmNotice';
import {
  ChapterDivider,
  MidnightPanel,
  ParchmentSheet,
  WaxSealBadge,
} from '@/components/StorybookOrnaments';
import { AmbientFireflies, RealmBackdrop } from '@/components/FantasyAtmosphere';
import { describeModes } from '@/components/GameModeToggles';
import { AdSlot } from '@/components/AdSlot';
import {
  AvatarPicker,
  Button,
  buttonClasses,
  Field,
  Input,
  Modal,
  RoomCodeBadge,
} from '@/components/ui';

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
  const [guestNameModalRoom, setGuestNameModalRoom] = useState<{
    room: PublicRoomSummary;
    asSpectator: boolean;
  } | null>(null);
  const [guestName, setGuestName] = useState(identity.displayName || '');
  const [guestAvatar, setGuestAvatar] = useState(identity.avatarId || DEFAULT_AVATAR_ID);
  const [joinError, setJoinError] = useState<string | null>(null);
  const closeGuestModal = useCallback(() => setGuestNameModalRoom(null), []);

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

  const handleJoinClick = async (room: PublicRoomSummary, asSpectator = false) => {
    setJoinError(null);
    if (!identity.displayName.trim()) {
      setGuestNameModalRoom({ room, asSpectator });
      return;
    }

    setJoiningCode(room.roomCode);
    try {
      const res = await joinRoom(room.roomCode, { asSpectator });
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

    const { room, asSpectator } = guestNameModalRoom;
    setJoiningCode(room.roomCode);
    try {
      await updateIdentity({ displayName: trimmed, avatarId: guestAvatar });
      const res = await joinRoom(room.roomCode, {
        playerName: trimmed,
        avatar: guestAvatar,
        asSpectator,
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
    <div className="relative min-h-[calc(100dvh-4rem)] overflow-x-hidden">
      <RealmBackdrop environment="clearing" fixed />
      <AmbientFireflies count={12} className="fixed" />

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
                <h1 className="font-fantasy text-3xl sm:text-4xl lg:text-5xl font-bold text-cream text-shadow-realm">
                  Public Game Rooms
                </h1>
                <p className="mt-2 max-w-xl font-display text-lg text-cream-muted">
                  Take a seat beneath the lantern willow, or light a new clearing for travelers to
                  gather.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <Button
                  variant="pill"
                  onClick={handleRefresh}
                  disabled={refreshing}
                  className="px-4"
                >
                  <RefreshCw
                    className={`h-4 w-4 text-gold-bright ${refreshing ? 'animate-spin' : ''}`}
                  />
                  Refresh
                </Button>
                <Link href="/" className={buttonClasses({ variant: 'wax', className: 'px-5' })}>
                  <Plus className="h-4 w-4 text-gold-bright" />
                  Create Room
                </Link>
              </div>
            </div>

            <div className="mt-6 max-w-lg">
              <label htmlFor="rooms-search-input" className="sr-only">
                Search public rooms
              </label>
              <div className="relative">
                <Search className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 h-4 w-4 text-ink-muted" />
                <input
                  id="rooms-search-input"
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search by room name, host, or code..."
                  className="w-full rounded-full border border-gold-light/80 bg-paper pl-11 pr-4 py-3 text-base sm:text-sm font-semibold text-ink placeholder:font-display placeholder:text-ink-muted shadow-panel focus:border-gold-bright focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold-bright"
                />
              </div>
            </div>
          </MidnightPanel>
        </div>
      </section>

      <section className="relative z-10 mx-auto max-w-6xl px-4 sm:px-6 lg:px-8 pb-16">
        {joinError && (
          <div
            role="alert"
            className="mb-6 rounded-2xl border border-gold-light/65 bg-parchment-light px-4 py-3 text-sm font-semibold text-burgundy-deep shadow-panel"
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
              <Link href="/" className={buttonClasses({ variant: 'wax', size: 'lg' })}>
                <Plus className="h-4 w-4 text-gold-bright" />
                Host a Public Table
              </Link>
            }
          />
        ) : (
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {filteredRooms.map((room) => {
              const isFull = room.playerCount >= room.maxPlayers;
              const canJoin = !isFull && (!room.inProgress || room.allowLateJoin);
              const canWatch = room.watcherCount < MAX_SPECTATORS;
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
                            room.inProgress ? 'bg-burgundy' : 'bg-[#6CC9A3]'
                          }`}
                        />
                        {room.inProgress ? 'In Progress' : 'Open Clearing'}
                      </WaxSealBadge>
                      <RoomCodeBadge code={room.roomCode} tone="parchment" />
                    </div>

                    <h2 className="mt-4 font-display text-xl font-bold text-forest truncate">
                      {room.roomName}
                    </h2>

                    <div className="mt-3 flex items-center gap-3 rounded-xl border border-gold-border/60 bg-paper/85 px-3 py-2">
                      <AvatarBadge
                        avatarId={hostAvatarId}
                        name={room.hostName}
                        size="sm"
                        isHost
                      />
                      <div className="min-w-0">
                        <p className="font-fantasy text-[10px] uppercase tracking-[0.16em] text-ink-muted">
                          Table Host
                        </p>
                        <p className="truncate text-sm font-bold text-ink">{room.hostName}</p>
                      </div>
                    </div>

                    <div className="mt-4">
                      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs font-semibold text-ink-muted">
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                          <span className="inline-flex items-center gap-1.5">
                            <Users className="h-3.5 w-3.5 text-forest" />
                            {room.playerCount} / {room.maxPlayers} seated
                          </span>
                          <span className="inline-flex items-center gap-1 text-ink-muted">
                            <Eye className="h-3.5 w-3.5 text-burgundy" />
                            {room.watcherCount} watching
                          </span>
                        </div>
                        <span className="inline-flex items-center gap-1.5">
                          <Trophy className="h-3.5 w-3.5 text-gold" />
                          {room.winningScore} pts · {describeModes(room)}
                        </span>
                      </div>
                      <div className="mt-2 h-2.5 w-full overflow-hidden rounded-full border border-gold/50 bg-aged-paper/65">
                        <div
                          className={`h-full rounded-full transition-all ${
                            isFull
                              ? 'bg-burgundy'
                              : 'bg-gradient-to-r from-gold via-gold-light to-gold-bright'
                          }`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  </div>

                  <div className="mt-5 flex items-center gap-2">
                    <button
                      type="button"
                      disabled={!canJoin || joiningCode === room.roomCode}
                      onClick={() => void handleJoinClick(room, false)}
                      className={`flex-1 inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full px-4 py-2.5 text-sm font-bold transition cursor-pointer disabled:cursor-not-allowed ${
                        canJoin
                          ? 'wax-seal-btn disabled:opacity-75 disabled:saturate-50'
                          : 'border border-gold/75 bg-[#E5D5B8] text-[#3B2E23]'
                      }`}
                    >
                      {joiningCode === room.roomCode
                        ? 'Entering...'
                        : isFull
                          ? 'Table Full'
                          : room.inProgress && !room.allowLateJoin
                            ? 'In Progress'
                            : 'Join Table'}
                      {canJoin && <ArrowRight className="h-4 w-4 text-gold-bright" />}
                    </button>
                    <Button
                      variant="parchment"
                      disabled={!canWatch || joiningCode === room.roomCode}
                      onClick={() => void handleJoinClick(room, true)}
                      title={canWatch ? 'Watch this table' : 'Spectators full'}
                      className="shrink-0 px-4"
                    >
                      <Eye className="h-4 w-4" />
                      Watch
                    </Button>
                  </div>
                </ParchmentSheet>
              );
            })}
          </div>
        )}
      </section>

      <Modal
        open={Boolean(guestNameModalRoom)}
        onClose={closeGuestModal}
        ariaLabelledBy="rooms-guest-modal-title"
        panelClassName="w-full max-w-md"
      >
        {guestNameModalRoom && (
          <ParchmentSheet ornate className="p-6 sm:p-7">
            <form onSubmit={handleGuestModalSubmit} className="space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="font-fantasy text-xs font-bold uppercase tracking-[0.2em] text-burgundy">
                    Sign the Guest Book
                  </p>
                  <h2
                    id="rooms-guest-modal-title"
                    className="mt-1 font-display text-2xl font-bold text-forest"
                  >
                    {guestNameModalRoom.asSpectator ? 'Watch' : 'Join'}{' '}
                    {guestNameModalRoom.room.roomName}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={closeGuestModal}
                  aria-label="Close modal"
                  className="flex h-11 w-11 sm:h-9 sm:w-9 items-center justify-center rounded-full border border-aged-paper bg-paper text-ink-muted hover:text-forest cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-burgundy"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <p className="font-display text-base text-ink-muted">
                Inscribe your name and choose an illustrated portrait crest before sitting down.
              </p>

              <Field id="rooms-guest-nickname" label="Display Name">
                <Input
                  id="rooms-guest-nickname"
                  type="text"
                  maxLength={DISPLAY_NAME_MAX_LENGTH}
                  required
                  autoFocus
                  value={guestName}
                  onChange={(e) => setGuestName(e.target.value)}
                  placeholder="Your nickname..."
                  className="mt-1.5 border-gold/70"
                />
              </Field>

              <AvatarPicker value={guestAvatar} onChange={setGuestAvatar} size="sm" />

              <div className="flex justify-end gap-2 pt-2">
                <Button
                  variant="parchment"
                  onClick={closeGuestModal}
                  className="border-gold/65 px-4 py-2 font-semibold text-ink-muted hover:bg-paper hover:text-forest"
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  variant="wax"
                  disabled={joiningCode === guestNameModalRoom.room.roomCode}
                  className="py-2"
                >
                  {joiningCode === guestNameModalRoom.room.roomCode
                    ? 'Entering...'
                    : guestNameModalRoom.asSpectator
                      ? 'Watch Table'
                      : 'Join Room'}
                </Button>
              </div>
            </form>
          </ParchmentSheet>
        )}
      </Modal>
      <AdSlot className="relative z-10 mx-auto max-w-5xl px-4 pb-10" />
    </div>
  );
}
