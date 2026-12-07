'use client';

import React from 'react';
import { Music, Volume2, VolumeX } from 'lucide-react';
import { usePreferences } from '@/lib/app-providers';
import { SOUNDTRACK_TITLE } from '@/lib/music';
import { playSound, type SoundEffect } from '@/lib/sound';
import { ParchmentSheet } from './StorybookOrnaments';

const PREVIEW_SOUNDS: { effect: SoundEffect; label: string }[] = [
  { effect: 'cardSelect', label: 'Card Tap' },
  { effect: 'cardReveal', label: 'Card Reveal' },
  { effect: 'vote', label: 'Vote Token' },
  { effect: 'correctGuess', label: 'Correct Guess' },
  { effect: 'gameVictory', label: 'Victory Fanfare' },
];

export interface SwitchToggleProps {
  checked: boolean;
  onChange: () => void;
  ariaLabel: string;
  tone?: 'dark' | 'midnight' | 'forest';
  size?: 'sm' | 'md';
}

export function SwitchToggle({
  checked,
  onChange,
  ariaLabel,
  tone = 'midnight',
  size = 'md',
}: SwitchToggleProps) {
  const isSm = size === 'sm';
  const trackOn =
    tone === 'dark'
      ? 'border-gold-bright bg-woodland'
      : tone === 'forest'
        ? 'border-gold bg-forest'
        : 'border-gold bg-midnight-blue';
  const trackOff =
    tone === 'dark' ? 'border-gold/40 bg-forest-deep' : 'border-gold/50 bg-aged-paper';

  return (
    <button
      type="button"
      role="switch"
      aria-label={ariaLabel}
      aria-checked={checked}
      onClick={onChange}
      className={`relative inline-flex shrink-0 items-center rounded-full border transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold-bright ${
        isSm ? 'h-7 w-12' : 'h-8 w-14'
      } ${checked ? trackOn : trackOff}`}
    >
      <span
        className={`inline-block transform rounded-full transition-transform ${
          isSm ? 'h-5 w-5' : 'h-6 w-6 shadow-sm'
        } ${
          checked
            ? `${isSm ? 'translate-x-6' : 'translate-x-7'} bg-gold-bright`
            : `translate-x-1 ${tone === 'dark' ? 'bg-moonlight/50' : 'bg-paper'}`
        }`}
      />
    </button>
  );
}

export interface AudioControlsProps {
  variant: 'popover' | 'settings';
}

