'use client';

import React, { useSyncExternalStore } from 'react';
import Link from 'next/link';
import { ArrowRight, Contrast, Eye, Sparkles, Vibrate } from 'lucide-react';
import { DEFAULT_AVATAR_ID } from '@trickit/shared';
import { usePreferences, useReducedMotion } from '@/lib/app-providers';
import { useGame } from '@/lib/game-store';
import { isHapticsEnabled, isVibrationSupported, triggerHaptic } from '@/lib/haptics';
import { AudioControls, SwitchToggle } from '@/components/AudioControls';
import { AvatarBadge } from '@/components/AvatarBadge';
import {
  ChapterDivider,
  MidnightPanel,
  ParchmentSheet,
} from '@/components/StorybookOrnaments';
import { AmbientFireflies, RealmBackdrop } from '@/components/FantasyAtmosphere';
import { buttonClasses } from '@/components/ui';

const subscribeNoop = () => () => {};

export default function SettingsPage() {
  const { preferences, updatePreferences } = usePreferences();
  const reducedMotion = useReducedMotion();
  const { identity } = useGame();
  const vibrationSupported = useSyncExternalStore(
    subscribeNoop,
    isVibrationSupported,
    () => false,
  );
  const hapticsEnabled = isHapticsEnabled(preferences, reducedMotion);

  const toggleVibration = () => {
    const next = !hapticsEnabled;
    updatePreferences({ haptics: next });
    if (next) triggerHaptic('vote');
  };

  return (
    <div className="relative min-h-viewport-main overflow-x-hidden">
      <RealmBackdrop environment="sanctuary" fixed priority />
      <AmbientFireflies count={6} className="fixed" />

      <div className="relative z-10 mx-auto max-w-3xl px-4 sm:px-6 lg:px-8 py-8 sm:py-12 space-y-6">
        <MidnightPanel ornate className="p-6 sm:p-8">
          <ChapterDivider
            label="Starlit Observatory · Preferences"
            tone="dark"
            className="max-w-md mx-auto sm:mx-0"
          />
          <h1 className="mt-4 font-fantasy text-3xl sm:text-4xl lg:text-5xl font-bold text-cream text-shadow-realm">
            Tabletop Settings
          </h1>
          <p className="mt-2 max-w-xl font-display text-lg text-cream-muted">
            Tune soundtrack melodies, chimes, ambient motion, and reading contrast across the realm.
          </p>
        </MidnightPanel>

        <AudioControls variant="settings" />

        {vibrationSupported && (
          <ParchmentSheet ornate className="p-6 sm:p-8">
            <div className="flex items-center justify-between gap-4">
              <div className="flex items-center gap-3.5">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-gold/65 bg-forest text-gold-bright">
                  <Vibrate
                    className={`h-5 w-5 ${hapticsEnabled ? '' : 'opacity-50'}`}
                    strokeWidth={1.6}
                  />
                </div>
                <div>
                  <h2 className="font-fantasy text-xl font-bold text-forest">Vibration</h2>
                  <p className="font-display text-sm text-ink-muted">
                    Short tactile pulses for your turn, card plays, votes, and wins — works even when
                    sound is muted.
                  </p>
                </div>
              </div>

              <SwitchToggle
                checked={hapticsEnabled}
                onChange={toggleVibration}
                ariaLabel="Toggle vibration"
                tone="forest"
              />
            </div>
          </ParchmentSheet>
        )}

        <ParchmentSheet ornate className="p-6 sm:p-8 space-y-5">
          <div className="flex items-center gap-2.5">
            <Eye className="h-5 w-5 text-burgundy" />
            <h2 className="font-fantasy text-xl font-bold text-forest">
              Motion &amp; Reading Comfort
            </h2>
          </div>

          <div className="flex items-center justify-between gap-4 rounded-2xl border border-gold-border/60 bg-paper/90 p-4">
            <div className="flex items-start gap-3">
              <Sparkles className="h-5 w-5 text-gold mt-0.5 shrink-0" />
              <div>
                <h3 className="font-display text-base font-bold text-forest">Reduced Motion</h3>
                <p className="font-display text-sm text-ink-muted">
                  Quiets fireflies, card flip animations, and floating motions across the realm.
                </p>
              </div>
            </div>
            <SwitchToggle
              checked={preferences.reducedMotion}
              onChange={() => updatePreferences({ reducedMotion: !preferences.reducedMotion })}
              ariaLabel="Toggle reduced motion"
              tone="forest"
            />
          </div>

          <div className="flex items-center justify-between gap-4 rounded-2xl border border-gold-border/60 bg-paper/90 p-4">
            <div className="flex items-start gap-3">
              <Contrast className="h-5 w-5 text-burgundy mt-0.5 shrink-0" />
              <div>
                <h3 className="font-display text-base font-bold text-forest">
                  High Contrast Mode
                </h3>
                <p className="font-display text-sm text-ink-muted">
                  Deepens ink tones, parchment luminance, and gilded borders for crisp legibility.
                </p>
              </div>
            </div>
            <SwitchToggle
              checked={preferences.highContrast}
              onChange={() => updatePreferences({ highContrast: !preferences.highContrast })}
              ariaLabel="Toggle high contrast mode"
              tone="forest"
            />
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
              <h2 className="font-fantasy text-lg font-bold text-cream">
                Chronicler&apos;s Profile
              </h2>
              <p className="font-display text-sm text-moonlight">
                Seated as{' '}
                <strong className="text-gold-bright">{identity.displayName || 'Guest'}</strong>
                {identity.email ? ` (${identity.email})` : ' (Guest mode)'}.
              </p>
            </div>
          </div>
          <Link href="/account" className={buttonClasses({ variant: 'wax', className: 'px-5' })}>
            Open Ledger
            <ArrowRight className="h-4 w-4 text-gold-bright" />
          </Link>
        </MidnightPanel>
      </div>
    </div>
  );
}
