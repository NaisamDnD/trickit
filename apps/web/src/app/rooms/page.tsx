'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Compass,
  Plus,
  RefreshCw,
  Search,
  Trophy,
  Users,
  ArrowRight,
} from 'lucide-react';
import { AVATAR_PRESETS, type PublicRoomSummary } from '@lick-it/shared';
import { useGame } from '@/lib/game-store';
import { EmptyState } from '@/components/EmptyState';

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

  const [query, setQuery] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [joiningCode, setJoiningCode] = useState<string | null>(null);
  const [guestNameModalRoom, setGuestNameModalRoom] = useState<PublicRoomSummary | null>(null);
  const [guestName, setGuestName] = useState(identity.displayName || '');
  const [guestAvatar, setGuestAvatar] = useState(identity.avatarId || 'fox');
  const [joinError, setJoinError] = useState<string | null>(null);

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
    await refreshPublicRooms();
    setTimeout(() => setRefreshing(false), 350);
  };

  const handleJoinClick = async (room: PublicRoomSummary) => {
    setJoinError(null);
    if (!identity.displayName.trim()) {
      setGuestNameModalRoom(room);
      return;
    }

    setJoiningCode(room.roomCode);
    const res = await joinRoom(room.roomCode);
    setJoiningCode(null);
    if (!res.ok) {
      setJoinError(res.error);
      return;
    }
    router.push(`/room/${res.data.roomCode}`);
  };

  const handleGuestModalSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!guestNameModalRoom) return;
    const trimmed = guestName.trim();
    if (!trimmed) return;

    await updateIdentity({ displayName: trimmed, avatarId: guestAvatar });
    setJoiningCode(guestNameModalRoom.roomCode);
    const res = await joinRoom(guestNameModalRoom.roomCode, {
      playerName: trimmed,
      avatar: guestAvatar,
    });
    setJoiningCode(null);

    if (!res.ok) {
      setJoinError(res.error);
      return;
    }
    setGuestNameModalRoom(null);
    router.push(`/room/${res.data.roomCode}`);
  };

  return (
    <div className="mx-auto w-full max-w-6xl px-4 sm:px-6 lg:px-8 py-8 sm:py-12">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-[0.14em] text-teal">
            <Compass className="h-3.5 w-3.5" />
            Live Tables
          </span>
          <h1 className="mt-1 font-display text-3xl sm:text-4xl font-extrabold text-ink">
            Public Game Rooms
          </h1>
          <p className="mt-1.5 text-sm text-plum/80">
            Jump into an open table or host your own storytelling salon.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={handleRefresh}
            disabled={refreshing}
            className="inline-flex items-center gap-2 rounded-full border border-sand bg-surface px-4 py-2.5 text-sm font-bold text-ink hover:bg-sand/40 transition cursor-pointer"
          >
            <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <Link
            href="/"
            className="inline-flex items-center gap-2 rounded-full bg-coral px-5 py-2.5 text-sm font-bold text-canvas shadow-sm hover:brightness-105 transition"
          >
            <Plus className="h-4 w-4" />
            Create Room
          </Link>
        </div>
      </div>

      {/* Search Bar */}
      <div className="mt-6 relative max-w-md">
        <Search className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 h-4 w-4 text-plum/50" />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search by room name, host, or code..."
          className="w-full rounded-full border border-sand bg-surface/75 pl-11 pr-4 py-2.5 text-sm font-medium text-ink placeholder:text-plum/50 focus:border-coral focus:bg-canvas focus:outline-none"
        />
      </div>

      {joinError && (
        <div
          role="alert"
          className="mt-4 rounded-2xl border border-coral/40 bg-[#FFF2EF] px-4 py-3 text-sm font-medium text-ink"
        >
          {joinError}
        </div>
      )}

      {/* Room List */}
      <div className="mt-6">
        {filteredRooms.length === 0 ? (
          <EmptyState
            title={query ? 'No rooms match your search' : 'No public tables open right now'}
            description={
              query
                ? 'Try clearing your filter or create a new room for friends to join.'
                : 'Be the first Storyteller! Create a public room and invite friends with a single link.'
            }
            action={
              <Link
                href="/"
                className="inline-flex items-center gap-2 rounded-full bg-coral px-6 py-3 text-sm font-bold text-canvas shadow-sm hover:brightness-105 transition"
              >
                <Plus className="h-4 w-4" />
                Host a Public Table
              </Link>
            }
          />
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {filteredRooms.map((room) => {
              const isFull = room.playerCount >= room.maxPlayers;
              const canJoin = !isFull && (!room.inProgress || room.allowLateJoin);
              const pct = Math.min(100, Math.round((room.playerCount / room.maxPlayers) * 100));

              return (
                <div
                  key={room.roomId}
                  className="flex flex-col justify-between rounded-3xl border border-sand bg-surface/80 p-5 shadow-panel hover:border-coral/40 transition-colors"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider ${
                          room.inProgress
                            ? 'bg-gold/20 text-ink'
                            : 'bg-teal/15 text-teal'
                        }`}
                      >
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${
                            room.inProgress ? 'bg-gold' : 'bg-teal'
                          }`}
                        />
                        {room.inProgress ? 'In Progress' : 'Waiting'}
                      </span>
                      <span className="font-code text-xs font-bold tracking-widest text-plum/70 bg-canvas border border-sand rounded-lg px-2 py-0.5">
                        {room.roomCode}
                      </span>
                    </div>

                    <h2 className="mt-3 font-display text-xl font-bold text-ink truncate">
                      {room.roomName}
                    </h2>
                    <p className="mt-0.5 text-xs font-medium text-plum/75">
                      Hosted by <strong className="text-ink">{room.hostName}</strong>
                    </p>

                    {/* Capacity bar */}
                    <div className="mt-4">
                      <div className="flex items-center justify-between text-xs font-semibold text-plum/80">
                        <span className="inline-flex items-center gap-1">
                          <Users className="h-3.5 w-3.5 text-teal" />
                          {room.playerCount} / {room.maxPlayers} players
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Trophy className="h-3.5 w-3.5 text-gold" />
                          {room.winningScore} pts
                        </span>
                      </div>
                      <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-canvas border border-sand/60">
                        <div
                          className={`h-full rounded-full transition-all ${
                            isFull ? 'bg-coral' : 'bg-teal'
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
                    className="mt-5 w-full inline-flex items-center justify-center gap-2 rounded-full bg-ink px-4 py-2.5 text-sm font-bold text-canvas hover:bg-coral disabled:opacity-45 transition cursor-pointer"
                  >
                    {joiningCode === room.roomCode
                      ? 'Joining...'
                      : isFull
                        ? 'Room Full'
                        : room.inProgress && !room.allowLateJoin
                          ? 'Game in Progress'
                          : 'Join Table'}
                    {canJoin && <ArrowRight className="h-4 w-4" />}
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Quick Guest Name Modal if user hasn't set a nickname yet */}
      {guestNameModalRoom && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-ink/60 backdrop-blur-xs p-4"
          onClick={() => setGuestNameModalRoom(null)}
        >
          <form
            onSubmit={handleGuestModalSubmit}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-3xl border border-sand bg-canvas p-6 shadow-2xl space-y-4"
          >
            <h2 className="font-display text-2xl font-bold text-ink">
              Join {guestNameModalRoom.roomName}
            </h2>
            <p className="text-sm text-plum/80">Choose your display name and avatar to sit at the table.</p>

            <input
              type="text"
              maxLength={24}
              required
              autoFocus
              value={guestName}
              onChange={(e) => setGuestName(e.target.value)}
              placeholder="Your nickname..."
              className="w-full rounded-2xl border border-sand bg-surface px-4 py-3 text-base font-semibold text-ink focus:border-coral focus:outline-none"
            />

            <div className="flex flex-wrap gap-2">
              {AVATAR_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => setGuestAvatar(preset.id)}
                  className={`flex h-9 w-9 items-center justify-center rounded-full border-2 text-base cursor-pointer ${
                    guestAvatar === preset.id ? 'border-coral scale-110' : 'border-sand'
                  }`}
                  style={{ backgroundColor: preset.bgColor }}
                >
                  {preset.emoji}
                </button>
              ))}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setGuestNameModalRoom(null)}
                className="rounded-full border border-sand px-4 py-2 text-sm font-semibold text-plum cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-full bg-coral px-5 py-2 text-sm font-bold text-canvas cursor-pointer"
              >
                Join Room
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
