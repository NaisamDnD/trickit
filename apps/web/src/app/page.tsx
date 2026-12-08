'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { m } from 'framer-motion';
import {
  ArrowRight,
  BookOpen,
  Compass,
  DoorOpen,
  Eye,
  Globe,
  Lock,
  Play,
  Plus,
  Sparkles,
  Users,
} from 'lucide-react';
import {
  DEFAULT_AVATAR_ID,
  DEFAULT_ROOM_SETTINGS,
  DISPLAY_NAME_MAX_LENGTH,
  getMaxPlayersCap,
  MAX_PLAYERS,
  MIN_PLAYERS,
  ROOM_CODE_MAX_LENGTH,
  ROOM_NAME_MAX_LENGTH,
  type RoomVisibility,
} from '@trickit/shared';
import { CARD_COUNT } from '@/lib/deck';
import { useGame } from '@/lib/game-store';
import { AvatarBadge, getAvatarPreset } from '@/components/AvatarBadge';
import {
  ChapterDivider,
  MidnightPanel,
  ParchmentSheet,
  WaxSealBadge,
} from '@/components/StorybookOrnaments';
import {
  AmbientFireflies,
  RealmBackdrop,
  VesperGuide,
} from '@/components/FantasyAtmosphere';
import { HowToPlayModal } from '@/components/HowToPlayModal';
import { WakingRealmNotice } from '@/components/WakingRealmNotice';
import { AdSlot } from '@/components/AdSlot';
import { usePremium } from '@/lib/premium';
import {
  CARD_THUMBNAIL_HEIGHT,
  CARD_THUMBNAIL_WIDTH,
  getCardThumbnailUrl,
} from '@/lib/cards';
import { getLocalCardFallbackUrl } from '@/lib/card-fallback';
import { useReducedMotion } from '@/lib/app-providers';
import { useServerReachability, wakeServer } from '@/lib/server-reachability';
import { DeckPicker, GameModeToggles } from '@/components/GameModeToggles';
import { AvatarPicker, Button, buttonClasses, Field, Input } from '@/components/ui';

const SHOWCASE_CARDS = [
  { id: 'card_001', rotate: -18, y: 26, z: 1, floatDelay: 0 },
  { id: 'card_045', rotate: -9, y: 10, z: 2, floatDelay: 0.4 },
  { id: 'card_215', rotate: 0, y: 0, z: 3, floatDelay: 0.8 },
  { id: 'card_177', rotate: 9, y: 10, z: 2, floatDelay: 1.2 },
  { id: 'card_246', rotate: 18, y: 26, z: 1, floatDelay: 1.6 },
];

const GALLERY_PLATES = [
  { id: 'card_028', caption: 'Plate XXVIII' },
  { id: 'card_077', caption: 'Plate LXXVII' },
  { id: 'card_154', caption: 'Plate CLIV' },
  { id: 'card_198', caption: 'Plate CXCVIII' },
  { id: 'card_212', caption: 'Plate CCXII' },
  { id: 'card_242', caption: 'Plate CCXLII' },
];

const REALM_CHAPTERS = [
  {
    numeral: 'I.',
    chapter: 'The Whisper',
    title: 'Offer a single cryptic clue',
    body: 'As Storyteller, choose one illustrated card from your hand and speak a riddle, melody, or memory — clear enough for some companions, subtle enough to keep others guessing.',
    image: '/assets/environments/env-ancient-library.webp',
    realmTag: 'The Grand Archive',
  },
  {
    numeral: 'II.',
    chapter: 'The Illusion',
    title: 'Weave decoys around the fire',
    body: 'Every traveler secretly slips a matching card from their own hand onto the lantern-lit table. All cards shuffle face-down behind our celestial backs, then reveal together.',
    image: '/assets/environments/env-moonlit-clearing.webp',
    realmTag: 'Moonlit Clearing',
  },
  {
    numeral: 'III.',
    chapter: 'The Unmasking',
    title: 'Vote & claim your stardust',
    body: 'Point to the Storyteller’s true card to earn +3 points — and collect +1 bonus point for every friend charmed by your own illusionary card.',
    image: '/assets/environments/env-floating-sanctuary.webp',
    realmTag: 'Starlit Sanctuary',
  },
];

const SCORE_PRESETS = [15, 30, 40, 50] as const;

const FOCUS_RING =
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold-bright';

const SCRIM_FEATHER =
  'linear-gradient(to right, transparent, #000 56px, #000 calc(100% - 56px), transparent), linear-gradient(to bottom, transparent, #000 56px, #000 calc(100% - 56px), transparent)';

