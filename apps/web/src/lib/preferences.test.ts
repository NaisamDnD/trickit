import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_PREFERENCES, loadPreferences, savePreferences } from './preferences';
import { STORAGE_KEYS } from './storage';
import { stubLocalStorage, stubThrowingLocalStorage } from './test-fixtures';

describe('preferences', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('round-trips saved values and clamps volumes', () => {
    stubLocalStorage();
    savePreferences({
      muted: true,
      volume: 1.7,
      musicEnabled: false,
      musicVolume: -0.2,
      vesperVoice: true,
      reducedMotion: true,
      highContrast: true,
      haptics: false,
    });
    expect(loadPreferences()).toEqual({
      muted: true,
      volume: 1,
      musicEnabled: false,
      musicVolume: 0,
      vesperVoice: true,
      reducedMotion: true,
      highContrast: true,
      haptics: false,
    });

    savePreferences({ ...DEFAULT_PREFERENCES, haptics: null });
    expect(loadPreferences().haptics).toBeNull();
  });

  it('falls back to defaults for missing or unparsable values', () => {
    stubLocalStorage([
      [STORAGE_KEYS.soundVolume, 'loud'],
      [STORAGE_KEYS.haptics, 'sometimes'],
    ]);
    expect(loadPreferences()).toEqual(DEFAULT_PREFERENCES);
  });

  it('falls back to defaults without throwing during SSR or when localStorage throws', () => {
    vi.stubGlobal('window', undefined);
    expect(loadPreferences()).toEqual(DEFAULT_PREFERENCES);
    expect(() => savePreferences(DEFAULT_PREFERENCES)).not.toThrow();

    stubThrowingLocalStorage();
    expect(loadPreferences()).toEqual(DEFAULT_PREFERENCES);
    expect(() => savePreferences(DEFAULT_PREFERENCES)).not.toThrow();
  });
});
