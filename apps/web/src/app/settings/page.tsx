'use client';

import React from 'react';
import Link from 'next/link';
import {
  Contrast,
  Eye,
  Settings as SettingsIcon,
  Sparkles,
  User,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useGame } from '@/lib/game-store';
import { playSound, type SoundEffect } from '@/lib/sound';

const PREVIEW_SOUNDS: { effect: SoundEffect; label: string }[] = [
  { effect: 'cardSelect', label: 'Card Tap' },
  { effect: 'cardReveal', label: 'Card Reveal' },
  { effect: 'vote', label: 'Vote Token' },
  { effect: 'correctGuess', label: 'Correct Guess' },
  { effect: 'gameVictory', label: 'Victory Fanfare' },
];

export default function SettingsPage() {
  const { preferences, updatePreferences, identity } = useGame();

  return (
    <div className="mx-auto w-full max-w-3xl px-4 sm:px-6 lg:px-8 py-8 sm:py-12 space-y-8">
      <div>
        <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-[0.14em] text-coral">
          <SettingsIcon className="h-3.5 w-3.5" />
          Preferences
        </span>
        <h1 className="mt-1 font-display text-3xl sm:text-4xl font-extrabold text-ink">
          Tabletop Settings
        </h1>
        <p className="mt-1.5 text-sm text-plum/80">
          Tailor sound effects, motion, and contrast for your ideal game night.
        </p>
      </div>

      {/* Sound Controls */}
      <section className="rounded-3xl border border-sand bg-surface/80 p-6 shadow-panel space-y-5">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-coral/15 text-coral">
              {preferences.muted ? <VolumeX className="h-5 w-5" /> : <Volume2 className="h-5 w-5" />}
            </div>
            <div>
              <h2 className="font-display text-lg font-bold text-ink">Sound Effects</h2>
              <p className="text-xs text-plum/75">
                Synthesized Web Audio chimes for card flips, votes, and victories.
              </p>
            </div>
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={!preferences.muted}
            onClick={() => updatePreferences({ muted: !preferences.muted })}
            className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
              !preferences.muted ? 'bg-teal' : 'bg-sand'
            }`}
          >
            <span
              className={`inline-block h-5 w-5 transform rounded-full bg-canvas shadow-sm transition-transform ${
                !preferences.muted ? 'translate-x-6' : 'translate-x-1'
              }`}
            />
          </button>
        </div>

        <div>
          <div className="flex items-center justify-between text-xs font-bold uppercase tracking-wider text-plum/80">
            <label htmlFor="settings-volume">Master Volume</label>
            <span className="font-code text-ink">{Math.round(preferences.volume * 100)}%</span>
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
            className="mt-2 w-full accent-coral disabled:opacity-40 cursor-pointer"
          />
        </div>

        <div>
          <span className="block text-xs font-bold uppercase tracking-wider text-plum/75 mb-2">
            Preview Sounds
          </span>
          <div className="flex flex-wrap gap-2">
            {PREVIEW_SOUNDS.map(({ effect, label }) => (
              <button
                key={effect}
                type="button"
                onClick={() => playSound(effect, true)}
                className="rounded-full border border-sand bg-canvas px-3.5 py-1.5 text-xs font-bold text-ink hover:border-coral hover:text-coral transition cursor-pointer"
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* Accessibility & Motion */}
      <section className="rounded-3xl border border-sand bg-surface/80 p-6 shadow-panel space-y-5">
        <div className="flex items-center gap-2">
          <Eye className="h-4 w-4 text-teal" />
          <h2 className="font-display text-lg font-bold text-ink">Motion &amp; Accessibility</h2>
        </div>

        <div className="flex items-center justify-between gap-4 rounded-2xl border border-sand bg-canvas p-4">
          <div className="flex items-start gap-3">
            <Sparkles className="h-5 w-5 text-gold mt-0.5 shrink-0" />
            <div>
              <h3 className="text-sm font-bold text-ink">Reduced Motion</h3>
              <p className="text-xs text-plum/75">
                Minimizes card flip animations and floating transitions across the table.
              </p>
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={preferences.reducedMotion}
            onClick={() => updatePreferences({ reducedMotion: !preferences.reducedMotion })}
            className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
              preferences.reducedMotion ? 'bg-teal' : 'bg-sand'
            }`}
          >
            <span
              className={`inline-block h-5 w-5 transform rounded-full bg-canvas shadow-sm transition-transform ${
                preferences.reducedMotion ? 'translate-x-6' : 'translate-x-1'
              }`}
            />
          </button>
        </div>

        <div className="flex items-center justify-between gap-4 rounded-2xl border border-sand bg-canvas p-4">
          <div className="flex items-start gap-3">
            <Contrast className="h-5 w-5 text-lavender mt-0.5 shrink-0" />
            <div>
              <h3 className="text-sm font-bold text-ink">High Contrast Mode</h3>
              <p className="text-xs text-plum/75">
                Deepens ink tones, borders, and button accents for extra visual clarity.
              </p>
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={preferences.highContrast}
            onClick={() => updatePreferences({ highContrast: !preferences.highContrast })}
            className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
              preferences.highContrast ? 'bg-teal' : 'bg-sand'
            }`}
          >
            <span
              className={`inline-block h-5 w-5 transform rounded-full bg-canvas shadow-sm transition-transform ${
                preferences.highContrast ? 'translate-x-6' : 'translate-x-1'
              }`}
            />
          </button>
        </div>
      </section>

      {/* Identity Shortcut */}
      <section className="rounded-3xl border border-sand bg-surface/80 p-6 shadow-panel flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-lavender/15 text-lavender">
            <User className="h-5 w-5" />
          </div>
          <div>
            <h2 className="font-display text-lg font-bold text-ink">Identity &amp; Account</h2>
            <p className="text-xs text-plum/75">
              Currently playing as <strong className="text-ink">{identity.displayName || 'Guest'}</strong>
              {identity.email ? ` (${identity.email})` : ' (Guest mode)'}.
            </p>
          </div>
        </div>
        <Link
          href="/account"
          className="inline-flex items-center justify-center rounded-full border border-sand bg-canvas px-4 py-2 text-xs font-bold text-ink hover:border-coral transition"
        >
          Manage Profile
        </Link>
      </section>
    </div>
  );
}