export default function HomePage() {
  const router = useRouter();
  const prefersReducedMotion = useReducedMotion();
  const { isSlowConnecting } = useServerReachability();
  const {
    identity,
    identityLoaded,
    updateIdentity,
    createRoom,
    joinRoom,
    connectionStatus,
    waitForConnection,
  } = useGame();

  const [displayName, setDisplayName] = useState('');
  const [avatarId, setAvatarId] = useState<string>(DEFAULT_AVATAR_ID);
  const [roomCode, setRoomCode] = useState('');
  const [roomName, setRoomName] = useState(DEFAULT_ROOM_SETTINGS.roomName);
  const [visibility, setVisibility] = useState<RoomVisibility>('public');
  const [maxPlayers, setMaxPlayers] = useState<number>(DEFAULT_ROOM_SETTINGS.maxPlayers);
  const { isPremium } = usePremium();
  const [winningScore, setWinningScore] = useState<number>(DEFAULT_ROOM_SETTINGS.winningScore);
  const [modes, setModes] = useState({
    blitz: DEFAULT_ROOM_SETTINGS.blitz,
    teams: DEFAULT_ROOM_SETTINGS.teams,
    deck: DEFAULT_ROOM_SETTINGS.deck,
  });

  const [activeTab, setActiveTab] = useState<'create' | 'join'>('create');
  const [submitting, setSubmitting] = useState(false);
  const [waitingForServer, setWaitingForServer] = useState<'create' | 'join' | 'watch' | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [howToOpen, setHowToOpen] = useState(false);
  const wakeAbortRef = useRef<AbortController | null>(null);

  // Fire an early /health ping on mount so a sleeping Render server starts waking immediately.
  useEffect(() => {
    wakeServer();
    return () => {
      wakeAbortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (identityLoaded) {
      if (identity.displayName) setDisplayName(identity.displayName);
      if (identity.avatarId) setAvatarId(identity.avatarId);
    }
  }, [identityLoaded, identity.displayName, identity.avatarId]);

  const scrollToGateway = (tab: 'create' | 'join') => {
    setActiveTab(tab);
    setFormError(null);
    const el = document.getElementById('adventure-gateway');
    if (el) {
      el.scrollIntoView({ behavior: prefersReducedMotion ? 'auto' : 'smooth', block: 'start' });
    }
  };

  const ensureConnectedForAction = async (mode: 'create' | 'join' | 'watch'): Promise<boolean> => {
    if (connectionStatus === 'connected') return true;
    wakeServer(true);
    const controller = new AbortController();
    wakeAbortRef.current?.abort();
    wakeAbortRef.current = controller;
    setWaitingForServer(mode);
    const connected = await waitForConnection(controller.signal);
    if (wakeAbortRef.current === controller) {
      wakeAbortRef.current = null;
    }
    setWaitingForServer(null);
    return connected;
  };

  const handleCancelWakeWait = () => {
    wakeAbortRef.current?.abort();
    wakeAbortRef.current = null;
    setWaitingForServer(null);
    setSubmitting(false);
  };

  const handleCreateRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const trimmedName = displayName.trim();
    if (!trimmedName) {
      setFormError('Inscribe a traveler name so companions recognize you at the table.');
      return;
    }

    setSubmitting(true);
    const connected = await ensureConnectedForAction('create');
    if (!connected) {
      setSubmitting(false);
      return;
    }
    await updateIdentity({ displayName: trimmedName, avatarId });
    const res = await createRoom(
      {
        roomName: roomName.trim() || DEFAULT_ROOM_SETTINGS.roomName,
        visibility,
        maxPlayers,
        winningScore,
        ...modes,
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

  const submitJoinRoom = async (asSpectator: boolean) => {
    setFormError(null);
    const trimmedName = displayName.trim();
    const code = roomCode.trim().toUpperCase();
    if (!trimmedName) {
      setFormError('Inscribe your nickname before stepping into a table.');
      return;
    }
    if (code.length < 4) {
      setFormError('Enter a valid 6-character invitation code.');
      return;
    }

    setSubmitting(true);
    const connected = await ensureConnectedForAction(asSpectator ? 'watch' : 'join');
    if (!connected) {
      setSubmitting(false);
      return;
    }
    await updateIdentity({ displayName: trimmedName, avatarId });
    const res = await joinRoom(code, {
      playerName: trimmedName,
      avatar: avatarId,
      asSpectator,
    });
    setSubmitting(false);

    if (!res.ok) {
      setFormError(res.error);
      return;
    }
    router.push(`/room/${res.data.roomCode}`);
  };

  const handleJoinRoom = (e: React.FormEvent) => {
    e.preventDefault();
    void submitJoinRoom(false);
  };

  const activePreset = getAvatarPreset(avatarId);
  const isSubmitDisabled = submitting;
  const submitButtonClass = isSubmitDisabled
    ? `w-full inline-flex min-h-[50px] items-center justify-center gap-2 rounded-full border border-gold/45 bg-aged-paper/70 px-6 py-3.5 font-fantasy text-base font-bold tracking-[0.08em] text-ink-muted/70 shadow-none cursor-not-allowed ${FOCUS_RING}`
    : `royal-play-btn w-full inline-flex min-h-[50px] items-center justify-center gap-2 rounded-full px-6 py-3.5 font-fantasy text-base font-bold tracking-[0.08em] cursor-pointer ${FOCUS_RING}`;

  return (
    <>
      {waitingForServer !== null && isSlowConnecting && (
        <div className="fixed inset-0 z-50 flex flex-col bg-forest-deep">
          <WakingRealmNotice
            variant="fullscreen"
            actionLabel={
              waitingForServer === 'create'
                ? 'Opening your table as soon as the server wakes'
                : waitingForServer === 'watch'
                  ? 'Joining as a watcher as soon as the server wakes'
                  : 'Entering the table as soon as the server wakes'
            }
            onCancel={handleCancelWakeWait}
          />
        </div>
      )}

      <div className="overflow-x-hidden">
        <section className="relative min-h-viewport-main flex flex-col justify-between overflow-hidden border-b border-gold-light/40">
          <RealmBackdrop environment="kingdom" priority />
          <AmbientFireflies count={8} leaves />

          <div className="relative z-10 mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8 pt-8 sm:pt-12 lg:pt-14 pb-4">
            <div className="flex flex-wrap items-center justify-center lg:justify-start gap-3 mb-6 lg:mb-8">
              <div className="inline-flex items-center gap-2 rounded-full border border-gold-light/45 bg-midnight-deep/75 backdrop-blur-md px-3.5 py-1.5 text-xs font-medium text-parchment-light shadow-md">
                <Sparkles className="h-3.5 w-3.5 text-gold-bright" />
                <span className="font-fantasy tracking-[0.14em] uppercase text-[11px] text-gold-bright">
                  {CARD_COUNT} Hand-Painted Tales
                </span>
                <span className="text-gold/70">·</span>
                <span className="text-moonlight">
                  {MIN_PLAYERS}–{MAX_PLAYERS} players
                </span>
              </div>
            </div>

            <div className="grid items-center gap-8 lg:grid-cols-12">
              <div className="relative isolate lg:col-span-7 text-center lg:text-left">
                {/* Soft dark atmospheric scrim for WCAG AA text legibility over painted lanterns & foliage */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute -inset-x-5 -inset-y-6 sm:-inset-x-10 sm:-inset-y-8 -z-10 rounded-[36px]"
                  style={{
                    background:
                      'radial-gradient(ellipse 84% 80% at 48% 46%, rgba(8, 14, 22, 0.76) 0%, rgba(8, 14, 22, 0.62) 54%, rgba(8, 14, 22, 0.24) 80%, transparent 100%)',
                    // The radial alone still ends hard at the box edges; feather all four sides.
                    maskImage: SCRIM_FEATHER,
                    WebkitMaskImage: SCRIM_FEATHER,
                    maskComposite: 'intersect',
                    WebkitMaskComposite: 'source-in',
                  }}
                />

                <p className="font-fantasy text-xs sm:text-sm font-semibold uppercase tracking-[0.26em] text-gold-bright text-shadow-realm">
                  Enter the Realm of Whispered Tales
                </p>

                <h1 className="mt-3 font-display text-4xl sm:text-5xl lg:text-[62px] font-semibold tracking-tight text-cream leading-[1.06] text-shadow-realm">
                  Every card hides <span className="text-gold-pale">a dream</span>, every whisper
                  begins an adventure
                </h1>

                <p className="mt-4 max-w-2xl mx-auto lg:mx-0 font-display text-lg sm:text-[19px] leading-relaxed text-parchment-light [text-shadow:0_2px_12px_rgba(4,10,16,0.95),0_1px_3px_rgba(4,10,16,0.95)]">
                  Gather companions around the lantern-lit table. Offer one cryptic clue for an
                  illustrated card, slip your decoys into the shadows, and discover who truly sees
                  inside your imagination.
                </p>

                <div className="mt-7 flex flex-wrap items-center justify-center lg:justify-start gap-3.5">
                  <Button
                    variant="royal"
                    onClick={() => scrollToGateway('create')}
                    className={`min-h-[54px] gap-2.5 px-8 sm:px-10 py-3.5 text-base sm:text-lg tracking-[0.12em] uppercase ${FOCUS_RING}`}
                  >
                    <Play className="h-5 w-5 fill-gold-pale text-gold-pale" />
                    Play Now
                  </Button>

                  <Button
                    variant="pill"
                    onClick={() => scrollToGateway('join')}
                    className={`min-h-[50px] px-6 py-3 text-sm sm:text-base ${FOCUS_RING}`}
                  >
                    <DoorOpen className="h-4 w-4 text-gold-bright" />
                    Join with Code
                  </Button>

                  <Link
                    href="/rooms"
                    className={buttonClasses({
                      variant: 'pill',
                      className: `min-h-[50px] px-5 py-3 text-sm sm:text-base ${FOCUS_RING}`,
                    })}
                  >
                    <Compass className="h-4 w-4 text-gold-bright" />
                    Public Rooms
                  </Link>

                  <button
                    type="button"
                    onClick={() => setHowToOpen(true)}
                    className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-full px-3.5 py-2 text-sm font-medium text-gold-bright hover:text-cream underline decoration-gold-light/55 underline-offset-4 transition-colors cursor-pointer ${FOCUS_RING}`}
                  >
                    <BookOpen className="h-4 w-4" />
                    How to Play
                  </button>
                </div>

                {isSlowConnecting && waitingForServer === null && (
                  <WakingRealmNotice
                    variant="panel"
                    compact
                    className="mt-5 max-w-xl mx-auto lg:mx-0"
                  />
                )}
              </div>

              <div className="lg:col-span-5 flex justify-center lg:justify-end">
                <VesperGuide pose="hero" interactiveWhispers size="lg" />
              </div>
            </div>
          </div>

          <div className="relative z-10 mx-auto w-full max-w-5xl px-4 pt-4 sm:pt-6 pb-8 sm:pb-10">
            <div className="relative mx-auto flex flex-col items-center">
              <div className="relative z-20 flex h-48 sm:h-60 md:h-68 w-full max-w-3xl items-end justify-center">
                <div className="relative flex items-end justify-center">
                  {SHOWCASE_CARDS.map((card, idx) => {
                    const offsetIndex = idx - 2;
                    const thumbSrc = getCardThumbnailUrl(card.id);
                    const localFallbackSrc = getLocalCardFallbackUrl(card.id, 'thumbnail');
                    return (
                      <m.div
                        key={card.id}
                        initial={false}
                        animate={
                          prefersReducedMotion
                            ? { y: card.y, rotate: card.rotate }
                            : {
                                y: [card.y, card.y - 6, card.y],
                                rotate: card.rotate,
                              }
                        }
                        whileHover={
                          prefersReducedMotion
                            ? undefined
                            : { y: card.y - 24, scale: 1.09, zIndex: 30 }
                        }
                        transition={
                          prefersReducedMotion
                            ? { duration: 0.01 }
                            : {
                                y: {
                                  duration: 5.2,
                                  delay: card.floatDelay,
                                  repeat: Infinity,
                                  ease: 'easeInOut',
                                },
                              }
                        }
                        style={{
                          zIndex: card.z,
                          marginLeft: idx === 0 ? 0 : undefined,
                          transform: `translateY(${card.y}px) rotate(${card.rotate}deg)`,
                        }}
                        className={`relative -mx-5 sm:-mx-4 w-24 sm:w-36 md:w-40 aspect-[2/3] shrink-0 rounded-[15px] sm:rounded-[18px] overflow-hidden border-2 border-gold-bright/85 bg-midnight-deep shadow-[0_20px_40px_-8px_rgba(4,10,16,0.92),0_0_22px_rgba(235,209,145,0.22)] cursor-pointer transition-shadow hover:border-cream ${
                          Math.abs(offsetIndex) === 2 ? 'opacity-92 sm:opacity-100' : ''
                        }`}
                      >
                        <img
                          src={thumbSrc}
                          alt={`Trick It illustrated card ${card.id}`}
                          width={CARD_THUMBNAIL_WIDTH}
                          height={CARD_THUMBNAIL_HEIGHT}
                          decoding="async"
                          onError={(e) => {
                            const img = e.currentTarget;
                            if (img.dataset.fallbackApplied === '1') return;
                            if (thumbSrc !== localFallbackSrc) {
                              img.dataset.fallbackApplied = '1';
                              img.src = localFallbackSrc;
                            }
                          }}
                          className="h-full w-full object-cover"
                          draggable={false}
                        />
                        {idx === 2 && (
                          <img
                            src="/assets/card-frames/ornate-frame-gold.svg"
                            alt=""
                            aria-hidden="true"
                            width={CARD_THUMBNAIL_WIDTH}
                            height={CARD_THUMBNAIL_HEIGHT}
                            decoding="async"
                            className="pointer-events-none absolute inset-0 h-full w-full object-fill opacity-85"
                            draggable={false}
                          />
                        )}
                      </m.div>
                    );
                  })}
                </div>
              </div>

              <div className="relative z-10 -mt-12 sm:-mt-16 w-[min(92vw,540px)] pointer-events-none select-none">
                <div
                  aria-hidden="true"
                  className="animate-lantern-glow absolute left-1/2 top-4 h-24 w-3/4 -translate-x-1/2 rounded-full bg-firefly/25 blur-2xl"
                />
                <img
                  src="/assets/decorations/storybook-open-tome.webp"
                  alt=""
                  aria-hidden="true"
                  width={1100}
                  height={578}
                  decoding="async"
                  className="relative z-10 w-full h-auto drop-shadow-[0_24px_34px_rgba(4,10,14,0.88)]"
                  draggable={false}
                />
              </div>
            </div>
          </div>
        </section>

        <section
          id="adventure-gateway"
          className="below-fold-section relative overflow-hidden border-b border-gold-light/35 px-4 sm:px-6 lg:px-8 py-14 sm:py-20"
        >
          <RealmBackdrop environment="library" />

          <div className="relative z-10 mx-auto max-w-5xl">
            <div className="mb-8 text-center">
              <ChapterDivider label="Chapter I · The Grand Archive" tone="dark" />
              <h2 className="mt-3 font-fantasy text-3xl sm:text-4xl font-bold text-cream text-shadow-realm">
                Begin Your Next Tale
              </h2>
              <p className="mx-auto mt-2 max-w-xl font-display text-base sm:text-lg text-cream-muted text-shadow-realm">
                Choose your storybook crest, open a lantern-lit table for friends, or enter an
                invitation seal.
              </p>
            </div>

            <ParchmentSheet ornate className="p-5 sm:p-8 lg:p-10">
              <div className="grid gap-8 lg:grid-cols-12 lg:gap-10">
                <div className="lg:col-span-6 flex flex-col justify-between space-y-6 lg:pr-6 lg:border-r lg:border-gold/45">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-fantasy text-xs font-bold uppercase tracking-[0.18em] text-burgundy">
                        I. Your Traveler&apos;s Crest
                      </span>
                      <WaxSealBadge tone="midnight" className="!py-0.5 !px-2.5 !text-[11px]">
                        Guest or Chronicler
                      </WaxSealBadge>
                    </div>

                    <div className="mt-4 flex items-center gap-4 rounded-2xl border border-gold-border/70 bg-parchment-light/92 p-3.5 shadow-xs">
                      <AvatarBadge
                        avatarId={avatarId}
                        name={displayName || 'Unnamed traveler'}
                        size="lg"
                        isStoryteller
                      />
                      <div className="min-w-0 flex-1">
                        <p className="font-fantasy text-[11px] uppercase tracking-[0.16em] text-ink-muted">
                          Seated as
                        </p>
                        <p className="truncate font-display text-xl font-semibold text-forest">
                          {displayName.trim() || 'Unnamed traveler'}
                        </p>
                        <p className="font-display text-sm text-burgundy">{activePreset.name}</p>
                      </div>
                    </div>

                    <Field id="home-nickname" label="Nickname" labelVariant="sans" className="mt-5">
                      <Input
                        id="home-nickname"
                        type="text"
                        maxLength={DISPLAY_NAME_MAX_LENGTH}
                        value={displayName}
                        onChange={(e) => setDisplayName(e.target.value)}
                        placeholder={`Inscribe your name (up to ${DISPLAY_NAME_MAX_LENGTH} characters)`}
                        className={`mt-2 font-sans placeholder:font-normal ${FOCUS_RING}`}
                      />
                    </Field>

                    <div className="mt-5">
                      <div className="flex items-center justify-between">
                        <span className="font-sans text-[13px] font-semibold text-ink-muted">
                          Portrait Medallion
                        </span>
                        <span className="font-display text-xs text-burgundy">
                          {activePreset.name}
                        </span>
                      </div>
                      <AvatarPicker
                        value={avatarId}
                        onChange={setAvatarId}
                        size="md"
                        className="mt-3 gap-2.5 sm:gap-3"
                      />
                    </div>
                  </div>

                  <p className="font-display text-sm text-ink-muted border-t border-gold-border/50 pt-4 leading-relaxed">
                    Plays with 3 players (2-decoy mode) or 4–12 companions on classic storybook
                    rules. Share one invite link and start immediately.
                  </p>
                </div>

                <div className="lg:col-span-6 flex flex-col justify-between">
                  <div>
                    <span className="font-fantasy text-xs font-bold uppercase tracking-[0.18em] text-burgundy">
                      II. Open or Enter a Table
                    </span>

                    <div className="mt-3 grid grid-cols-2 gap-1.5 rounded-xl border border-gold-border/70 bg-aged-paper/50 p-1">
                      <button
                        type="button"
                        onClick={() => {
                          setActiveTab('create');
                          setFormError(null);
                        }}
                        className={`flex min-h-[44px] items-center justify-center gap-2 rounded-lg py-2 text-xs sm:text-sm font-semibold transition-all cursor-pointer ${FOCUS_RING} ${
                          activeTab === 'create'
                            ? 'bg-gradient-to-b from-midnight-blue to-forest text-parchment-light border border-gold-light/60 shadow-sm'
                            : 'text-ink-muted hover:text-forest'
                        }`}
                      >
                        <Plus className="h-4 w-4 text-gold-bright" strokeWidth={1.7} />
                        New table
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setActiveTab('join');
                          setFormError(null);
                        }}
                        className={`flex min-h-[44px] items-center justify-center gap-2 rounded-lg py-2 text-xs sm:text-sm font-semibold transition-all cursor-pointer ${FOCUS_RING} ${
                          activeTab === 'join'
                            ? 'bg-gradient-to-b from-midnight-blue to-forest text-parchment-light border border-gold-light/60 shadow-sm'
                            : 'text-ink-muted hover:text-forest'
                        }`}
                      >
                        <DoorOpen className="h-4 w-4 text-gold-bright" strokeWidth={1.7} />
                        Join by code
                      </button>
                    </div>

                    {isSlowConnecting && waitingForServer === null && (
                      <WakingRealmNotice
                        variant="panel"
                        compact
                        actionLabel="You can still click below — we'll enter as soon as it wakes."
                        className="mt-4"
                      />
                    )}

                    {formError && (
                      <div
                        role="alert"
                        className="mt-4 rounded-xl border border-burgundy/50 bg-burgundy/12 px-4 py-2.5 text-sm font-medium text-burgundy-deep"
                      >
                        {formError}
                      </div>
                    )}

                    {activeTab === 'create' ? (
                      <form onSubmit={handleCreateRoom} className="mt-5 space-y-4">
                        <Field id="create-room-name" label="Table name" labelVariant="sans">
                          <Input
                            id="create-room-name"
                            type="text"
                            maxLength={ROOM_NAME_MAX_LENGTH}
                            value={roomName}
                            onChange={(e) => setRoomName(e.target.value)}
                            className={`mt-1.5 py-2.5 font-sans text-sm ${FOCUS_RING}`}
                          />
                        </Field>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                          <div>
                            <span className="block font-sans text-[13px] font-semibold text-ink-muted">
                              Visibility
                            </span>
                            <div className="mt-1.5 grid grid-cols-2 gap-1.5">
                              <button
                                type="button"
                                onClick={() => setVisibility('public')}
                                className={`flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border py-2 text-xs font-semibold transition-all cursor-pointer ${FOCUS_RING} ${
                                  visibility === 'public'
                                    ? 'border-midnight-blue bg-midnight-blue text-parchment-light shadow-xs'
                                    : 'border-gold-border/60 bg-paper text-ink-muted hover:border-gold'
                                }`}
                              >
                                <Globe className="h-3.5 w-3.5 text-gold-bright" strokeWidth={1.6} />
                                Public
                              </button>
                              <button
                                type="button"
                                onClick={() => setVisibility('private')}
                                className={`flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border py-2 text-xs font-semibold transition-all cursor-pointer ${FOCUS_RING} ${
                                  visibility === 'private'
                                    ? 'border-burgundy bg-burgundy text-parchment-light shadow-xs'
                                    : 'border-gold-border/60 bg-paper text-ink-muted hover:border-gold'
                                }`}
                              >
                                <Lock className="h-3.5 w-3.5 text-gold-bright" strokeWidth={1.6} />
                                Private
                              </button>
                            </div>
                          </div>

                          <div>
                            <label
                              htmlFor="create-max-players"
                              className="flex items-center justify-between font-sans text-[13px] font-semibold text-ink-muted"
                            >
                              <span>Seats</span>
                              <span className="font-sans text-[13px] font-bold tabular-nums text-forest">
                                {maxPlayers} players
                              </span>
                            </label>
                            <input
                              id="create-max-players"
                              type="range"
                              min={MIN_PLAYERS}
                              max={getMaxPlayersCap(isPremium)}
                              value={maxPlayers}
                              onChange={(e) => setMaxPlayers(Number(e.target.value))}
                              className={`mt-3.5 w-full accent-burgundy cursor-pointer ${FOCUS_RING}`}
                            />
                          </div>
                        </div>

                        <div>
                          <span className="block font-sans text-[13px] font-semibold text-ink-muted">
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
                                  className={`min-h-[42px] rounded-xl border text-xs sm:text-sm font-semibold tabular-nums transition-all cursor-pointer ${FOCUS_RING} ${
                                    active
                                      ? 'border-gold-light bg-forest text-gold-bright shadow-xs'
                                      : 'border-gold-border/60 bg-paper text-ink-muted hover:border-gold'
                                  }`}
                                >
                                  {score} pts
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        <div>
                          <span className="block font-sans text-[13px] font-semibold text-ink-muted">
                            Deck
                          </span>
                          <div className="mt-1.5">
                            <DeckPicker
                              value={modes.deck}
                              onChange={(deck) => setModes({ ...modes, deck })}
                            />
                          </div>
                        </div>

                        <div>
                          <span className="block font-sans text-[13px] font-semibold text-ink-muted">
                            Modes
                          </span>
                          <div className="mt-1.5">
                            <GameModeToggles value={modes} onChange={setModes} />
                          </div>
                        </div>

                        <button
                          type="submit"
                          disabled={isSubmitDisabled}
                          className={`mt-2 ${submitButtonClass}`}
                        >
                          {waitingForServer === 'create'
                            ? 'Waking up the realm...'
                            : submitting
                              ? 'Lighting the lanterns...'
                              : 'Create table'}
                          <ArrowRight
                            className={`h-4 w-4 ${isSubmitDisabled ? 'text-ink-muted/60' : 'text-gold-pale'}`}
                            strokeWidth={1.8}
                          />
                        </button>
                      </form>
                    ) : (
                      <form onSubmit={handleJoinRoom} className="mt-5 space-y-4">
                        <Field id="join-room-code" label="Invitation code" labelVariant="sans">
                          <Input
                            id="join-room-code"
                            type="text"
                            maxLength={ROOM_CODE_MAX_LENGTH}
                            value={roomCode}
                            onChange={(e) =>
                              setRoomCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))
                            }
                            placeholder="e.g. LICK42"
                            className={`mt-1.5 border-gold/80 py-3.5 text-center font-code text-2xl font-bold tracking-widest text-forest placeholder:font-sans placeholder:text-base placeholder:tracking-normal placeholder:font-normal ${FOCUS_RING}`}
                          />
                          <p className="mt-2 font-sans text-sm text-ink-muted">
                            Ask your host for the 6-character code or open their invite link.
                          </p>
                        </Field>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <button
                            type="submit"
                            disabled={isSubmitDisabled}
                            className={submitButtonClass}
                          >
                            {waitingForServer === 'join'
                              ? 'Waking up the realm...'
                              : submitting
                                ? 'Entering clearing...'
                                : 'Join table'}
                            <ArrowRight
                              className={`h-4 w-4 ${isSubmitDisabled ? 'text-ink-muted/60' : 'text-gold-pale'}`}
                              strokeWidth={1.8}
                            />
                          </button>
                          <Button
                            type="button"
                            variant="parchment"
                            disabled={isSubmitDisabled}
                            onClick={() => void submitJoinRoom(true)}
                            className={`w-full min-h-[50px] py-3.5 text-base ${FOCUS_RING}`}
                          >
                            <Eye className="h-4 w-4" strokeWidth={1.8} />
                            {waitingForServer === 'watch' ? 'Waking up...' : 'Watch'}
                          </Button>
                        </div>
                      </form>
                    )}
                  </div>

                  <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-gold-border/50 pt-4 text-xs text-ink-muted">
                    <span className="inline-flex items-center gap-1.5 font-semibold">
                      <Users className="h-3.5 w-3.5 text-burgundy" strokeWidth={1.7} />
                      {MIN_PLAYERS}–{MAX_PLAYERS} players per table
                    </span>
                    <Link
                      href="/rooms"
                      className={`inline-flex items-center gap-1 rounded font-semibold text-forest hover:text-burgundy transition-colors ${FOCUS_RING}`}
                    >
                      Browse public tables
                      <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.7} />
                    </Link>
                  </div>
                </div>
              </div>
            </ParchmentSheet>
          </div>
        </section>

        <section className="below-fold-section surface-forest relative overflow-hidden px-4 sm:px-6 lg:px-8 py-16 sm:py-22">
          <div className="relative z-10 mx-auto max-w-6xl">
            <div className="text-center">
              <ChapterDivider label="Chapter II · How the Magic Unfolds" tone="dark" />
              <h2 className="mt-3 font-fantasy text-3xl sm:text-4xl font-bold text-cream text-shadow-realm">
                Three Acts of Every Round
              </h2>
              <p className="mx-auto mt-2.5 max-w-xl font-display text-base sm:text-lg text-moonlight">
                Every turn is a miniature fairytale woven from intuition, bluff, and painted wonder
              </p>
            </div>

            <div className="mt-10 grid gap-6 md:grid-cols-3">
              {REALM_CHAPTERS.map((step) => (
                <MidnightPanel
                  key={step.numeral}
                  className="group overflow-hidden flex flex-col transition-transform duration-300 hover:-translate-y-1"
                >
                  <div className="relative h-44 overflow-hidden border-b border-gold-light/35">
                    <img
                      src={step.image}
                      alt={step.realmTag}
                      width={1600}
                      height={900}
                      loading="lazy"
                      decoding="async"
                      className="h-full w-full object-cover transition-transform duration-700 group-hover:scale-105"
                      draggable={false}
                    />
                    <div
                      aria-hidden="true"
                      className="absolute inset-0 bg-gradient-to-t from-midnight-deep via-midnight-deep/25 to-transparent"
                    />
                    <span className="absolute top-3 left-3 rounded-full border border-gold-bright/55 bg-midnight-deep/82 backdrop-blur-xs px-3 py-0.5 font-fantasy text-[11px] font-semibold tracking-[0.14em] text-gold-bright">
                      {step.numeral} {step.chapter}
                    </span>
                    <span className="absolute bottom-2.5 right-3 font-display text-xs text-parchment-light/85 text-shadow-realm">
                      {step.realmTag}
                    </span>
                  </div>

                  <div className="p-5 sm:p-6 flex-1 flex flex-col">
                    <h3 className="font-display text-xl font-semibold text-cream">{step.title}</h3>
                    <p className="mt-2.5 font-sans text-sm sm:text-[15px] leading-relaxed text-moonlight/92">
                      {step.body}
                    </p>
                  </div>
                </MidnightPanel>
              ))}
            </div>

            <div className="my-14">
              <ChapterDivider tone="dark" />
            </div>

            <div>
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-6">
                <div>
                  <p className="font-fantasy text-xs font-semibold uppercase tracking-[0.2em] text-gold-bright">
                    From the {CARD_COUNT}-Card Illuminated Deck
                  </p>
                  <h3 className="mt-1.5 font-display text-2xl sm:text-3xl font-semibold text-cream">
                    Artefacts Waiting Inside the Deck
                  </h3>
                </div>
                <div className="flex items-center gap-3">
                  <span className="font-display text-sm text-moonlight">
                    Every match deals a brand-new fable
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
                {GALLERY_PLATES.map((plate) => {
                  const thumbSrc = getCardThumbnailUrl(plate.id);
                  const localFallbackSrc = getLocalCardFallbackUrl(plate.id, 'thumbnail');
                  return (
                    <figure key={plate.id} className="group flex flex-col items-center">
                      <div className="relative w-full aspect-[2/3] overflow-hidden rounded-[16px] border border-gold-light/55 bg-midnight-deep shadow-card transition-all duration-300 group-hover:-translate-y-1.5 group-hover:border-gold-pale group-hover:shadow-card-hover">
                        <img
                          src={thumbSrc}
                          alt={`Storybook gallery ${plate.caption}`}
                          width={CARD_THUMBNAIL_WIDTH}
                          height={CARD_THUMBNAIL_HEIGHT}
                          loading="lazy"
                          decoding="async"
                          onError={(e) => {
                            const img = e.currentTarget;
                            if (img.dataset.fallbackApplied === '1') return;
                            if (thumbSrc !== localFallbackSrc) {
                              img.dataset.fallbackApplied = '1';
                              img.src = localFallbackSrc;
                            }
                          }}
                          className="h-full w-full object-cover"
                          draggable={false}
                        />
                        <img
                          src="/assets/card-frames/ornate-frame-gold.svg"
                          alt=""
                          aria-hidden="true"
                          width={CARD_THUMBNAIL_WIDTH}
                          height={CARD_THUMBNAIL_HEIGHT}
                          loading="lazy"
                          decoding="async"
                          className="pointer-events-none absolute inset-0 h-full w-full object-fill opacity-0 group-hover:opacity-85 transition-opacity duration-300"
                          draggable={false}
                        />
                      </div>
                      <figcaption className="mt-2 font-fantasy text-xs tracking-[0.12em] text-gold-bright/90">
                        {plate.caption}
                      </figcaption>
                    </figure>
                  );
                })}
              </div>

              <MidnightPanel
                ornate
                className="mt-12 p-6 sm:p-8 flex flex-col md:flex-row items-center justify-between gap-6"
              >
                <div className="flex items-center gap-5">
                  <img
                    src="/assets/card-backs/card-back-painted.webp"
                    alt="Trick It painted celestial card back"
                    width={800}
                    height={1200}
                    loading="lazy"
                    decoding="async"
                    className="h-28 sm:h-32 w-auto rounded-xl border border-gold-bright/60 shadow-card shrink-0 -rotate-3"
                    draggable={false}
                  />
                  <div>
                    <span className="font-fantasy text-[11px] uppercase tracking-[0.2em] text-gold-bright">
                      Ready to Enter the Clearing?
                    </span>
                    <h3 className="mt-1 font-display text-2xl sm:text-3xl font-semibold text-cream">
                      Deal the first hand tonight
                    </h3>
                    <p className="mt-1.5 max-w-lg font-sans text-sm text-moonlight leading-relaxed">
                      Zero downloads, instant invite links, and {CARD_COUNT} original fairytale
                      cards synced in real time across desktop and mobile.
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-3 shrink-0">
                  <Button
                    variant="wax"
                    size="lg"
                    onClick={() => scrollToGateway('create')}
                    className={FOCUS_RING}
                  >
                    Open a Table
                    <ArrowRight className="h-4 w-4 text-gold-bright" />
                  </Button>
                  <Link
                    href="/rooms"
                    className={buttonClasses({
                      variant: 'pill',
                      size: 'lg',
                      className: `px-5 ${FOCUS_RING}`,
                    })}
                  >
                    <Compass className="h-4 w-4 text-gold-bright" />
                    Public Rooms
                  </Link>
                </div>
              </MidnightPanel>
            </div>
          </div>
        </section>
        <AdSlot className="relative z-10 mx-auto max-w-5xl px-4 pb-10" />
      </div>

      <HowToPlayModal open={howToOpen} onClose={() => setHowToOpen(false)} />
    </>
  );
}