export function AudioControls({ variant }: AudioControlsProps) {
  const { preferences, updatePreferences } = usePreferences();

  const toggleMusic = () => updatePreferences({ musicEnabled: !preferences.musicEnabled });
  const setMusicVolume = (musicVolume: number) => updatePreferences({ musicVolume });

  if (variant === 'popover') {
    return (
      <>
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="font-sans text-[13px] font-semibold text-parchment-light">
              Background music
            </p>
            <p className="truncate font-display text-xs text-moonlight/85">{SOUNDTRACK_TITLE}</p>
          </div>
          <SwitchToggle
            checked={preferences.musicEnabled}
            onChange={toggleMusic}
            ariaLabel="Toggle background music"
            tone="dark"
            size="sm"
          />
        </div>

        <div className="mt-4">
          <div className="flex items-center justify-between">
            <label
              htmlFor="navbar-music-volume"
              className="font-sans text-xs font-medium text-moonlight"
            >
              Music volume
            </label>
            <span className="font-sans text-xs font-medium tabular-nums text-parchment-light">
              {Math.round(preferences.musicVolume * 100)}%
            </span>
          </div>
          <input
            id="navbar-music-volume"
            type="range"
            min={0}
            max={1}
            step={0.02}
            disabled={!preferences.musicEnabled}
            value={preferences.musicVolume}
            onChange={(e) => setMusicVolume(Number(e.target.value))}
            className="mt-2 w-full accent-gold-bright disabled:opacity-65 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold-bright"
          />
        </div>
      </>
    );
  }

  return (
    <>
      <ParchmentSheet ornate className="p-6 sm:p-8 space-y-5">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-gold/65 bg-midnight-blue text-gold-bright">
              <Music
                className={`h-5 w-5 ${preferences.musicEnabled ? '' : 'opacity-50'}`}
                strokeWidth={1.6}
              />
            </div>
            <div>
              <h2 className="font-fantasy text-xl font-bold text-forest">Background Music</h2>
              <p className="font-display text-sm text-ink-muted">
                Looping ambient soundtrack — {SOUNDTRACK_TITLE}.
              </p>
            </div>
          </div>

          <SwitchToggle
            checked={preferences.musicEnabled}
            onChange={toggleMusic}
            ariaLabel="Toggle background music"
            tone="midnight"
          />
        </div>

        <div className="rounded-2xl border border-gold-border/60 bg-paper/90 p-4">
          <div className="flex items-center justify-between">
            <label
              htmlFor="settings-music-volume"
              className="font-sans text-[13px] font-semibold text-ink-muted"
            >
              Music volume
            </label>
            <span className="font-code text-[13px] font-bold tabular-nums text-forest">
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
            onChange={(e) => setMusicVolume(Number(e.target.value))}
            className="mt-2.5 w-full accent-burgundy disabled:opacity-40 cursor-pointer"
          />
        </div>
      </ParchmentSheet>

      <ParchmentSheet ornate className="p-6 sm:p-8 space-y-6">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-gold/65 bg-forest text-gold-bright">
              {preferences.muted ? (
                <VolumeX className="h-5 w-5 text-moonlight/65" />
              ) : (
                <Volume2 className="h-5 w-5" />
              )}
            </div>
            <div>
              <h2 className="font-fantasy text-xl font-bold text-forest">Sound Effects</h2>
              <p className="font-display text-sm text-ink-muted">
                Synthesized tabletop chimes for card flips, votes, and chapter victories.
              </p>
            </div>
          </div>

          <SwitchToggle
            checked={!preferences.muted}
            onChange={() => updatePreferences({ muted: !preferences.muted })}
            ariaLabel="Toggle sound effects"
            tone="forest"
          />
        </div>

        <div className="rounded-2xl border border-gold-border/60 bg-paper/90 p-4">
          <div className="flex items-center justify-between">
            <label
              htmlFor="settings-volume"
              className="font-fantasy text-xs font-bold uppercase tracking-[0.18em] text-ink-muted"
            >
              Master Volume
            </label>
            <span className="font-code text-xs font-bold text-forest">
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
            className="mt-2.5 w-full accent-burgundy disabled:opacity-40 cursor-pointer"
          />
        </div>

        <div>
          <span className="block font-fantasy text-xs font-bold uppercase tracking-[0.18em] text-ink-muted mb-2.5">
            Preview Chimes
          </span>
          <div className="flex flex-wrap gap-2">
            {PREVIEW_SOUNDS.map(({ effect, label }) => (
              <button
                key={effect}
                type="button"
                onClick={() => playSound(effect, true)}
                className="min-h-[40px] rounded-full border border-gold/70 bg-paper px-4 py-1.5 text-xs font-bold text-forest hover:border-burgundy hover:bg-burgundy hover:text-parchment-light transition cursor-pointer"
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-between gap-4 rounded-2xl border border-gold-border/60 bg-paper/90 p-4">
          <div>
            <p className="font-sans text-[13px] font-semibold text-forest">Vesper&apos;s voice</p>
            <p className="font-display text-sm text-ink-muted">
              Hear Vesper speak his lines during games.
            </p>
          </div>
          <SwitchToggle
            checked={preferences.vesperVoice}
            onChange={() => {
              const vesperVoice = !preferences.vesperVoice;
              updatePreferences({ vesperVoice });
              if (vesperVoice) new Audio('/audio/vesper/player-joined-2.mp3').play().catch(() => {});
            }}
            ariaLabel="Toggle Vesper's voice"
            tone="midnight"
          />
        </div>
      </ParchmentSheet>
    </>
  );
}
