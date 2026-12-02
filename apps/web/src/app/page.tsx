'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { motion, useReducedMotion } from 'framer-motion';
import {
  ArrowRight,
  BookOpen,
  Compass,
  DoorOpen,
  Feather,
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
import { AvatarBadge, getAvatarPreset } from '@/components/AvatarBadge';
import {
  BotanicalCorner,
  ChapterDivider,
  PageTurnShell,
  ParchmentSheet,
  WaxSealBadge,
  WoodlandHorizon,
} from '@/components/StorybookOrnaments';
import { playSound } from '@/lib/sound';
import { CARD_DECK_VERSION } from '@/lib/cards';

const SHOWCASE_CARDS = [
  { id: 'card_001', rotate: -18, y: 26, z: 1, floatDelay: 0 },
  { id: 'card_012', rotate: -9, y: 10, z: 2, floatDelay: 0.4 },
  { id: 'card_045', rotate: 0, y: 0, z: 3, floatDelay: 0.8 },
  { id: 'card_085', rotate: 9, y: 10, z: 2, floatDelay: 1.2 },
  { id: 'card_118', rotate: 18, y: 26, z: 1, floatDelay: 1.6 },
];

const GALLERY_PLATES = [
  { id: 'card_004', caption: 'Plate IV' },
  { id: 'card_028', caption: 'Plate XXVIII' },
  { id: 'card_063', caption: 'Plate LXIII' },
  { id: 'card_077', caption: 'Plate LXXVII' },
  { id: 'card_102', caption: 'Plate CII' },
  { id: 'card_134', caption: 'Plate CXXXIV' },
];

const SCORE_PRESETS = [15, 30, 40, 50] as const;

export default function HomePage() {
  const router = useRouter();
  const prefersReducedMotion = useReducedMotion();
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

  const scrollToFolio = (tab: 'create' | 'join') => {
    setActiveTab(tab);
    setFormError(null);
    const el = document.getElementById('prepare-chapter');
    if (el) {
      el.scrollIntoView({ behavior: prefersReducedMotion ? 'auto' : 'smooth', block: 'start' });
    }
  };

  const handleCreateRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const trimmedName = displayName.trim();
    if (!trimmedName) {
      setFormError('Inscribe your nickname so companions know who sits at the table.');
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
      setFormError('Inscribe your nickname before entering a table.');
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

  const activePreset = getAvatarPreset(avatarId);

  return (
    <PageTurnShell chapterKey="home" className="overflow-x-hidden">
      {/* ============================================================
          ACT I — ENCHANTED BOOK-COVER HERO
         ============================================================ */}
      <section className="surface-forest relative overflow-hidden border-b border-[#B69A62]/35 pb-20 pt-10 sm:pb-28 sm:pt-14">
        {/* Candlelight radial glow behind the fanned cards */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute left-1/2 top-24 h-[440px] w-[min(92vw,760px)] -translate-x-1/2 rounded-full bg-[radial-gradient(ellipse_at_center,rgba(212,186,130,0.22)_0%,rgba(113,61,70,0.12)_42%,transparent_72%)] blur-2xl"
        />

        {/* Delicate gilded cover frame corners on larger screens */}
        <div
          aria-hidden="true"
          className="pointer-events-none mx-auto hidden max-w-6xl lg:block"
        >
          <BotanicalCorner position="tl" className="top-6 left-6 h-11 w-11 opacity-55" />
          <BotanicalCorner position="tr" className="top-6 right-6 h-11 w-11 opacity-55" />
        </div>

        <div className="relative z-10 mx-auto max-w-5xl px-4 sm:px-6 lg:px-8 text-center">
          <ChapterDivider
            label="PROLOGUE · AN ILLUSTRATED STORYTELLING GAME"
            tone="dark"
            className="mx-auto max-w-xl"
          />

          <h1 className="mx-auto mt-6 max-w-4xl font-display text-4xl sm:text-5xl lg:text-6xl font-bold tracking-tight text-[#F7EFE0] leading-[1.08]">
            Every card holds{' '}
            <span className="italic font-normal text-[#D4BA82]">a secret.</span>{' '}
            Every story begins with a clue.
          </h1>

          <p className="mx-auto mt-5 max-w-2xl font-literary text-xl sm:text-2xl italic text-[#D8C5A5] leading-relaxed">
            Gather three to twelve companions around the lantern-lit table. Whisper a riddle,
            weave an illusion from 150 hand-illustrated plates, and read the minds of your friends.
          </p>

          {/* Visual Focal Point: Fanned Tabletop Arc of 5 Real Illustrated Cards */}
          <div className="relative mx-auto mt-10 sm:mt-12 flex h-56 sm:h-72 w-full max-w-3xl items-end justify-center overflow-hidden px-2 pb-4">
            {/* Open-book golden hearth light beneath the fan */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute bottom-1 left-1/2 h-24 w-[80%] max-w-lg -translate-x-1/2 rounded-full bg-[radial-gradient(ellipse_at_center,rgba(212,186,130,0.34)_0%,rgba(182,154,98,0.1)_52%,transparent_75%)] blur-xl"
            />

            <div className="relative flex items-end justify-center">
              {SHOWCASE_CARDS.map((card, idx) => {
                const offsetIndex = idx - 2; // -2, -1, 0, 1, 2
                return (
                  <motion.div
                    key={card.id}
                    initial={
                      prefersReducedMotion
                        ? { opacity: 1, y: card.y, rotate: card.rotate }
                        : { opacity: 0, y: card.y + 34, rotate: 0 }
                    }
                    animate={
                      prefersReducedMotion
                        ? { opacity: 1, y: card.y, rotate: card.rotate }
                        : {
                            opacity: 1,
                            y: [card.y, card.y - 5, card.y],
                            rotate: card.rotate,
                          }
                    }
                    whileHover={
                      prefersReducedMotion
                        ? undefined
                        : { y: card.y - 20, scale: 1.07, zIndex: 30 }
                    }
                    transition={
                      prefersReducedMotion
                        ? { duration: 0.01 }
                        : {
                            opacity: { duration: 0.55, delay: idx * 0.08 },
                            rotate: { duration: 0.65, delay: idx * 0.08, ease: [0.22, 1, 0.36, 1] },
                            y: {
                              duration: 5.5,
                              delay: card.floatDelay,
                              repeat: Infinity,
                              ease: 'easeInOut',
                            },
                          }
                    }
                    style={{
                      zIndex: card.z,
                      marginLeft: idx === 0 ? 0 : undefined,
                    }}
                    className={`relative -mx-5 sm:-mx-4 w-24 sm:w-36 md:w-40 aspect-[2/3] shrink-0 rounded-[14px] sm:rounded-[18px] overflow-hidden border-2 border-[#D4BA82]/75 bg-[#0F1F1C] shadow-[0_18px_36px_-10px_rgba(7,15,13,0.85)] cursor-pointer transition-shadow hover:border-[#F7EFE0] ${
                      Math.abs(offsetIndex) === 2 ? 'opacity-90 sm:opacity-100' : ''
                    }`}
                  >
                    <img
                      src={`/cards/thumbnails/${card.id}.webp?v=${CARD_DECK_VERSION}`}
                      alt={`LICK IT illustrated card ${card.id}`}
                      className="h-full w-full object-cover"
                      draggable={false}
                    />
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 rounded-[12px] sm:rounded-[16px] ring-1 ring-inset ring-[#F7EFE0]/25"
                    />
                  </motion.div>
                );
              })}
            </div>
          </div>

          {/* Storybook Action Ribbon */}
          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => scrollToFolio('create')}
              className="wax-seal-btn inline-flex min-h-[46px] items-center justify-center gap-2 rounded-full px-7 py-3 text-sm sm:text-base font-semibold tracking-wide cursor-pointer"
            >
              <Feather className="h-4 w-4 text-[#D4BA82]" />
              Open a New Story
            </button>

            <button
              type="button"
              onClick={() => scrollToFolio('join')}
              className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-full border border-[#B69A62]/60 bg-[#223C36]/80 px-6 py-3 text-sm sm:text-base font-semibold text-[#F0E5CF] hover:border-[#D4BA82] hover:bg-[#223C36] transition cursor-pointer"
            >
              <DoorOpen className="h-4 w-4 text-[#D4BA82]" />
              Join with Room Code
            </button>

            <Link
              href="/rooms"
              className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-full border border-[#B69A62]/40 bg-[#0F1F1C]/65 px-5 py-3 text-sm font-semibold text-[#D8C5A5] hover:border-[#D4BA82]/75 hover:text-[#F7EFE0] transition"
            >
              <Compass className="h-4 w-4 text-[#B69A62]" />
              Browse Open Tables
            </Link>

            <button
              type="button"
              onClick={() => setHowToOpen(true)}
              className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-full border border-transparent px-4 py-3 text-sm font-semibold text-[#D4BA82] hover:bg-[#223C36]/55 hover:text-[#F7EFE0] transition cursor-pointer"
            >
              <BookOpen className="h-4 w-4" />
              How to Play
            </button>
          </div>
        </div>

        <WoodlandHorizon />
      </section>

      {/* ============================================================
          ACT II — "PREPARE YOUR CHAPTER" PARCHMENT FOLIO
         ============================================================ */}
      <section
        id="prepare-chapter"
        className="relative bg-[#0F1F1C] px-4 sm:px-6 lg:px-8 py-12 sm:py-16"
      >
        <div className="mx-auto max-w-5xl">
          <div className="mb-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <p className="font-literary text-xs sm:text-sm font-semibold uppercase tracking-[0.22em] text-[#D4BA82]">
                Chapter I · Tabletop Folio
              </p>
              <h2 className="mt-1 font-display text-2xl sm:text-3xl font-bold text-[#F7EFE0]">
                Prepare Your Chapter
              </h2>
            </div>

            <WaxSealBadge tone={connectionStatus === 'connected' ? 'forest' : 'gold'}>
              <span
                className={`h-2 w-2 rounded-full ${
                  connectionStatus === 'connected'
                    ? 'bg-[#6CC9A3]'
                    : 'bg-[#713D46] animate-pulse'
                }`}
              />
              {connectionStatus === 'connected' ? 'Server Ready' : 'Connecting...'}
            </WaxSealBadge>
          </div>

          {/* Open-Book Parchment Spread */}
          <ParchmentSheet ornate className="p-5 sm:p-8 lg:p-10">
            <div className="grid gap-8 lg:grid-cols-12 lg:gap-10">
              {/* LEFT FOLIO PAGE: Traveler Identity */}
              <div className="lg:col-span-6 flex flex-col justify-between space-y-6 lg:pr-6 lg:border-r lg:border-[#B69A62]/35">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-literary text-xs font-bold uppercase tracking-[0.2em] text-[#713D46]">
                      Folio I · Traveler Identity
                    </span>
                    <span className="font-literary text-xs italic text-[#645244]">
                      Guest or Chronicler
                    </span>
                  </div>

                  {/* Bookplate preview */}
                  <div className="mt-4 flex items-center gap-4 rounded-2xl border border-[#D8C5A5] bg-[#F7EFE0]/85 p-3.5 shadow-xs">
                    <AvatarBadge
                      avatarId={avatarId}
                      name={displayName || 'Traveler'}
                      size="lg"
                      isStoryteller
                    />
                    <div className="min-w-0 flex-1">
                      <p className="font-literary text-xs uppercase tracking-[0.16em] text-[#645244]">
                        Seated as
                      </p>
                      <p className="truncate font-display text-xl font-bold text-[#172B27]">
                        {displayName.trim() || 'Unnamed Traveler'}
                      </p>
                      <p className="font-literary text-sm italic text-[#713D46]">
                        {activePreset.name}
                      </p>
                    </div>
                  </div>

                  {/* Nickname input */}
                  <div className="mt-5">
                    <label
                      htmlFor="home-nickname"
                      className="block font-literary text-xs font-bold uppercase tracking-[0.18em] text-[#645244]"
                    >
                      Your Tabletop Nickname
                    </label>
                    <input
                      id="home-nickname"
                      type="text"
                      maxLength={24}
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder="Enter your nickname..."
                      className="mt-2 w-full rounded-xl border border-[#B69A62]/60 bg-[#F7EFE0] px-4 py-3 text-base font-semibold text-[#342820] placeholder:font-literary placeholder:italic placeholder:text-[#645244]/60 focus:border-[#713D46] focus:outline-none"
                    />
                  </div>

                  {/* Illustrated Portrait Medallion Picker */}
                  <div className="mt-5">
                    <div className="flex items-center justify-between">
                      <span className="font-literary text-xs font-bold uppercase tracking-[0.18em] text-[#645244]">
                        Choose Your Portrait Crest
                      </span>
                      <span className="font-literary text-xs italic text-[#645244]">
                        {activePreset.name}
                      </span>
                    </div>
                    <div
                      className="mt-3 grid grid-cols-6 gap-2.5 sm:gap-3"
                      role="radiogroup"
                      aria-label="Choose portrait crest"
                    >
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
                            className={`flex items-center justify-center rounded-full p-0.5 transition-transform cursor-pointer ${
                              selected
                                ? 'scale-110 ring-2 ring-[#713D46] ring-offset-2 ring-offset-[#F0E5CF]'
                                : 'opacity-85 hover:opacity-100 hover:scale-105'
                            }`}
                          >
                            <AvatarBadge avatarId={preset.id} name={preset.name} size="md" />
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                <p className="font-literary text-sm italic text-[#645244] border-t border-[#D8C5A5] pt-4">
                  3-player &amp; classic 4–12 rules supported automatically. Share an invite link
                  the moment your table opens.
                </p>
              </div>

              {/* RIGHT FOLIO PAGE: Create or Join Table */}
              <div className="lg:col-span-6 flex flex-col justify-between">
                <div>
                  <span className="font-literary text-xs font-bold uppercase tracking-[0.2em] text-[#713D46]">
                    Folio II · Open or Enter a Table
                  </span>

                  {/* Folio Tab Switcher */}
                  <div className="mt-3 grid grid-cols-2 gap-1.5 rounded-xl border border-[#D8C5A5] bg-[#D8C5A5]/45 p-1">
                    <button
                      type="button"
                      onClick={() => {
                        setActiveTab('create');
                        setFormError(null);
                      }}
                      className={`flex min-h-[42px] items-center justify-center gap-2 rounded-lg py-2 text-xs sm:text-sm font-bold transition cursor-pointer ${
                        activeTab === 'create'
                          ? 'bg-[#172B27] text-[#F7EFE0] shadow-xs border border-[#B69A62]/45'
                          : 'text-[#645244] hover:text-[#172B27]'
                      }`}
                    >
                      <Plus className="h-4 w-4 text-[#D4BA82]" />
                      Begin a New Table
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setActiveTab('join');
                        setFormError(null);
                      }}
                      className={`flex min-h-[42px] items-center justify-center gap-2 rounded-lg py-2 text-xs sm:text-sm font-bold transition cursor-pointer ${
                        activeTab === 'join'
                          ? 'bg-[#172B27] text-[#F7EFE0] shadow-xs border border-[#B69A62]/45'
                          : 'text-[#645244] hover:text-[#172B27]'
                      }`}
                    >
                      <DoorOpen className="h-4 w-4 text-[#D4BA82]" />
                      Enter by Code
                    </button>
                  </div>

                  {formError && (
                    <div
                      role="alert"
                      className="mt-4 rounded-xl border border-[#713D46]/45 bg-[#713D46]/10 px-4 py-2.5 text-sm font-medium text-[#572C34]"
                    >
                      {formError}
                    </div>
                  )}

                  {activeTab === 'create' ? (
                    <form onSubmit={handleCreateRoom} className="mt-5 space-y-4">
                      <div>
                        <label
                          htmlFor="create-room-name"
                          className="block font-literary text-xs font-bold uppercase tracking-[0.18em] text-[#645244]"
                        >
                          Salon Title
                        </label>
                        <input
                          id="create-room-name"
                          type="text"
                          maxLength={40}
                          value={roomName}
                          onChange={(e) => setRoomName(e.target.value)}
                          className="mt-1.5 w-full rounded-xl border border-[#B69A62]/60 bg-[#F7EFE0] px-4 py-2.5 text-sm font-semibold text-[#342820] focus:border-[#713D46] focus:outline-none"
                        />
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <span className="block font-literary text-xs font-bold uppercase tracking-[0.18em] text-[#645244]">
                            Table Visibility
                          </span>
                          <div className="mt-1.5 grid grid-cols-2 gap-1.5">
                            <button
                              type="button"
                              onClick={() => setVisibility('public')}
                              className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border py-2 text-xs font-bold transition cursor-pointer ${
                                visibility === 'public'
                                  ? 'border-[#172B27] bg-[#172B27] text-[#F7EFE0]'
                                  : 'border-[#D8C5A5] bg-[#F7EFE0] text-[#645244] hover:border-[#B69A62]'
                              }`}
                            >
                              <Globe className="h-3.5 w-3.5 text-[#D4BA82]" />
                              Public
                            </button>
                            <button
                              type="button"
                              onClick={() => setVisibility('private')}
                              className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border py-2 text-xs font-bold transition cursor-pointer ${
                                visibility === 'private'
                                  ? 'border-[#713D46] bg-[#713D46] text-[#F7EFE0]'
                                  : 'border-[#D8C5A5] bg-[#F7EFE0] text-[#645244] hover:border-[#B69A62]'
                              }`}
                            >
                              <Lock className="h-3.5 w-3.5 text-[#D4BA82]" />
                              Private
                            </button>
                          </div>
                        </div>

                        <div>
                          <label
                            htmlFor="create-max-players"
                            className="flex items-center justify-between font-literary text-xs font-bold uppercase tracking-[0.18em] text-[#645244]"
                          >
                            <span>Seats</span>
                            <span className="font-code text-xs font-bold text-[#172B27]">
                              {maxPlayers} players
                            </span>
                          </label>
                          <input
                            id="create-max-players"
                            type="range"
                            min={MIN_PLAYERS}
                            max={MAX_PLAYERS}
                            value={maxPlayers}
                            onChange={(e) => setMaxPlayers(Number(e.target.value))}
                            className="mt-3.5 w-full accent-[#713D46] cursor-pointer"
                          />
                        </div>
                      </div>

                      <div>
                        <span className="block font-literary text-xs font-bold uppercase tracking-[0.18em] text-[#645244]">
                          Victory Threshold
                        </span>
                        <div className="mt-1.5 grid grid-cols-4 gap-2">
                          {SCORE_PRESETS.map((score) => {
                            const active = winningScore === score;
                            return (
                              <button
                                key={score}
                                type="button"
                                onClick={() => setWinningScore(score)}
                                className={`min-h-[40px] rounded-xl border text-xs sm:text-sm font-bold transition cursor-pointer ${
                                  active
                                    ? 'border-[#B69A62] bg-[#172B27] text-[#D4BA82] shadow-xs'
                                    : 'border-[#D8C5A5] bg-[#F7EFE0] text-[#645244] hover:border-[#B69A62]'
                                }`}
                              >
                                {score} pts
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <button
                        type="submit"
                        disabled={submitting || connectionStatus !== 'connected'}
                        className="wax-seal-btn mt-2 w-full inline-flex min-h-[48px] items-center justify-center gap-2 rounded-full px-6 py-3.5 text-base font-bold disabled:opacity-55 cursor-pointer"
                      >
                        {submitting ? 'Preparing Table...' : 'Create Game Room'}
                        <ArrowRight className="h-4 w-4 text-[#D4BA82]" />
                      </button>
                    </form>
                  ) : (
                    <form onSubmit={handleJoinRoom} className="mt-5 space-y-4">
                      <div>
                        <label
                          htmlFor="join-room-code"
                          className="block font-literary text-xs font-bold uppercase tracking-[0.18em] text-[#645244]"
                        >
                          Invitation Code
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
                          className="mt-1.5 w-full rounded-xl border border-[#B69A62]/70 bg-[#F7EFE0] px-4 py-3.5 text-center font-code text-2xl font-bold uppercase tracking-[0.26em] text-[#172B27] placeholder:font-literary placeholder:text-base placeholder:tracking-normal placeholder:normal-case placeholder:italic placeholder:text-[#645244]/55 focus:border-[#713D46] focus:outline-none"
                        />
                        <p className="mt-2 font-literary text-sm italic text-[#645244]">
                          Ask your host for the 6-character code or follow their direct invite
                          link.
                        </p>
                      </div>

                      <button
                        type="submit"
                        disabled={submitting || connectionStatus !== 'connected'}
                        className="wax-seal-btn w-full inline-flex min-h-[48px] items-center justify-center gap-2 rounded-full px-6 py-3.5 text-base font-bold disabled:opacity-55 cursor-pointer"
                      >
                        {submitting ? 'Entering Salon...' : 'Join Game Room'}
                        <ArrowRight className="h-4 w-4 text-[#D4BA82]" />
                      </button>
                    </form>
                  )}
                </div>

                <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-[#D8C5A5] pt-4 text-xs text-[#645244]">
                  <span className="inline-flex items-center gap-1.5 font-medium">
                    <Users className="h-3.5 w-3.5 text-[#713D46]" />
                    3–12 Players Live
                  </span>
                  <Link
                    href="/rooms"
                    className="inline-flex items-center gap-1 font-semibold text-[#172B27] hover:text-[#713D46] transition-colors"
                  >
                    View Open Registry
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </div>
              </div>
            </div>
          </ParchmentSheet>
        </div>
      </section>

      {/* ============================================================
          ACT III — "HOW A CHAPTER UNFOLDS" ILLUMINATED SPREAD
         ============================================================ */}
      <section className="surface-parchment relative border-t border-[#B69A62]/45 px-4 sm:px-6 lg:px-8 py-14 sm:py-20">
        <div className="mx-auto max-w-6xl">
          <ChapterDivider
            label="CHAPTER II · HOW A CHAPTER UNFOLDS"
            tone="light"
            className="mx-auto max-w-lg"
          />

          <h2 className="mt-5 text-center font-display text-3xl sm:text-4xl font-bold text-[#172B27]">
            Three Moments of Enchantment
          </h2>
          <p className="mx-auto mt-2 max-w-xl text-center font-literary text-lg sm:text-xl italic text-[#645244]">
            Each round is a miniature fable told in images, whispers, and intuition.
          </p>

          {/* Three Literary Columns */}
          <div className="mt-10 grid gap-6 md:grid-cols-3">
            {[
              {
                numeral: 'I.',
                title: 'Whisper a Clue',
                body: 'The Storyteller chooses one illustrated card from their hand and offers a phrase, song lyric, or riddle — poetic enough to intrigue, never too obvious.',
              },
              {
                numeral: 'II.',
                title: 'Weave the Illusion',
                body: 'Every companion selects a card from their own hand that matches the clue, slipping it face-down onto the velvet table to disguise the true card.',
              },
              {
                numeral: 'III.',
                title: 'Uncover the Truth',
                body: 'All cards are shuffled and revealed. Place your vote to find the Storyteller’s card — and earn bonus points whenever rivals fall for your decoy.',
              },
            ].map((step) => (
              <div
                key={step.numeral}
                className="relative rounded-2xl border border-[#D8C5A5] bg-[#F7EFE0]/85 p-6 shadow-xs"
              >
                <span className="font-display text-3xl font-bold text-[#B69A62]">
                  {step.numeral}
                </span>
                <h3 className="mt-2 font-display text-xl font-bold text-[#172B27]">
                  {step.title}
                </h3>
                <p className="mt-2.5 font-literary text-lg leading-relaxed text-[#645244]">
                  {step.body}
                </p>
              </div>
            ))}
          </div>

          {/* Curated Gallery of Real Illustrated Plates */}
          <div className="mt-14">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2 mb-5">
              <div>
                <p className="font-literary text-xs font-bold uppercase tracking-[0.2em] text-[#713D46]">
                  From the 150-Card Archive
                </p>
                <h3 className="font-display text-2xl font-bold text-[#172B27]">
                  Glimpses of the Illustrated Deck
                </h3>
              </div>
              <span className="inline-flex items-center gap-1.5 font-literary text-sm italic text-[#645244]">
                <Sparkles className="h-4 w-4 text-[#B69A62]" />
                Every match deals a fresh dreamscape
              </span>
            </div>

            <div className="grid grid-cols-3 sm:grid-cols-6 gap-3 sm:gap-4">
              {GALLERY_PLATES.map((plate) => (
                <figure
                  key={plate.id}
                  className="group flex flex-col items-center"
                >
                  <div className="w-full aspect-[2/3] overflow-hidden rounded-xl border border-[#B69A62]/65 bg-[#172B27] shadow-card transition-transform duration-300 group-hover:-translate-y-1.5">
                    <img
                      src={`/cards/thumbnails/${plate.id}.webp?v=${CARD_DECK_VERSION}`}
                      alt={`Storybook gallery ${plate.caption}`}
                      loading="lazy"
                      className="h-full w-full object-cover"
                      draggable={false}
                    />
                  </div>
                  <figcaption className="mt-2 font-literary text-xs italic text-[#645244]">
                    {plate.caption}
                  </figcaption>
                </figure>
              ))}
            </div>
          </div>
        </div>
      </section>

      <HowToPlayModal open={howToOpen} onClose={() => setHowToOpen(false)} />
    </PageTurnShell>
  );
}
