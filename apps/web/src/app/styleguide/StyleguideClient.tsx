'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Contrast, Loader2, Sparkles, X } from 'lucide-react';
import {
  AVATAR_PRESETS,
  DEFAULT_AVATAR_ID,
  type PlayerPublicState,
} from '@trickit/shared';
import { usePreferences } from '@/lib/app-providers';
import { SwitchToggle } from '@/components/AudioControls';
import { CardTile } from '@/components/CardTile';
import { RealmBackdrop } from '@/components/FantasyAtmosphere';
import {
  ChapterDivider,
  MidnightPanel,
  ParchmentSheet,
} from '@/components/StorybookOrnaments';
import {
  AvatarPicker,
  BotPill,
  Button,
  Field,
  Input,
  Modal,
  PlayerChip,
  RoomCodeBadge,
  Select,
  type ButtonSize,
  type ButtonVariant,
} from '@/components/ui';

interface TokenGroup {
  title: string;
  tokens: readonly string[];
}

const COLOR_TOKEN_GROUPS: readonly TokenGroup[] = [
  {
    title: 'Forest & Woodland',
    tokens: ['--forest', '--woodland', '--forest-deep', '--forest-light'],
  },
  {
    title: 'Midnight & Night',
    tokens: ['--midnight-blue', '--midnight-deep', '--night', '--night-scrim'],
  },
  {
    title: 'Parchment & Cream',
    tokens: [
      '--parchment',
      '--parchment-light',
      '--paper',
      '--cream',
      '--ivory',
      '--aged-paper',
      '--moonlight',
      '--cream-muted',
    ],
  },
  {
    title: 'Gilded Gold',
    tokens: [
      '--gold',
      '--gold-border',
      '--gold-light',
      '--gold-bright',
      '--gold-pale',
      '--gold-glow',
      '--gold-ink',
    ],
  },
  {
    title: 'Wax & Accents',
    tokens: [
      '--burgundy',
      '--burgundy-deep',
      '--ink',
      '--ink-muted',
      '--firefly',
      '--enchanted-teal',
    ],
  },
];

const ALL_COLOR_TOKENS = COLOR_TOKEN_GROUPS.flatMap((group) => group.tokens);

const DARK_SURFACE_BUTTONS: readonly ButtonVariant[] = ['wax', 'royal', 'pill', 'midnight'];
const LIGHT_SURFACE_BUTTONS: readonly ButtonVariant[] = ['parchment', 'midnight', 'wax', 'ghost'];
const BUTTON_SIZES: readonly ButtonSize[] = ['sm', 'md', 'lg'];

function avatarAt(index: number): string {
  return AVATAR_PRESETS[index % AVATAR_PRESETS.length]?.id ?? DEFAULT_AVATAR_ID;
}

const DEMO_PLAYERS: Record<
  'storyteller' | 'ready' | 'waiting' | 'botThinking' | 'disconnected',
  PlayerPublicState
> = {
  storyteller: {
    id: 'sg-storyteller',
    name: 'Aurelia',
    avatar: avatarAt(0),
    isHost: true,
    isReady: true,
    isConnected: true,
    isPremium: true,
    score: 18,
    handCount: 6,
    hasSubmitted: true,
    hasVoted: false,
    seatIndex: 0,
  },
  ready: {
    id: 'sg-ready',
    name: 'Bramwell',
    avatar: avatarAt(1),
    isHost: false,
    isReady: true,
    isConnected: true,
    score: 14,
    handCount: 5,
    hasSubmitted: true,
    hasVoted: true,
    seatIndex: 1,
  },
  waiting: {
    id: 'sg-waiting',
    name: 'Celandine',
    avatar: avatarAt(2),
    isHost: false,
    isReady: true,
    isConnected: true,
    score: 11,
    handCount: 6,
    hasSubmitted: false,
    hasVoted: false,
    seatIndex: 2,
  },
  botThinking: {
    id: 'sg-bot',
    name: 'Vesper',
    avatar: avatarAt(3),
    isHost: false,
    isReady: true,
    isConnected: true,
    isBot: true,
    score: 9,
    handCount: 6,
    hasSubmitted: false,
    hasVoted: false,
    seatIndex: 3,
  },
  disconnected: {
    id: 'sg-offline',
    name: 'Thistle',
    avatar: avatarAt(4),
    isHost: false,
    isReady: false,
    isConnected: false,
    score: 6,
    handCount: 6,
    hasSubmitted: false,
    hasVoted: false,
    seatIndex: 4,
  },
};

