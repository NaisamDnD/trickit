'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { motion } from 'framer-motion';
import {
  ArrowRight,
  BookOpen,
  Compass,
  DoorOpen,
  Globe,
  Lock,
  Plus,
  Sparkles,
  Users,
} from 'lucide-react';
import {
  AVATAR_PRESETS,
  DEFAULT_ROOM_SETTINGS,
  MAX_PLAYERS,
  MIN_PLAYERS,
  type RoomVisibility,
} from '@lick-it/shared';
import { useGame } from '@/lib/game-store';
import { HowToPlayModal } from '@/components/HowToPlayModal';
import { playSound } from '@/lib/sound';

const SHOWCASE_CARDS = [
  { id: 'card_007', rotate: -14, x: -72, y: 18, z: 1 },
  { id: 'card_023', rotate: -7, x: -36, y: 6, z: 2 },
  { id: 'card_042', rotate: 0, x: 0, y: 0, z: 3 },
  { id: 'card_088', rotate: 7, x: 36, y: 6, z: 2 },
  { id: 'card_114', rotate: 14, x: 72, y: 18, z: 1 },
];

export default function HomePage() {
  const router = useRouter();
  const { identity, identityLoaded, updateIdentity, createRoom, joinRoom, connectionStatus } =
    useGame();

  const [displayName, setDisplayName] = useState('');
  const [avatarId, setAvatarId] = useState<string>(AVATAR_PRESETS[0]?.id ?? 'fox');
  const [roomCode, setRoomCode] = useState('');
  const [roomName, setRoomName] = useState(DEFAULT_ROOM_SETTINGS.roomName);
  const [visibility, setVisibility] = useState<RoomVisibility>('public');
  const [maxPlayers, setMaxPlayers] = useState<number>(DEFAULT_ROOM_SETTINGS.maxPlayers);
  const [winningScore, setWinningScore] = useState<number>(DEFAULT_ROOM_SETTINGS.winningScore);

  const [activeTab, setActiveTab] = useState<'create' | 'join'>('create');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [howToOpen, setHowToOpen] = useState(false);

  useEffect(() => {
    if (identityLoaded) {
      if (identity.displayName) setDisplayName(identity.displayName);
      if (identity.avatarId) setAvatarId(identity.avatarId);
    }
  }, [identityLoaded, identity.displayName, identity.avatarId]);

  const handleCreateRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const trimmedName = displayName.trim();
    if (!trimmedName) {
      setFormError('Pick a display name so friends know who you are!');
      return;
    }

    setSubmitting(true);
    await updateIdentity({ displayName: trimmedName, avatarId });
    const res = await createRoom(
      {
        roomName: roomName.trim() || DEFAULT_ROOM_SETTINGS.roomName,
        visibility,
        maxPlayers,
        winningScore,
      },
      { playerName: trimmedName, avatar: avatarId },
    );
    setSubmitting(false);

    if (!res.ok) {
      setFormError(res.error);
      return;
    }
    router.push(`/room/${res.data.roomCode}`);
  };

  const handleJoinRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const trimmedName = displayName.trim();
    const code = roomCode.trim().toUpperCase();
    if (!trimmedName) {
      setFormError('Enter your display name first.');
      return;
    }
    if (code.length < 4) {
      setFormError('Enter a valid 6-character room code.');
      return;
    }

    setSubmitting(true);
    await updateIdentity({ displayName: trimmedName, avatarId });
    const res = await joinRoom(code, { playerName: trimmedName, avatar: avatarId });
    setSubmitting(false);

    if (!res.ok) {
      setFormError(res.error);
      return;
    }
    router.push(`/room/${res.data.roomCode}`);
  };

  return (
    <div className="relative overflow-hidden">
      {/* Warm decorative radial glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 left-1/2 -translate-x-1/2 h-[420px] w-[780px] rounded-full bg-gradient-to-b from-gold/15 via-coral/8 to-transparent blur-3xl"
      />

      <section className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 pt-8 pb-16 sm:pt-12 sm:pb-24">
        <div className="grid gap-12 lg:grid-cols-12 lg:items-center">
          {/* Left Column: Editorial Hero & Fanned Real Card Showcase */}
          <div className="lg:col-span-6 flex flex-col items-center lg:items-start text-center lg:text-left">
            <span className="inline-flex items-center gap-2 rounded-full border border-sand bg-surface px-3.5 py-1 text-xs font-bold uppercase tracking-[0.14em] text-coral shadow-xs">
              <Sparkles className="h-3.5 w-3.5" />
              150 Hand-Illustrated Cards · 3–12 Players
            </span>

            <h1 className="mt-5 font-display text-4xl sm:text-5xl lg:text-6xl font-extrabold tracking-tight text-ink leading-[1.06]">
              Give a clue.{' '}
              <span className="italic text-coral">Spin a bluff.</span>{' '}
              Read the table.
            </h1>

            <p className="mt-5 max-w-xl text-base sm:text-lg text-plum/85 leading-relaxed">
              Welcome to <strong className="text-ink">LICK IT</strong> — a warm, tactile
              storytelling party game where every illustrated card holds a secret. Play live with
              friends in seconds, no downloads required.
            </p>

            {/* Quick CTAs */}
            <div className="mt-7 flex flex-wrap items-center justify-center lg:justify-start gap-3">
              <Link
                href="/rooms"
                className="inline-flex items-center gap-2 rounded-full border border-sand bg-surface px-5 py-2.5 text-sm font-bold text-ink shadow-xs hover:bg-sand/40 transition"
              >
                <Compass className="h-4 w-4 text-teal" />
                Browse Public Rooms
              </Link>
              <button
                type="button"
                onClick={() => setHowToOpen(true)}
                className="inline-flex items-center gap-2 rounded-full border border-sand bg-canvas px-5 py-2.5 text-sm font-bold text-plum hover:bg-surface transition cursor-pointer"
              >
                <BookOpen className="h-4 w-4 text-gold" />
                How to Play
              </button>
            </div>

            {/* Fanned Animated Card Showcase */}
            <div className="relative mt-10 h-56 sm:h-64 w-full max-w-md flex items-center justify-center">
              {SHOWCASE_CARDS.map((card, idx) => (
                <motion.div
                  key={card.id}
                  initial={{ opacity: 0, y: 28, rotate: 0 }}
                  animate={{ opacity: 1, y: card.y, x: card.x, rotate: card.rotate }}
                  whileHover={{ y: card.y - 18, scale: 1.07, zIndex: 20 }}
                  transition={{
                    duration: 0.55,
                    delay: idx * 0.08,
                    ease: [0.22, 1, 0.36, 1],
                  }}
                  style={{ zIndex: card.z }}
                  className="absolute w-28 sm:w-32 aspect-[2/3] rounded-[16px] overflow-hidden border-2 border-canvas shadow-card cursor-pointer"
                >
                  <img
                    src={`/cards/thumbnails/${card.id}.webp`}
                    alt={`LICK IT illustrated card ${card.id}`}
                    className="h-full w-full object-cover"
                    draggable={false}
                  />
                </motion.div>
              ))}
            </div>
          </div>

          {/* Right Column: Identity + Create / Join Room Card */}
          <div className="lg:col-span-6">
            <div className="rounded-3xl border border-sand bg-surface/85 p-5 sm:p-7 shadow-panel backdrop-blur-xs">
              {/* Nickname & Avatar Picker */}
              <div>
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="home-nickname"
                    className="text-xs font-bold uppercase tracking-[0.14em] text-plum/80"
                  >
                    Your Tabletop Identity
                  </label>
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-plum/70">
                    <span
                      className={`h-2 w-2 rounded-full ${
                        connectionStatus === 'connected' ? 'bg-teal' : 'bg-gold animate-pulse'
                      }`}
                    />
                    {connectionStatus === 'connected' ? 'Server Ready' : 'Connecting...'}
                  </span>
                </div>

                <input
                  id="home-nickname"
                  type="text"
                  maxLength={24}
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Enter your nickname..."
                  className="mt-2 w-full rounded-2xl border border-sand bg-canvas px-4 py-3 text-base font-semibold text-ink placeholder:text-plum/45 focus:border-coral focus:outline-none"
                />

                {/* Avatar Grid */}
                <div className="mt-3 flex flex-wrap gap-2" role="radiogroup" aria-label="Choose avatar">
                  {AVATAR_PRESETS.map((preset) => {
                    const selected = avatarId === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => {
                          setAvatarId(preset.id);
                          playSound('cardSelect');
                        }}
                        title={preset.name}
                        aria-label={preset.name}
                        aria-checked={selected}
                        role="radio"
                        className={`flex h-10 w-10 items-center justify-center rounded-full border-2 text-lg transition cursor-pointer ${
                          selected
                            ? 'border-coral scale-110 ring-2 ring-coral/30 shadow-sm'
                            : 'border-sand hover:scale-105'
                        }`}
                        style={{ backgroundColor: preset.bgColor }}
                      >
                        {preset.emoji}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Divider Tabs: Create vs Join */}
              <div className="mt-6 grid grid-cols-2 gap-1.5 rounded-2xl bg-canvas/80 p-1 border border-sand">
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('create');
                    setFormError(null);
                  }}
                  className={`flex items-center justify-center gap-2 rounded-xl py-2.5 text-sm font-bold transition cursor-pointer ${
                    activeTab === 'create'
                      ? 'bg-ink text-canvas shadow-xs'
                      : 'text-plum hover:text-ink'
                  }`}
                >
                  <Plus className="h-4 w-4" />
                  Create Room
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('join');
                    setFormError(null);
                  }}
                  className={`flex items-center justify-center gap-2 rounded-xl py-2.5 text-sm font-bold transition cursor-pointer ${
                    activeTab === 'join'
                      ? 'bg-ink text-canvas shadow-xs'
                      : 'text-plum hover:text-ink'
                  }`}
                >
                  <DoorOpen className="h-4 w-4" />
                  Join by Code
                </button>
              </div>

              {formError && (
                <div
                  role="alert"
                  className="mt-4 rounded-2xl border border-coral/40 bg-[#FFF2EF] px-4 py-2.5 text-sm font-medium text-ink"
                >
                  {formError}
                </div>
              )}

              {activeTab === 'create' ? (
                <form onSubmit={handleCreateRoom} className="mt-5 space-y-4">
                  <div>
                    <label
                      htmlFor="create-room-name"
                      className="block text-xs font-bold uppercase tracking-[0.12em] text-plum/80"
                    >
                      Room Name
                    </label>
                    <input
                      id="create-room-name"
                      type="text"
                      maxLength={40}
                      value={roomName}
                      onChange={(e) => setRoomName(e.target.value)}
                      className="mt-1.5 w-full rounded-2xl border border-sand bg-canvas px-4 py-2.5 text-sm font-semibold text-ink focus:border-coral focus:outline-none"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <span className="block text-xs font-bold uppercase tracking-[0.12em] text-plum/80">
                        Visibility
                      </span>
                      <div className="mt-1.5 grid grid-cols-2 gap-1.5">
                        <button
                          type="button"
                          onClick={() => setVisibility('public')}
                          className={`flex items-center justify-center gap-1 rounded-xl border py-2 text-xs font-bold transition cursor-pointer ${
                            visibility === 'public'
                              ? 'border-teal bg-teal/15 text-teal'
                              : 'border-sand bg-canvas text-plum'
                          }`}
                        >
                          <Globe className="h-3.5 w-3.5" />
                          Public
                        </button>
                        <button
                          type="button"
                          onClick={() => setVisibility('private')}
                          className={`flex items-center justify-center gap-1 rounded-xl border py-2 text-xs font-bold transition cursor-pointer ${
                            visibility === 'private'
                              ? 'border-lavender bg-lavender/15 text-lavender'
                              : 'border-sand bg-canvas text-plum'
                          }`}
                        >
                          <Lock className="h-3.5 w-3.5" />
                          Private
                        </button>
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor="create-max-players"
                        className="block text-xs font-bold uppercase tracking-[0.12em] text-plum/80"
                      >
                        Max Players ({maxPlayers})
                      </label>
                      <input
                        id="create-max-players"
                        type="range"
                        min={MIN_PLAYERS}
                        max={MAX_PLAYERS}
                        value={maxPlayers}
                        onChange={(e) => setMaxPlayers(Number(e.target.value))}
                        className="mt-3 w-full accent-coral cursor-pointer"
                      />
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="create-winning-score"
                      className="block text-xs font-bold uppercase tracking-[0.12em] text-plum/80"
                    >
                      Winning Score: <span className="font-code text-ink">{winningScore} pts</span>
                    </label>
                    <input
                      id="create-winning-score"
                      type="range"
                      min={10}
                      max={60}
                      step={5}
                      value={winningScore}
                      onChange={(e) => setWinningScore(Number(e.target.value))}
                      className="mt-2 w-full accent-gold cursor-pointer"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={submitting || connectionStatus !== 'connected'}
                    className="w-full inline-flex items-center justify-center gap-2 rounded-full bg-coral px-6 py-3.5 text-base font-bold text-canvas shadow-card hover:brightness-105 disabled:opacity-55 transition cursor-pointer"
                  >
                    {submitting ? 'Creating Table...' : 'Create Game Room'}
                    <ArrowRight className="h-4 w-4" />
                  </button>
                </form>
              ) : (
                <form onSubmit={handleJoinRoom} className="mt-5 space-y-4">
                  <div>
                    <label
                      htmlFor="join-room-code"
                      className="block text-xs font-bold uppercase tracking-[0.12em] text-plum/80"
                    >
                      Room Code
                    </label>
                    <input
                      id="join-room-code"
                      type="text"
                      maxLength={8}
                      value={roomCode}
                      onChange={(e) =>
                        setRoomCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))
                      }
                      placeholder="e.g. LICK42"
                      className="mt-1.5 w-full rounded-2xl border border-sand bg-canvas px-4 py-3 font-code text-xl font-bold tracking-[0.2em] uppercase text-ink placeholder:text-plum/35 focus:border-coral focus:outline-none text-center"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={submitting || connectionStatus !== 'connected'}
                    className="w-full inline-flex items-center justify-center gap-2 rounded-full bg-coral px-6 py-3.5 text-base font-bold text-canvas shadow-card hover:brightness-105 disabled:opacity-55 transition cursor-pointer"
                  >
                    {submitting ? 'Joining Table...' : 'Join Game Room'}
                    <ArrowRight className="h-4 w-4" />
                  </button>
                </form>
              )}
            </div>

            {/* Subtle footer stats */}
            <div className="mt-4 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-xs font-semibold text-plum/70">
              <span className="inline-flex items-center gap-1.5">
                <Users className="h-3.5 w-3.5 text-teal" />
                3-Player &amp; Classic 4–12 Rules
              </span>
              <span>·</span>
              <span>Instant Shareable Invite Links</span>
              <span>·</span>
              <span>Play as Guest or Account</span>
            </div>
          </div>
        </div>
      </section>

      <HowToPlayModal open={howToOpen} onClose={() => setHowToOpen(false)} />
    </div>
  );
}
