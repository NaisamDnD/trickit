import { loadPreferences, type Preferences } from './preferences';
import type { SoundEffect } from './sound';

export type HapticPattern = number | readonly number[];

export const HAPTIC_PATTERNS: Partial<Record<SoundEffect, HapticPattern>> = {
  yourTurn: [40, 60, 40],
  cardSubmit: 15,
  vote: 15,
  correctGuess: [20, 40, 35],
  gameVictory: [30, 50, 30, 50, 80],
};

/** iOS Safari and most desktop browsers omit the Vibration API. */
export function isVibrationSupported(): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';
}

function prefersOsReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

/**
 * Haptics default on, except when reduced motion is active (OS setting or app toggle),
 * in which case they stay off unless explicitly enabled (`preferences.haptics === true`).
 */
export function isHapticsEnabled(
  preferences: Pick<Preferences, 'haptics' | 'reducedMotion'>,
  osReducedMotion = prefersOsReducedMotion(),
): boolean {
  if (preferences.haptics !== null) return preferences.haptics;
  return !(preferences.reducedMotion || osReducedMotion);
}

export function triggerHaptic(effect: SoundEffect): void {
  const pattern = HAPTIC_PATTERNS[effect];
  if (pattern === undefined || !isVibrationSupported()) return;
  if (!isHapticsEnabled(loadPreferences())) return;
  navigator.vibrate(typeof pattern === 'number' ? pattern : [...pattern]);
}
