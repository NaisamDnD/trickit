import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  HAPTIC_PATTERNS,
  isHapticsEnabled,
  isVibrationSupported,
  triggerHaptic,
} from './haptics';
import { DEFAULT_PREFERENCES, savePreferences } from './preferences';
import { playSound, type SoundEffect } from './sound';
import { STORAGE_KEYS } from './storage';
import { stubLocalStorage } from './test-fixtures';

function stubBrowser({
  vibrate,
  reducedMotion = false,
  storage,
}: {
  vibrate?: ReturnType<typeof vi.fn>;
  reducedMotion?: boolean;
  storage?: Iterable<[string, string]>;
} = {}) {
  const { storage: ls } = stubLocalStorage(storage);
  vi.stubGlobal('window', {
    localStorage: ls,
    matchMedia: (query: string) => ({
      matches: query === '(prefers-reduced-motion: reduce)' && reducedMotion,
    }),
  });
  vi.stubGlobal('navigator', vibrate ? { vibrate } : {});
}

describe('haptics', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('vibrates with the mapped pattern for each key moment', () => {
    const vibrate = vi.fn(() => true);
    stubBrowser({ vibrate });

    const mapped = Object.entries(HAPTIC_PATTERNS) as [SoundEffect, number | readonly number[]][];
    expect(mapped.map(([effect]) => effect)).toEqual(
      expect.arrayContaining(['yourTurn', 'cardSubmit', 'vote', 'correctGuess', 'gameVictory']),
    );

    for (const [effect, pattern] of mapped) {
      vibrate.mockClear();
      triggerHaptic(effect);
      expect(vibrate).toHaveBeenCalledTimes(1);
      expect(vibrate).toHaveBeenCalledWith(pattern);
    }
  });

  it('does not vibrate for frequent or unmapped effects', () => {
    const vibrate = vi.fn(() => true);
    stubBrowser({ vibrate });

    const silentEffects: SoundEffect[] = [
      'cardSelect',
      'tokenHop',
      'cardReveal',
      'roundComplete',
      'playerJoin',
    ];
    for (const effect of silentEffects) {
      triggerHaptic(effect);
    }
    expect(vibrate).not.toHaveBeenCalled();
  });

  it('triggers via playSound even when audio is muted', () => {
    const vibrate = vi.fn(() => true);
    stubBrowser({
      vibrate,
      storage: [
        [STORAGE_KEYS.soundMuted, 'true'],
        [STORAGE_KEYS.soundVolume, '0'],
      ],
    });

    playSound('yourTurn');
    expect(vibrate).toHaveBeenCalledWith(HAPTIC_PATTERNS.yourTurn);
  });

  it('does not vibrate when haptics preference is turned off', () => {
    const vibrate = vi.fn(() => true);
    stubBrowser({ vibrate });
    savePreferences({ ...DEFAULT_PREFERENCES, haptics: false });

    triggerHaptic('yourTurn');
    playSound('gameVictory');
    expect(vibrate).not.toHaveBeenCalled();
  });

  it('stays off under OS or app reduced-motion unless explicitly enabled', () => {
    const vibrate = vi.fn(() => true);

    stubBrowser({ vibrate, reducedMotion: true });
    expect(isHapticsEnabled(DEFAULT_PREFERENCES, true)).toBe(false);
    triggerHaptic('yourTurn');
    expect(vibrate).not.toHaveBeenCalled();

    savePreferences({ ...DEFAULT_PREFERENCES, haptics: true });
    triggerHaptic('yourTurn');
    expect(vibrate).toHaveBeenCalledWith(HAPTIC_PATTERNS.yourTurn);

    vibrate.mockClear();
    stubBrowser({ vibrate, reducedMotion: false });
    savePreferences({ ...DEFAULT_PREFERENCES, reducedMotion: true, haptics: null });
    triggerHaptic('vote');
    expect(vibrate).not.toHaveBeenCalled();

    savePreferences({ ...DEFAULT_PREFERENCES, reducedMotion: true, haptics: true });
    triggerHaptic('vote');
    expect(vibrate).toHaveBeenCalledWith(HAPTIC_PATTERNS.vote);
  });

  it('is a safe no-op without throwing when vibration is unsupported', () => {
    stubBrowser({ vibrate: undefined });
    expect(isVibrationSupported()).toBe(false);
    expect(() => triggerHaptic('yourTurn')).not.toThrow();
    expect(() => playSound('cardSubmit')).not.toThrow();

    vi.stubGlobal('navigator', undefined);
    expect(isVibrationSupported()).toBe(false);
    expect(() => triggerHaptic('gameVictory')).not.toThrow();
  });
});