function readTokenValues(): Record<string, string> {
  if (typeof document === 'undefined') return {};
  const style = getComputedStyle(document.documentElement);
  const resolved: Record<string, string> = {};
  for (const token of ALL_COLOR_TOKENS) {
    resolved[token] = style.getPropertyValue(token).trim();
  }
  return resolved;
}

export function StyleguideClient() {
  const { preferences } = usePreferences();
  const [highContrastOverride, setHighContrastOverride] = useState<boolean | null>(null);
  const [tokenValues, setTokenValues] = useState<Record<string, string>>({});
  const [modalPlacement, setModalPlacement] = useState<'center' | 'bottom' | null>(null);
  const [circleAvatar, setCircleAvatar] = useState(avatarAt(0));
  const [cardAvatar, setCardAvatar] = useState(avatarAt(2));
  const [interactiveSelected, setInteractiveSelected] = useState(false);
  const [faceDownDemo, setFaceDownDemo] = useState(true);
  const modalCloseRef = useRef<HTMLButtonElement | null>(null);

  const effectiveHighContrast = highContrastOverride ?? preferences.highContrast;

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.highContrast = String(effectiveHighContrast);
    setTokenValues(readTokenValues());

    return () => {
      root.dataset.highContrast = String(preferences.highContrast);
    };
  }, [effectiveHighContrast, preferences.highContrast]);

  return (
    <div className="relative min-h-viewport-main overflow-x-hidden">
      <RealmBackdrop environment="sanctuary" fixed />

      <div className="relative z-10 mx-auto max-w-6xl px-4 sm:px-6 lg:px-8 py-8 sm:py-12 space-y-8">
        <MidnightPanel ornate className="p-6 sm:p-8">
          <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <ChapterDivider
                label="Internal Reference · Noindex"
                tone="dark"
                className="max-w-sm mx-auto sm:mx-0"
              />
              <h1 className="mt-4 font-fantasy text-3xl sm:text-4xl lg:text-5xl font-bold text-cream text-shadow-realm">
                Trick It Style Guide
              </h1>
              <p className="mt-2 max-w-2xl font-display text-lg text-cream-muted">
                Living catalogue of colour tokens, typography, UI primitives, and card tile states
                rendered directly from the production components.
              </p>
            </div>

            <div className="flex items-center justify-between sm:justify-end gap-3 rounded-2xl border border-gold-light/35 bg-midnight-deep/80 px-4 py-3">
              <div className="flex items-center gap-2.5">
                <Contrast className="h-4 w-4 text-gold-bright shrink-0" aria-hidden="true" />
                <div>
                  <p className="font-sans text-xs font-semibold text-parchment-light">
                    High-Contrast Preview
                  </p>
                  <p className="font-sans text-[11px] text-moonlight">
                    {effectiveHighContrast ? 'Active on page' : 'Default realm palette'}
                  </p>
                </div>
              </div>
              <SwitchToggle
                checked={effectiveHighContrast}
                onChange={() => setHighContrastOverride(!effectiveHighContrast)}
                ariaLabel="Toggle high-contrast preview"
                tone="dark"
                size="sm"
              />
            </div>
          </div>
        </MidnightPanel>

        <section aria-labelledby="sg-tokens">
          <ParchmentSheet ornate className="p-6 sm:p-8 space-y-6">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <h2 id="sg-tokens" className="font-fantasy text-2xl font-bold text-forest">
                  Colour Tokens
                </h2>
                <p className="font-display text-sm text-ink-muted">
                  Live CSS custom properties from <code className="font-code text-xs">globals.css</code>
                  {effectiveHighContrast ? ' (high-contrast overrides active).' : '.'}
                </p>
              </div>
              <span className="font-code text-xs font-semibold text-gold-ink">
                {ALL_COLOR_TOKENS.length} tokens
              </span>
            </div>

            <div className="space-y-6">
              {COLOR_TOKEN_GROUPS.map((group) => (
                <div key={group.title} className="space-y-2.5">
                  <h3 className="font-fantasy text-xs font-bold uppercase tracking-[0.16em] text-gold-ink">
                    {group.title}
                  </h3>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    {group.tokens.map((token) => (
                      <div
                        key={token}
                        className="overflow-hidden rounded-xl border border-gold-border/70 bg-paper shadow-xs"
                      >
                        <div
                          className="h-14 w-full border-b border-gold-border/50"
                          style={{ backgroundColor: `var(${token})` }}
                        />
                        <div className="px-3 py-2">
                          <p className="font-code text-xs font-bold text-ink truncate">{token}</p>
                          <p className="font-code text-[11px] uppercase text-ink-muted">
                            {tokenValues[token] || `var(${token})`}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </ParchmentSheet>
        </section>

        <section aria-labelledby="sg-type">
          <MidnightPanel ornate className="p-6 sm:p-8 space-y-6">
            <div>
              <h2 id="sg-type" className="font-fantasy text-2xl font-bold text-cream">
                Type Scale
              </h2>
              <p className="font-display text-sm text-moonlight">
                Self-hosted Cinzel (<code className="font-code text-xs">font-fantasy</code>),
                Fraunces (<code className="font-code text-xs">font-display</code>), Manrope (
                <code className="font-code text-xs">font-sans</code>), and monospace codes (
                <code className="font-code text-xs">font-code</code>).
              </p>
            </div>

            <div className="divide-y divide-gold-light/20">
              <div className="py-4 first:pt-0 space-y-1">
                <p className="font-code text-[11px] text-gold-bright">
                  font-fantasy · text-4xl sm:text-5xl · font-bold
                </p>
                <p className="font-fantasy text-4xl sm:text-5xl font-bold text-cream text-shadow-realm">
                  Realm of Whispered Tales
                </p>
              </div>
              <div className="py-4 space-y-1">
                <p className="font-code text-[11px] text-gold-bright">
                  font-fantasy · text-2xl · font-bold
                </p>
                <p className="font-fantasy text-2xl font-bold text-cream">
                  Chapter Heading &amp; Panel Titles
                </p>
              </div>
              <div className="py-4 space-y-1">
                <p className="font-code text-[11px] text-gold-bright">
                  font-fantasy · text-xs · uppercase · tracking-[0.2em]
                </p>
                <p className="font-fantasy text-xs font-semibold uppercase tracking-[0.2em] text-gold-bright">
                  Starlit Observatory · Eyebrow &amp; Divider Label
                </p>
              </div>
              <div className="py-4 space-y-1">
                <p className="font-code text-[11px] text-gold-bright">
                  font-display · text-xl · normal &amp; italic
                </p>
                <p className="font-display text-xl text-cream">
                  “Where lanterns drift above a sleeping sea,{' '}
                  <em className="italic text-gold-pale">only one story rings true.</em>”
                </p>
              </div>
              <div className="py-4 space-y-1">
                <p className="font-code text-[11px] text-gold-bright">
                  font-sans · text-base / text-sm · font-medium
                </p>
                <p className="font-sans text-base text-parchment-light">
                  UI copy, controls, and tabular scores use Manrope for crisp legibility at small
                  sizes across desktop and mobile viewports.
                </p>
              </div>
              <div className="py-4 last:pb-0 space-y-1">
                <p className="font-code text-[11px] text-gold-bright">
                  font-code · text-sm · tracking-[0.2em] · tabular-nums
                </p>
                <p className="font-code text-sm font-bold tracking-[0.2em] tabular-nums text-gold-bright">
                  MOON · 01:45 · +3 PTS
                </p>
              </div>
            </div>
          </MidnightPanel>
        </section>

        <section aria-labelledby="sg-buttons" className="space-y-4">
          <MidnightPanel ornate className="p-6 sm:p-8 space-y-6">
            <div>
              <h2 id="sg-buttons" className="font-fantasy text-2xl font-bold text-cream">
                Buttons
              </h2>
              <p className="font-display text-sm text-moonlight">
                Every <code className="font-code text-xs">Button</code> variant, size, disabled, and
                loading state on dark and parchment surfaces.
              </p>
            </div>

            <div className="space-y-3">
              <h3 className="font-fantasy text-xs font-bold uppercase tracking-[0.16em] text-gold-bright">
                Dark Surface Variants
              </h3>
              <div className="flex flex-wrap items-center gap-3">
                {DARK_SURFACE_BUTTONS.map((variant) => (
                  <Button key={variant} variant={variant}>
                    <Sparkles className="h-4 w-4 text-gold-bright" aria-hidden="true" />
                    {variant}
                  </Button>
                ))}
              </div>
            </div>

            <div className="space-y-3">
              <h3 className="font-fantasy text-xs font-bold uppercase tracking-[0.16em] text-gold-bright">
                Sizes (wax)
              </h3>
              <div className="flex flex-wrap items-center gap-3">
                {BUTTON_SIZES.map((size) => (
                  <Button key={size} variant="wax" size={size}>
                    Size {size}
                  </Button>
                ))}
              </div>
            </div>

            <div className="space-y-3">
              <h3 className="font-fantasy text-xs font-bold uppercase tracking-[0.16em] text-gold-bright">
                Disabled &amp; Loading
              </h3>
              <div className="flex flex-wrap items-center gap-3">
                <Button variant="wax" disabled>
                  Disabled wax
                </Button>
                <Button variant="royal" disabled>
                  Disabled royal
                </Button>
                <Button variant="pill" disabled>
                  Disabled pill
                </Button>
                <Button variant="wax" disabled aria-busy="true">
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  Weaving clue…
                </Button>
                <Button variant="pill" disabled aria-busy="true">
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  Joining…
                </Button>
              </div>
            </div>
          </MidnightPanel>

          <ParchmentSheet className="p-6 sm:p-8 space-y-3">
            <h3 className="font-fantasy text-xs font-bold uppercase tracking-[0.16em] text-gold-ink">
              Parchment Surface Variants &amp; Disabled States
            </h3>
            <div className="flex flex-wrap items-center gap-3">
              {LIGHT_SURFACE_BUTTONS.map((variant) => (
                <Button key={variant} variant={variant}>
                  {variant}
                </Button>
              ))}
              <Button variant="parchment" disabled>
                Disabled parchment
              </Button>
              <Button variant="ghost" disabled>
                Disabled ghost
              </Button>
              <Button variant="midnight" disabled aria-busy="true">
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                Saving…
              </Button>
            </div>
          </ParchmentSheet>
        </section>

        <section aria-labelledby="sg-fields">
          <ParchmentSheet ornate className="p-6 sm:p-8 space-y-6">
            <div>
              <h2 id="sg-fields" className="font-fantasy text-2xl font-bold text-forest">
                Fields, Inputs &amp; Selects
              </h2>
              <p className="font-display text-sm text-ink-muted">
                Default, compact, error, and disabled states for{' '}
                <code className="font-code text-xs">Field</code>,{' '}
                <code className="font-code text-xs">Input</code>, and{' '}
                <code className="font-code text-xs">Select</code>.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <Field id="sg-input-default" label="Whispered Clue (default)" labelVariant="fantasy">
                <Input
                  id="sg-input-default"
                  className="mt-1.5"
                  defaultValue="Lanterns on a quiet river"
                  placeholder="Enter a cryptic clue…"
                />
              </Field>

              <Field id="sg-input-compact" label="Table Name (compact)" labelVariant="compact">
                <Input
                  id="sg-input-compact"
                  density="compact"
                  className="mt-1.5"
                  defaultValue="Midnight Lanterns"
                />
              </Field>

              <Field id="sg-input-error" label="Chronicler Name (error)" labelVariant="sans">
                <Input
                  id="sg-input-error"
                  aria-invalid="true"
                  aria-describedby="sg-input-error-msg"
                  className="mt-1.5 border-burgundy ring-2 ring-burgundy/25"
                  defaultValue=""
                  placeholder="Required before seating"
                />
                <p
                  id="sg-input-error-msg"
                  role="alert"
                  className="mt-1.5 text-xs font-semibold text-burgundy-deep"
                >
                  Choose a display name of at least 2 characters.
                </p>
              </Field>

              <Field id="sg-input-disabled" label="Locked Room Code (disabled)" labelVariant="sans">
                <Input
                  id="sg-input-disabled"
                  disabled
                  className="mt-1.5 opacity-60 cursor-not-allowed"
                  defaultValue="TALE"
                />
              </Field>

              <Field id="sg-select-default" label="Target Score" labelVariant="fantasy">
                <Select id="sg-select-default" className="mt-1.5" defaultValue="30">
                  <option value="20">20 points · Swift tale</option>
                  <option value="30">30 points · Classic chronicle</option>
                  <option value="40">40 points · Grand saga</option>
                </Select>
              </Field>

              <Field id="sg-select-error" label="Turn Timer (error)" labelVariant="compact">
                <Select
                  id="sg-select-error"
                  aria-invalid="true"
                  aria-describedby="sg-select-error-msg"
                  className="mt-1.5 border-burgundy ring-2 ring-burgundy/25"
                  defaultValue=""
                >
                  <option value="" disabled>
                    Select a pace…
                  </option>
                  <option value="60">60 seconds</option>
                  <option value="90">90 seconds</option>
                </Select>
                <p
                  id="sg-select-error-msg"
                  role="alert"
                  className="mt-1.5 text-xs font-semibold text-burgundy-deep"
                >
                  Select a round timer to continue.
                </p>
              </Field>

              <Field
                id="sg-select-disabled"
                label="Hand Size (disabled)"
                labelVariant="sans"
                className="md:col-span-2"
              >
                <Select
                  id="sg-select-disabled"
                  disabled
                  className="mt-1.5 opacity-60 cursor-not-allowed"
                  defaultValue="6"
                >
                  <option value="6">6 cards (locked during active game)</option>
                </Select>
              </Field>
            </div>
          </ParchmentSheet>
        </section>

        <section aria-labelledby="sg-modal-badges" className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <ParchmentSheet ornate className="p-6 sm:p-8 space-y-5">
            <div>
              <h2 id="sg-modal-badges" className="font-fantasy text-2xl font-bold text-forest">
                Modal
              </h2>
              <p className="font-display text-sm text-ink-muted">
                Portal dialog with backdrop dismiss, Escape key handling, and focus restoration.
              </p>
            </div>
            <div className="flex flex-wrap gap-3">
              <Button variant="wax" onClick={() => setModalPlacement('center')}>
                Open Center Modal
              </Button>
              <Button variant="midnight" onClick={() => setModalPlacement('bottom')}>
                Open Bottom Sheet
              </Button>
            </div>
          </ParchmentSheet>

          <MidnightPanel ornate className="p-6 sm:p-8 space-y-5">
            <div>
              <h2 className="font-fantasy text-2xl font-bold text-cream">
                BotPill &amp; RoomCodeBadge
              </h2>
              <p className="font-display text-sm text-moonlight">
                Compact status badges across light, forest, and midnight surfaces.
              </p>
            </div>

            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-3">
                <span className="font-code text-xs text-moonlight">BotPill dark:</span>
                <BotPill tone="dark" size="sm" />
                <BotPill tone="dark" size="xs" />
                <span className="inline-flex items-center gap-2 rounded-full bg-parchment px-3 py-1">
                  <span className="font-code text-xs text-ink-muted">light:</span>
                  <BotPill tone="light" size="sm" />
                  <BotPill tone="light" size="xs" />
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <span className="font-code text-xs text-moonlight">RoomCodeBadge:</span>
                <RoomCodeBadge code="MOON" tone="midnight" />
                <RoomCodeBadge code="LEAF" tone="forest" />
                <RoomCodeBadge code="TALE" tone="parchment" />
              </div>
            </div>
          </MidnightPanel>
        </section>

        <section aria-labelledby="sg-chips">
          <MidnightPanel ornate className="p-6 sm:p-8 space-y-6">
            <div>
              <h2 id="sg-chips" className="font-fantasy text-2xl font-bold text-cream">
                PlayerChip Variants
              </h2>
              <p className="font-display text-sm text-moonlight">
                All three <code className="font-code text-xs">PlayerChip</code> variants across
                storyteller, ready, waiting, bot-thinking, and offline states.
              </p>
            </div>

            <div className="space-y-3">
              <h3 className="font-fantasy text-xs font-bold uppercase tracking-[0.16em] text-gold-bright">
                strip
              </h3>
              <div className="flex flex-wrap items-center gap-2.5">
                <PlayerChip player={DEMO_PLAYERS.storyteller} variant="strip" isStoryteller />
                <PlayerChip
                  player={DEMO_PLAYERS.ready}
                  variant="strip"
                  done
                  doneTitle="Card submitted"
                />
                <PlayerChip player={DEMO_PLAYERS.waiting} variant="strip" />
                <PlayerChip player={DEMO_PLAYERS.botThinking} variant="strip" thinking />
                <PlayerChip player={DEMO_PLAYERS.disconnected} variant="strip" />
              </div>
            </div>

            <div className="space-y-3">
              <h3 className="font-fantasy text-xs font-bold uppercase tracking-[0.16em] text-gold-bright">
                submission
              </h3>
              <div className="flex flex-wrap items-center gap-2.5">
                <PlayerChip player={DEMO_PLAYERS.ready} variant="submission" done />
                <PlayerChip player={DEMO_PLAYERS.waiting} variant="submission" />
                <PlayerChip player={DEMO_PLAYERS.botThinking} variant="submission" thinking />
              </div>
            </div>

            <div className="rounded-2xl border border-gold-border/70 bg-parchment p-4 space-y-3">
              <h3 className="font-fantasy text-xs font-bold uppercase tracking-[0.16em] text-gold-ink">
                vote (parchment surface)
              </h3>
              <div className="flex flex-wrap items-center gap-2.5">
                <PlayerChip player={DEMO_PLAYERS.ready} variant="vote" done />
                <PlayerChip player={DEMO_PLAYERS.waiting} variant="vote" />
                <PlayerChip player={DEMO_PLAYERS.botThinking} variant="vote" thinking />
              </div>
            </div>
          </MidnightPanel>
        </section>

        <section aria-labelledby="sg-avatars">
          <ParchmentSheet ornate className="p-6 sm:p-8 space-y-6">
            <div>
              <h2 id="sg-avatars" className="font-fantasy text-2xl font-bold text-forest">
                AvatarPicker
              </h2>
              <p className="font-display text-sm text-ink-muted">
                Interactive <code className="font-code text-xs">circle</code> and{' '}
                <code className="font-code text-xs">card</code> portrait selectors.
              </p>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="space-y-3">
                <p className="font-fantasy text-xs font-bold uppercase tracking-[0.16em] text-gold-ink">
                  variant=&quot;circle&quot; · selected: {circleAvatar}
                </p>
                <div className="rounded-2xl border border-gold-border/60 bg-paper/90 p-4">
                  <AvatarPicker
                    value={circleAvatar}
                    onChange={setCircleAvatar}
                    variant="circle"
                    ariaLabel="Circle avatar picker demo"
                  />
                </div>
              </div>

              <div className="space-y-3">
                <p className="font-fantasy text-xs font-bold uppercase tracking-[0.16em] text-gold-ink">
                  variant=&quot;card&quot; · selected: {cardAvatar}
                </p>
                <AvatarPicker
                  value={cardAvatar}
                  onChange={setCardAvatar}
                  variant="card"
                  ariaLabel="Card avatar picker demo"
                />
              </div>
            </div>
          </ParchmentSheet>
        </section>

        <section aria-labelledby="sg-cards">
          <MidnightPanel ornate className="p-6 sm:p-8 space-y-6">
            <div>
              <h2 id="sg-cards" className="font-fantasy text-2xl font-bold text-cream">
                CardTile States
              </h2>
              <p className="font-display text-sm text-moonlight">
                Real deck artwork rendered through <code className="font-code text-xs">CardTile</code>
                , including selection rings, storyteller reveal, card back flip, and missing-image
                fallback.
              </p>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-5 sm:gap-6 pt-3">
              <div className="space-y-2">
                <CardTile
                  cardId="card_001"
                  cardLabel="Normal Card"
                  selected={interactiveSelected}
                  onSelect={() => setInteractiveSelected((prev) => !prev)}
                />
                <p className="font-code text-xs text-moonlight text-center">
                  normal (click to toggle)
                </p>
              </div>

              <div className="space-y-2">
                <CardTile
                  cardId="card_002"
                  cardLabel="Selected Gold Card"
                  selected
                  selectionColor="gold"
                  interactive={false}
                />
                <p className="font-code text-xs text-moonlight text-center">selected · gold</p>
              </div>

              <div className="space-y-2">
                <CardTile
                  cardId="card_003"
                  cardLabel="Selected Teal Card"
                  selected
                  selectionColor="teal"
                  interactive={false}
                />
                <p className="font-code text-xs text-moonlight text-center">selected · teal</p>
              </div>

              <div className="space-y-2">
                <CardTile
                  cardId="card_004"
                  cardLabel="Storyteller Card"
                  isStorytellerCard
                  interactive={false}
                  ownerPlayer={DEMO_PLAYERS.storyteller}
                  voters={[DEMO_PLAYERS.ready, DEMO_PLAYERS.botThinking]}
                />
                <p className="font-code text-xs text-moonlight text-center">
                  storyteller + owner + votes
                </p>
              </div>

              <div className="space-y-2">
                <CardTile
                  cardId="card_005"
                  cardLabel="Your Own Card"
                  isOwnCard
                  disabled
                  interactive={false}
                />
                <p className="font-code text-xs text-moonlight text-center">own card (disabled)</p>
              </div>

              <div className="space-y-2">
                <CardTile
                  cardId="card_006"
                  cardLabel="Face-Down Card"
                  faceDown={faceDownDemo}
                  onSelect={() => setFaceDownDemo((prev) => !prev)}
                />
                <div className="flex items-center justify-center gap-2">
                  <p className="font-code text-xs text-moonlight">
                    {faceDownDemo ? 'face-down' : 'flipped'}
                  </p>
                  <button
                    type="button"
                    onClick={() => setFaceDownDemo((prev) => !prev)}
                    className="font-sans text-[11px] font-semibold text-gold-bright underline underline-offset-2 cursor-pointer"
                  >
                    Flip
                  </button>
                </div>
              </div>

              <div className="space-y-2">
                <CardTile
                  cardId="card_missing_demo"
                  cardLabel="Missing Illustration"
                  interactive={false}
                />
                <p className="font-code text-xs text-moonlight text-center">failed image</p>
              </div>
            </div>
          </MidnightPanel>
        </section>
      </div>

      <Modal
        open={modalPlacement !== null}
        onClose={() => setModalPlacement(null)}
        placement={modalPlacement ?? 'center'}
        ariaLabelledBy="sg-modal-title"
        initialFocusRef={modalCloseRef}
        panelClassName={modalPlacement === 'bottom' ? 'w-full max-w-xl mx-auto' : 'w-full max-w-md'}
      >
        <ParchmentSheet ornate className="p-6 sm:p-7 space-y-4">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="font-fantasy text-[11px] font-bold uppercase tracking-[0.18em] text-gold-ink">
                Modal · {modalPlacement ?? 'center'}
              </p>
              <h2 id="sg-modal-title" className="mt-1 font-fantasy text-xl font-bold text-forest">
                Chapter Confirmation
              </h2>
            </div>
            <button
              ref={modalCloseRef}
              type="button"
              onClick={() => setModalPlacement(null)}
              aria-label="Close modal example"
              className="flex h-9 w-9 items-center justify-center rounded-full border border-gold-border/70 bg-paper text-ink hover:border-burgundy hover:text-burgundy transition cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <p className="font-display text-sm text-ink-muted">
            Rendered through the real <code className="font-code text-xs">Modal</code> portal with
            Escape-to-close, backdrop dismiss, and keyboard focus trapping.
          </p>

          <div className="flex justify-end gap-2.5 pt-1">
            <Button variant="ghost" size="sm" onClick={() => setModalPlacement(null)}>
              Cancel
            </Button>
            <Button variant="wax" size="sm" onClick={() => setModalPlacement(null)}>
              Seal &amp; Close
            </Button>
          </div>
        </ParchmentSheet>
      </Modal>
    </div>
  );
}
