'use client';

import React from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  Contrast,
  Eye,
  Music,
  Sparkles,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { DEFAULT_AVATAR_ID } from '@trickit/shared';
import { usePreferences } from '@/lib/app-providers';
import { useGame } from '@/lib/game-store';
import { SOUNDTRACK_TITLE } from '@/lib/music';
import { playSound, type SoundEffect } from '@/lib/sound';
import { AvatarBadge } from '@/components/AvatarBadge';
import {
  ChapterDivider,
  MidnightPanel,
  PageTurnShell,
  ParchmentSheet,
} from '@/components/StorybookOrnaments';
import { AmbientFireflies, RealmBackdrop } from '@/components/FantasyAtmosphere';

const PREVIEW_SOUNDS: { effect: SoundEffect; label: string }[] = [
  { effect: 'cardSelect', label: 'Card Tap' },
  { effect: 'cardReveal', label: 'Card Reveal' },
  { effect: 'vote', label: 'Vote Token' },
  { effect: 'correctGuess', label: 'Correct Guess' },
  { effect: 'gameVictory', label: 'Victory Fanfare' },
];

export default function SettingsPage() {
  const { preferences, updatePreferences } = usePreferences();
  const { identity } = useGame();

  return (
    <PageTurnShell
      chapterKey="settings"
      className="relative min-h-viewport-main overflow-x-hidden"
    >
      <RealmBackdrop environment="sanctuary" fixed priority />
      <AmbientFireflies count={6} className="fixed" />

      <div className="relative z-10 mx-auto max-w-3xl px-4 sm:px-6 lg:px-8 py-8 sm:py-12 space-y-6">
        <MidnightPanel ornate className="p-6 sm:p-8">
          <ChapterDivider
            label="Starlit Observatory · Preferences"
            tone="dark"
            className="max-w-md mx-auto sm:mx-0"
          />
          <h1 className="mt-4 font-fantasy text-3xl sm:text-4xl lg:text-5xl font-bold text-[#FFF8E8] text-shadow-realm">
            Tabletop Settings
          </h1>
          <p className="mt-2 max-w-xl font-display text-lg text-[#E6D6BC]">
            Tune soundtrack melodies, chimes, ambient motion, and reading contrast across the realm.
          </p>
        </MidnightPanel>

        <ParchmentSheet ornate className="p-6 sm:p-8 space-y-5">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-[#B69A62]/65 bg-[#202A46] text-[#EBD191]">
                <Music
                  className={`h-5 w-5 ${preferences.musicEnabled ? '' : 'opacity-50'}`}
                  strokeWidth={1.6}
                />
              </div>
              <div>
                <h2 className="font-fantasy text-xl font-bold text-[#172B27]">Background Music</h2>
                <p className="font-display text-sm text-[#5F4D3E]">
                  Looping ambient soundtrack — {SOUNDTRACK_TITLE}.
                </p>
              </div>
            </div>

            <button
              type="button"
              role="switch"
              aria-label="Toggle background music"
              aria-checked={preferences.musicEnabled}
              onClick={() => updatePreferences({ musicEnabled: !preferences.musicEnabled })}
              className={`relative inline-flex h-8 w-14 shrink-0 items-center rounded-full border transition-colors cursor-pointer ${
                preferences.musicEnabled
                  ? 'border-[#B69A62] bg-[#202A46]'
                  : 'border-[#B69A62]/50 bg-[#D8C5A5]'
              }`}
            >
              <span
                className={`inline-block h-6 w-6 transform rounded-full shadow-sm transition-transform ${
                  preferences.musicEnabled
                    ? 'translate-x-7 bg-[#EBD191]'
                    : 'translate-x-1 bg-[#FFFBF2]'
                }`}
              />
            </button>
          </div>

          <div className="rounded-2xl border border-[#C6A76C]/60 bg-[#FFFBF2]/90 p-4">
            <div className="flex items-center justify-between">
              <label
                htmlFor="settings-music-volume"
                className="font-sans text-[13px] font-semibold text-[#5F4D3E]"
              >
                Music volume
              </label>
              <span className="font-code text-[13px] font-bold tabular-nums text-[#172B27]">
                {Math.round(preferences.musicVolume * 100)}%
              </span>
            </div>
            <input
              id="settings-music-volume"
              type="range"
              min={0}
              max={1}
              step={0.02}
              disabled={!preferences.musicEnabled}
              value={preferences.musicVolume}
              onChange={(e) => updatePreferences({ musicVolume: Number(e.target.value) })}
              className="mt-2.5 w-full accent-[#713D46] disabled:opacity-40 cursor-pointer"
            />
          </div>
        </ParchmentSheet>

        <ParchmentSheet ornate className="p-6 sm:p-8 space-y-6">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-[#B69A62]/65 bg-[#172B27] text-[#EBD191]">
                {preferences.muted ? (
                  <VolumeX className="h-5 w-5 text-[#D8C5A5]/65" />
                ) : (
                  <Volume2 className="h-5 w-5" />
                )}
              </div>
              <div>
                <h2 className="font-fantasy text-xl font-bold text-[#172B27]">Sound Effects</h2>
                <p className="font-display text-sm text-[#5F4D3E]">
                  Synthesized tabletop chimes for card flips, votes, and chapter victories.
                </p>
              </div>
            </div>

            <button
              type="button"
              role="switch"
              aria-label="Toggle sound effects"
              aria-checked={!preferences.muted}
              onClick={() => updatePreferences({ muted: !preferences.muted })}
              className={`relative inline-flex h-8 w-14 shrink-0 items-center rounded-full border transition-colors cursor-pointer ${
                !preferences.muted
                  ? 'border-[#B69A62] bg-[#172B27]'
                  : 'border-[#B69A62]/50 bg-[#D8C5A5]'
              }`}
            >
              <span
                className={`inline-block h-6 w-6 transform rounded-full shadow-sm transition-transform ${
                  !preferences.muted
                    ? 'translate-x-7 bg-[#EBD191]'
                    : 'translate-x-1 bg-[#FFFBF2]'
                }`}
              />
            </button>
          </div>

          <div className="rounded-2xl border border-[#C6A76C]/60 bg-[#FFFBF2]/90 p-4">
            <div className="flex items-center justify-between">
              <label
                htmlFor="settings-volume"
                className="font-fantasy text-xs font-bold uppercase tracking-[0.18em] text-[#5F4D3E]"
              >
                Master Volume
              </label>
              <span className="font-code text-xs font-bold text-[#172B27]">
                {Math.round(preferences.volume * 100)}%
              </span>
            </div>
            <input
              id="settings-volume"
              type="range"
              min={0}
              max={1}
              step={0.05}
              disabled={preferences.muted}
              value={preferences.volume}
              onChange={(e) => updatePreferences({ volume: Number(e.target.value) })}
              className="mt-2.5 w-full accent-[#713D46] disabled:opacity-40 cursor-pointer"
            />
          </div>

          <div>
            <span className="block font-fantasy text-xs font-bold uppercase tracking-[0.18em] text-[#5F4D3E] mb-2.5">
              Preview Chimes
            </span>
            <div className="flex flex-wrap gap-2">
              {PREVIEW_SOUNDS.map(({ effect, label }) => (
                <button
                  key={effect}
                  type="button"
                  onClick={() => playSound(effect, true)}
                  className="min-h-[40px] rounded-full border border-[#B69A62]/70 bg-[#FFFBF2] px-4 py-1.5 text-xs font-bold text-[#172B27] hover:border-[#713D46] hover:bg-[#713D46] hover:text-[#F8F0DF] transition cursor-pointer"
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between gap-4 rounded-2xl border border-[#C6A76C]/60 bg-[#FFFBF2]/90 p-4">
            <div>
              <p className="font-sans text-[13px] font-semibold text-[#172B27]">Vesper&apos;s voice</p>
              <p className="font-display text-sm text-[#5F4D3E]">Hear Vesper speak his lines during games.</p>
            </div>
            <button
              type="button"
              role="switch"
              aria-label="Toggle Vesper's voice"
              aria-checked={preferences.vesperVoice}
              onClick={() => {
                const vesperVoice = !preferences.vesperVoice;
                updatePreferences({ vesperVoice });
                if (vesperVoice) new Audio('/audio/vesper/player-joined-2.mp3').play().catch(() => {});
              }}
              className={`relative inline-flex h-8 w-14 shrink-0 items-center rounded-full border transition-colors cursor-pointer ${
                preferences.vesperVoice ? 'border-[#B69A62] bg-[#202A46]' : 'border-[#B69A62]/50 bg-[#D8C5A5]'
              }`}
            >
              <span
                className={`inline-block h-6 w-6 transform rounded-full shadow-sm transition-transform ${
                  preferences.vesperVoice ? 'translate-x-7 bg-[#EBD191]' : 'translate-x-1 bg-[#FFFBF2]'
                }`}
              />
            </button>
          </div>
        </ParchmentSheet>

        <ParchmentSheet ornate className="p-6 sm:p-8 space-y-5">
          <div className="flex items-center gap-2.5">
            <Eye className="h-5 w-5 text-[#713D46]" />
            <h2 className="font-fantasy text-xl font-bold text-[#172B27]">
              Motion &amp; Reading Comfort
            </h2>
          </div>

          <div className="flex items-center justify-between gap-4 rounded-2xl border border-[#C6A76C]/60 bg-[#FFFBF2]/90 p-4">
            <div className="flex items-start gap-3">
              <Sparkles className="h-5 w-5 text-[#B69A62] mt-0.5 shrink-0" />
              <div>
                <h3 className="font-display text-base font-bold text-[#172B27]">Reduced Motion</h3>
                <p className="font-display text-sm text-[#5F4D3E]">
                  Quiets fireflies, card flip animations, and floating motions across the realm.
                </p>
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-label="Toggle reduced motion"
              aria-checked={preferences.reducedMotion}
              onClick={() => updatePreferences({ reducedMotion: !preferences.reducedMotion })}
              className={`relative inline-flex h-8 w-14 shrink-0 items-center rounded-full border transition-colors cursor-pointer ${
                preferences.reducedMotion
                  ? 'border-[#B69A62] bg-[#172B27]'
                  : 'border-[#B69A62]/50 bg-[#D8C5A5]'
              }`}
            >
              <span
                className={`inline-block h-6 w-6 transform rounded-full shadow-sm transition-transform ${
                  preferences.reducedMotion
                    ? 'translate-x-7 bg-[#EBD191]'
                    : 'translate-x-1 bg-[#FFFBF2]'
                }`}
              />
            </button>
          </div>

          <div className="flex items-center justify-between gap-4 rounded-2xl border border-[#C6A76C]/60 bg-[#FFFBF2]/90 p-4">
            <div className="flex items-start gap-3">
              <Contrast className="h-5 w-5 text-[#713D46] mt-0.5 shrink-0" />
              <div>
                <h3 className="font-display text-base font-bold text-[#172B27]">
                  High Contrast Mode
                </h3>
                <p className="font-display text-sm text-[#5F4D3E]">
                  Deepens ink tones, parchment luminance, and gilded borders for crisp legibility.
                </p>
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-label="Toggle high contrast mode"
              aria-checked={preferences.highContrast}
              onClick={() => updatePreferences({ highContrast: !preferences.highContrast })}
              className={`relative inline-flex h-8 w-14 shrink-0 items-center rounded-full border transition-colors cursor-pointer ${
                preferences.highContrast
                  ? 'border-[#B69A62] bg-[#172B27]'
                  : 'border-[#B69A62]/50 bg-[#D8C5A5]'
              }`}
            >
              <span
                className={`inline-block h-6 w-6 transform rounded-full shadow-sm transition-transform ${
                  preferences.highContrast
                    ? 'translate-x-7 bg-[#EBD191]'
                    : 'translate-x-1 bg-[#FFFBF2]'
                }`}
              />
            </button>
          </div>
        </ParchmentSheet>

        <MidnightPanel className="p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <AvatarBadge
              avatarId={identity.avatarId || DEFAULT_AVATAR_ID}
              name={identity.displayName || 'Guest'}
              size="md"
            />
            <div>
              <h2 className="font-fantasy text-lg font-bold text-[#FFF8E8]">
                Chronicler&apos;s Profile
              </h2>
              <p className="font-display text-sm text-[#D8C5A5]">
                Seated as{' '}
                <strong className="text-[#EBD191]">
                  {identity.displayName || 'Guest'}
                </strong>
                {identity.email ? ` (${identity.email})` : ' (Guest mode)'}.
              </p>
            </div>
          </div>
          <Link
            href="/account"
            className="wax-seal-btn inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full px-5 py-2.5 text-sm font-bold"
          >
            Open Ledger
            <ArrowRight className="h-4 w-4 text-[#EBD191]" />
          </Link>
        </MidnightPanel>
      </div>
    </PageTurnShell>
  );
}
