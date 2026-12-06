import { safeLocalStorageGet, safeLocalStorageSet, STORAGE_KEYS } from './storage';

export interface Preferences {
  muted: boolean;
  volume: number;
  musicEnabled: boolean;
  musicVolume: number;
  vesperVoice: boolean;
  reducedMotion: boolean;
  highContrast: boolean;
}

export const DEFAULT_PREFERENCES: Preferences = {
  muted: false,
  volume: 0.65,
  musicEnabled: true,
  musicVolume: 0.18,
  vesperVoice: false,
  reducedMotion: false,
  highContrast: false,
};

const PREFERENCE_KEYS: Record<keyof Preferences, string> = {
  muted: STORAGE_KEYS.soundMuted,
  volume: STORAGE_KEYS.soundVolume,
  musicEnabled: STORAGE_KEYS.musicEnabled,
  musicVolume: STORAGE_KEYS.musicVolume,
  vesperVoice: STORAGE_KEYS.vesperVoice,
  reducedMotion: STORAGE_KEYS.reducedMotion,
  highContrast: STORAGE_KEYS.highContrast,
};

export function clampVolume(volume: number): number {
  return Math.min(1, Math.max(0, volume));
}

function loadFlag(key: keyof Preferences, fallback: boolean): boolean {
  const raw = safeLocalStorageGet(PREFERENCE_KEYS[key]);
  return raw === null ? fallback : raw === 'true';
}

function loadVolume(key: keyof Preferences, fallback: number): number {
  const parsed = Number.parseFloat(safeLocalStorageGet(PREFERENCE_KEYS[key]) ?? '');
  return Number.isFinite(parsed) ? clampVolume(parsed) : fallback;
}

export function loadPreferences(): Preferences {
  const d = DEFAULT_PREFERENCES;
  return {
    muted: loadFlag('muted', d.muted),
    volume: loadVolume('volume', d.volume),
    musicEnabled: loadFlag('musicEnabled', d.musicEnabled),
    musicVolume: loadVolume('musicVolume', d.musicVolume),
    vesperVoice: loadFlag('vesperVoice', d.vesperVoice),
    reducedMotion: loadFlag('reducedMotion', d.reducedMotion),
    highContrast: loadFlag('highContrast', d.highContrast),
  };
}

export function savePreferences(preferences: Preferences): void {
  for (const key of Object.keys(PREFERENCE_KEYS) as (keyof Preferences)[]) {
    const value = preferences[key];
    safeLocalStorageSet(
      PREFERENCE_KEYS[key],
      String(typeof value === 'number' ? clampVolume(value) : value),
    );
  }
}

// In-memory fallback so dismissing the guide still sticks for the session if localStorage throws.
let firstGameGuideCompletedInMemory = false;

export function hasCompletedFirstGameGuide(): boolean {
  return (
    firstGameGuideCompletedInMemory ||
    safeLocalStorageGet(STORAGE_KEYS.firstGameGuide) === '1'
  );
}

export function markFirstGameGuideCompleted(): void {
  firstGameGuideCompletedInMemory = true;
  safeLocalStorageSet(STORAGE_KEYS.firstGameGuide, '1');
}
