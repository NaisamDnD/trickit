import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_PREFERENCES, loadPreferences, savePreferences } from './preferences';

function stubStorage(store: Map<string, string>) {
  vi.stubGlobal('window', {
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
    },
  });
}

describe('preferences', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('round-trips saved values and clamps volumes', () => {
    stubStorage(new Map());
    savePreferences({
      muted: true,
      volume: 1.7,
      musicEnabled: false,
      musicVolume: -0.2,
      vesperVoice: true,
      reducedMotion: true,
      highContrast: true,
    });
    expect(loadPreferences()).toEqual({
      muted: true,
      volume: 1,
      musicEnabled: false,
      musicVolume: 0,
      vesperVoice: true,
      reducedMotion: true,
      highContrast: true,
    });
  });

  it('falls back to defaults for missing or unparsable values', () => {
    stubStorage(new Map([['lickit:sound:volume', 'loud']]));
    expect(loadPreferences()).toEqual(DEFAULT_PREFERENCES);
  });

  it('falls back to defaults without throwing when localStorage throws', () => {
    vi.stubGlobal('window', {
      localStorage: {
        getItem: () => {
          throw new Error('SecurityError');
        },
        setItem: () => {
          throw new Error('QuotaExceededError');
        },
      },
    });
    expect(loadPreferences()).toEqual(DEFAULT_PREFERENCES);
    expect(() => savePreferences(DEFAULT_PREFERENCES)).not.toThrow();
  });
});
