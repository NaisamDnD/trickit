'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { motion, useReducedMotion } from 'framer-motion';
import { ArrowRight, DoorOpen, Globe, Lock, Plus, Users } from 'lucide-react';
import {
  AVATAR_PRESETS,
  DEFAULT_ROOM_SETTINGS,
  MAX_PLAYERS,
  MIN_PLAYERS,
  type RoomVisibility,
} from '@lick-it/shared';
import { useGame } from '@/lib/game-store';
import { AvatarBadge, getAvatarPreset } from '@/components/AvatarBadge';
import {
  ChapterDivider,
  PageTurnShell,
  ParchmentSheet,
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

const FOCUS_RING =
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D4BA82]';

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
      setFormError('Enter a nickname so other players know who is at the table.');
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
      setFormError('Enter a nickname before joining a table.');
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
          ACT I — BOOK-COVER HERO
         ============================================================ */}
      <section className="surface-forest relative overflow-hidden border-b border-[#B69A62]/30 pt-10 sm:pt-12 pb-0">
        <div className="relative z-10 mx-auto max-w-5xl px-4 sm:px-6 lg:px-8 text-center">
          <ChapterDivider
            label="A storytelling card game for 3–12 players"
            tone="dark"
            serif={false}
            className="mx-auto"
          />

          <h1 className="mx-auto mt-4 max-w-[22ch] font-display text-4xl sm:text-5xl lg:text-[56px] font-medium tracking-tight text-[#F7EFE0] leading-[1.08]">
            Every card holds <span className="text-[#D4BA82]">a secret</span>, every story begins
            with a clue
          </h1>

          <p className="mx-auto mt-5 max-w-2xl font-sans text-[18px] leading-relaxed text-[#D8C5A5]">
            One player whispers a clue for a card in their hand. Everyone else slips in a card of
            their own to match it, then the table votes on which one was the storyteller&apos;s.
            250 hand-illustrated cards, 3 to 12 players.
          </p>

          {/* Primary Actions */}
          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => scrollToFolio('create')}
              className={`wax-seal-btn inline-flex min-h-[46px] items-center justify-center rounded-full px-7 py-3 text-sm sm:text-base font-medium cursor-pointer ${FOCUS_RING}`}
            >
              Open a new story
            </button>

            <button
              type="button"
              onClick={() => scrollToFolio('join')}
              className={`inline-flex min-h-[46px] items-center justify-center rounded-full border border-[#B69A62]/60 bg-[#223C36]/80 px-6 py-3 text-sm sm:text-base font-medium text-[#F0E5CF] hover:border-[#D4BA82] hover:bg-[#223C36] transition-colors cursor-pointer ${FOCUS_RING}`}
            >
              Join with a code
            </button>
          </div>

          {/* Fanned Hand of 5 Illustrated Cards meeting the bottom edge */}
          <div className="relative mx-auto mt-6 sm:mt-8 -mb-6 sm:-mb-8 flex h-52 sm:h-64 md:h-72 w-full max-w-3xl items-end justify-center px-2">
            <div className="relative flex items-end justify-center">
              {SHOWCASE_CARDS.map((card, idx) => {
                const offsetIndex = idx - 2;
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
        </div>
      </section>

      {/* ============================================================
          ACT II — SET UP YOUR TABLE
         ============================================================ */}
      <section
        id="prepare-chapter"
        className="relative bg-[#0F1F1C] px-4 sm:px-6 lg:px-8 py-12 sm:py-16"
      >
        <div className="mx-auto max-w-5xl">
          <div className="mb-6 flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3">
            <div>
              <p className="font-display text-[15px] font-normal text-[#B69A62]">Chapter I</p>
              <h2 className="mt-1 font-display text-2xl sm:text-3xl font-medium text-[#F7EFE0]">
                Set up your table
              </h2>
            </div>

            <span className="inline-flex items-center gap-2 font-sans text-sm font-medium text-[#D8C5A5]">
              <span
                className={`h-2 w-2 rounded-full ${
                  connectionStatus === 'connected'
                    ? 'bg-[#6CC9A3]'
                    : 'bg-[#713D46] animate-pulse'
                }`}
              />
              {connectionStatus === 'connected' ? 'Server ready' : 'Connecting...'}
            </span>
          </div>

          {/* Open-Book Parchment Spread */}
          <ParchmentSheet className="p-5 sm:p-8 lg:p-10">
            <div className="grid gap-8 lg:grid-cols-12 lg:gap-10">
              {/* LEFT FOLIO PAGE: Who you are */}
              <div className="lg:col-span-6 flex flex-col justify-between space-y-6 lg:pr-6 lg:border-r lg:border-[#B69A62]/35">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-sans text-[13px] font-medium text-[#713D46]">
                      Who you are
                    </span>
                    <span className="font-sans text-[13px] font-normal text-[#645244]">
                      Playing as guest
                    </span>
                  </div>

                  {/* Bookplate preview */}
                  <div className="mt-4 flex items-center gap-4 rounded-2xl border border-[#D8C5A5] bg-[#F7EFE0]/85 p-3.5 shadow-xs">
                    <AvatarBadge
                      avatarId={avatarId}
                      name={displayName || 'Unnamed traveler'}
                      size="lg"
                      isStoryteller
                    />
                    <div className="min-w-0 flex-1">
                      <p className="font-sans text-[13px] font-medium text-[#645244]">Seated as</p>
                      <p className="truncate font-display text-xl font-medium text-[#172B27]">
                        {displayName.trim() || 'Unnamed traveler'}
                      </p>
                      <p className="font-sans text-sm font-normal text-[#713D46]">
                        {activePreset.name}
                      </p>
                    </div>
                  </div>

                  {/* Nickname input */}
                  <div className="mt-5">
                    <label
                      htmlFor="home-nickname"
                      className="block font-sans text-[13px] font-medium text-[#645244]"
                    >
                      Nickname
                    </label>
                    <input
                      id="home-nickname"
                      type="text"
                      maxLength={24}
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder="Up to 24 characters"
                      className={`mt-2 w-full rounded-xl border border-[#B69A62]/60 bg-[#F7EFE0] px-4 py-3 font-sans text-base font-medium text-[#342820] placeholder:font-normal placeholder:text-[#645244]/60 focus:border-[#713D46] ${FOCUS_RING}`}
                    />
                  </div>

                  {/* Illustrated Portrait Medallion Picker */}
                  <div className="mt-5">
                    <div className="flex items-center justify-between">
                      <span className="font-sans text-[13px] font-medium text-[#645244]">
                        Portrait
                      </span>
                      <span className="font-sans text-[13px] font-normal text-[#645244]">
                        {activePreset.name}
                      </span>
                    </div>
                    <div
                      className="mt-3 grid grid-cols-6 gap-2.5 sm:gap-3"
                      role="radiogroup"
                      aria-label="Choose portrait"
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
                            className={`flex items-center justify-center rounded-full p-0.5 transition-opacity cursor-pointer ${FOCUS_RING} ${
                              selected
                                ? 'ring-2 ring-[#713D46] ring-offset-2 ring-offset-[#F0E5CF]'
                                : 'opacity-85 hover:opacity-100'
                            }`}
                          >
                            <AvatarBadge avatarId={preset.id} name={preset.name} size="md" />
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                <p className="font-sans text-sm font-normal text-[#645244] border-t border-[#D8C5A5] pt-4 leading-relaxed">
                  Plays with 3, or 4–12 on the classic rules. You get an invite link as soon as the
                  table opens.
                </p>
              </div>

              {/* RIGHT FOLIO PAGE: Open or join a table */}
              <div className="lg:col-span-6 flex flex-col justify-between">
                <div>
                  <span className="font-sans text-[13px] font-medium text-[#713D46]">
                    Open or join a table
                  </span>

                  {/* Folio Tab Switcher */}
                  <div className="mt-3 grid grid-cols-2 gap-1.5 rounded-xl border border-[#D8C5A5] bg-[#D8C5A5]/45 p-1">
                    <button
                      type="button"
                      onClick={() => {
                        setActiveTab('create');
                        setFormError(null);
                      }}
                      className={`flex min-h-[42px] items-center justify-center gap-2 rounded-lg py-2 text-xs sm:text-sm font-medium transition-colors cursor-pointer ${FOCUS_RING} ${
                        activeTab === 'create'
                          ? 'bg-[#172B27] text-[#F7EFE0] border border-[#B69A62]/45'
                          : 'text-[#645244] hover:text-[#172B27]'
                      }`}
                    >
                      <Plus className="h-4 w-4 text-[#D4BA82]" strokeWidth={1.5} />
                      New table
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setActiveTab('join');
                        setFormError(null);
                      }}
                      className={`flex min-h-[42px] items-center justify-center gap-2 rounded-lg py-2 text-xs sm:text-sm font-medium transition-colors cursor-pointer ${FOCUS_RING} ${
                        activeTab === 'join'
                          ? 'bg-[#172B27] text-[#F7EFE0] border border-[#B69A62]/45'
                          : 'text-[#645244] hover:text-[#172B27]'
                      }`}
                    >
                      <DoorOpen className="h-4 w-4 text-[#D4BA82]" strokeWidth={1.5} />
                      Join by code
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
                          className="block font-sans text-[13px] font-medium text-[#645244]"
                        >
                          Table name
                        </label>
                        <input
                          id="create-room-name"
                          type="text"
                          maxLength={40}
                          value={roomName}
                          onChange={(e) => setRoomName(e.target.value)}
                          className={`mt-1.5 w-full rounded-xl border border-[#B69A62]/60 bg-[#F7EFE0] px-4 py-2.5 font-sans text-sm font-medium text-[#342820] focus:border-[#713D46] ${FOCUS_RING}`}
                        />
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <span className="block font-sans text-[13px] font-medium text-[#645244]">
                            Visibility
                          </span>
                          <div className="mt-1.5 grid grid-cols-2 gap-1.5">
                            <button
                              type="button"
                              onClick={() => setVisibility('public')}
                              className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border py-2 text-xs font-medium transition-colors cursor-pointer ${FOCUS_RING} ${
                                visibility === 'public'
                                  ? 'border-[#172B27] bg-[#172B27] text-[#F7EFE0]'
                                  : 'border-[#D8C5A5] bg-[#F7EFE0] text-[#645244] hover:border-[#B69A62]'
                              }`}
                            >
                              <Globe className="h-3.5 w-3.5 text-[#D4BA82]" strokeWidth={1.5} />
                              Public
                            </button>
                            <button
                              type="button"
                              onClick={() => setVisibility('private')}
                              className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border py-2 text-xs font-medium transition-colors cursor-pointer ${FOCUS_RING} ${
                                visibility === 'private'
                                  ? 'border-[#713D46] bg-[#713D46] text-[#F7EFE0]'
                                  : 'border-[#D8C5A5] bg-[#F7EFE0] text-[#645244] hover:border-[#B69A62]'
                              }`}
                            >
                              <Lock className="h-3.5 w-3.5 text-[#D4BA82]" strokeWidth={1.5} />
                              Private
                            </button>
                          </div>
                        </div>

                        <div>
                          <label
                            htmlFor="create-max-players"
                            className="flex items-center justify-between font-sans text-[13px] font-medium text-[#645244]"
                          >
                            <span>Seats</span>
                            <span className="font-sans text-[13px] font-medium tabular-nums text-[#172B27]">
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
                            className={`mt-3.5 w-full accent-[#713D46] cursor-pointer ${FOCUS_RING}`}
                          />
                        </div>
                      </div>

                      <div>
                        <span className="block font-sans text-[13px] font-medium text-[#645244]">
                          Points to win
                        </span>
                        <div className="mt-1.5 grid grid-cols-4 gap-2">
                          {SCORE_PRESETS.map((score) => {
                            const active = winningScore === score;
                            return (
                              <button
                                key={score}
                                type="button"
                                onClick={() => setWinningScore(score)}
                                className={`min-h-[40px] rounded-xl border text-xs sm:text-sm font-medium tabular-nums transition-colors cursor-pointer ${FOCUS_RING} ${
                                  active
                                    ? 'border-[#B69A62] bg-[#172B27] text-[#D4BA82]'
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
                        className={`wax-seal-btn mt-2 w-full inline-flex min-h-[48px] items-center justify-center gap-2 rounded-full px-6 py-3.5 text-base font-medium disabled:opacity-55 cursor-pointer ${FOCUS_RING}`}
                      >
                        {submitting ? 'Preparing table...' : 'Create table'}
                        <ArrowRight className="h-4 w-4 text-[#D4BA82]" strokeWidth={1.5} />
                      </button>
                    </form>
                  ) : (
                    <form onSubmit={handleJoinRoom} className="mt-5 space-y-4">
                      <div>
                        <label
                          htmlFor="join-room-code"
                          className="block font-sans text-[13px] font-medium text-[#645244]"
                        >
                          Invitation code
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
                          className={`mt-1.5 w-full rounded-xl border border-[#B69A62]/70 bg-[#F7EFE0] px-4 py-3.5 text-center font-code text-2xl font-medium tracking-widest text-[#172B27] placeholder:font-sans placeholder:text-base placeholder:tracking-normal placeholder:font-normal placeholder:text-[#645244]/55 focus:border-[#713D46] ${FOCUS_RING}`}
                        />
                        <p className="mt-2 font-sans text-sm font-normal text-[#645244]">
                          Ask your host for the 6-character code or follow their direct invite
                          link.
                        </p>
                      </div>

                      <button
                        type="submit"
                        disabled={submitting || connectionStatus !== 'connected'}
                        className={`wax-seal-btn w-full inline-flex min-h-[48px] items-center justify-center gap-2 rounded-full px-6 py-3.5 text-base font-medium disabled:opacity-55 cursor-pointer ${FOCUS_RING}`}
                      >
                        {submitting ? 'Entering table...' : 'Join table'}
                        <ArrowRight className="h-4 w-4 text-[#D4BA82]" strokeWidth={1.5} />
                      </button>
                    </form>
                  )}
                </div>

                <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-[#D8C5A5] pt-4 text-xs text-[#645244]">
                  <span className="inline-flex items-center gap-1.5 font-medium">
                    <Users className="h-3.5 w-3.5 text-[#713D46]" strokeWidth={1.5} />
                    3–12 players per table
                  </span>
                  <Link
                    href="/rooms"
                    className={`inline-flex items-center gap-1 rounded font-medium text-[#172B27] hover:text-[#713D46] transition-colors ${FOCUS_RING}`}
                  >
                    Browse public tables
                    <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.5} />
                  </Link>
                </div>
              </div>
            </div>
          </ParchmentSheet>
        </div>
      </section>

      {/* ============================================================
          ACT III — HOW A ROUND UNFOLDS
         ============================================================ */}
      <section className="surface-parchment relative border-t border-[#B69A62]/45 px-4 sm:px-6 lg:px-8 py-14 sm:py-20">
        <div className="mx-auto max-w-6xl">
          <ChapterDivider label="Chapter II" tone="light" className="mx-auto max-w-lg" />

          <h2 className="mt-4 text-center font-display text-3xl sm:text-4xl font-medium text-[#172B27]">
            How a round unfolds
          </h2>
          <p className="mx-auto mt-2.5 max-w-xl text-center font-sans text-base sm:text-[17px] font-normal text-[#645244]">
            Each round is a small fable told in pictures, whispers and intuition
          </p>

          {/* Three Steps */}
          <div className="mt-10 grid gap-6 md:grid-cols-3">
            {[
              {
                numeral: 'I.',
                title: 'Whisper a clue',
                body: 'The Storyteller chooses one illustrated card from their hand and offers a phrase, song lyric, or riddle — poetic enough to intrigue, never too obvious.',
              },
              {
                numeral: 'II.',
                title: 'Weave the illusion',
                body: 'Every companion selects a card from their own hand that matches the clue, slipping it face-down onto the velvet table to disguise the true card.',
              },
              {
                numeral: 'III.',
                title: 'Uncover the truth',
                body: 'All cards are shuffled and revealed. Place your vote to find the Storyteller’s card — and earn bonus points whenever rivals fall for your decoy.',
              },
            ].map((step) => (
              <div
                key={step.numeral}
                className="relative rounded-2xl border border-[#D8C5A5] bg-[#F7EFE0]/85 p-6 shadow-xs"
              >
                <span className="font-display text-[22px] font-medium text-[#8A6F3E]">
                  {step.numeral}
                </span>
                <h3 className="mt-2 font-display text-xl font-medium text-[#172B27]">
                  {step.title}
                </h3>
                <p className="mt-2.5 font-sans text-[16px] font-normal leading-relaxed text-[#645244]">
                  {step.body}
                </p>
              </div>
            ))}
          </div>

          {/* Curated Gallery of Real Illustrated Plates */}
          <div className="mt-14">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2 mb-5">
              <div>
                <p className="font-display text-[15px] font-normal text-[#8A6F3E]">
                  From the 250-card deck
                </p>
                <h3 className="mt-1 font-display text-2xl font-medium text-[#172B27]">
                  A few cards from the deck
                </h3>
              </div>
              <span className="font-sans text-sm font-normal text-[#645244]">
                Every match deals a fresh hand
              </span>
            </div>

            <div className="grid grid-cols-3 sm:grid-cols-6 gap-3 sm:gap-4">
              {GALLERY_PLATES.map((plate) => (
                <figure key={plate.id} className="group flex flex-col items-center">
                  <div className="w-full aspect-[2/3] overflow-hidden rounded-xl border border-[#B69A62]/65 bg-[#172B27] shadow-card transition-transform duration-300 group-hover:-translate-y-0.5">
                    <img
                      src={`/cards/thumbnails/${plate.id}.webp?v=${CARD_DECK_VERSION}`}
                      alt={`Storybook gallery ${plate.caption}`}
                      loading="lazy"
                      className="h-full w-full object-cover"
                      draggable={false}
                    />
                  </div>
                  <figcaption className="mt-2 font-display text-[13px] font-normal text-[#8A6F3E]">
                    {plate.caption}
                  </figcaption>
                </figure>
              ))}
            </div>
          </div>
        </div>
      </section>
    </PageTurnShell>
  );
}
