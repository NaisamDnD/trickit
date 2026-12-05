import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  safeLocalStorageGet,
  safeLocalStorageRemove,
  safeLocalStorageSet,
} from './storage';

describe('safe localStorage helpers', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('returns null / false safely when window is unavailable (SSR)', () => {
    vi.stubGlobal('window', undefined);
    expect(safeLocalStorageGet('k')).toBeNull();
    expect(safeLocalStorageSet('k', 'v')).toBe(false);
    expect(safeLocalStorageRemove('k')).toBe(false);
  });

  it('reads, writes, and removes values when localStorage works', () => {
    const store = new Map<string, string>();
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

    expect(safeLocalStorageSet('lickit:test', '1')).toBe(true);
    expect(safeLocalStorageGet('lickit:test')).toBe('1');
    expect(safeLocalStorageRemove('lickit:test')).toBe(true);
    expect(safeLocalStorageGet('lickit:test')).toBeNull();
  });

  it('swallows SecurityError / QuotaExceededError without throwing', () => {
    vi.stubGlobal('window', {
      localStorage: {
        getItem: () => {
          throw new Error('SecurityError');
        },
        setItem: () => {
          throw new Error('QuotaExceededError');
        },
        removeItem: () => {
          throw new Error('SecurityError');
        },
      },
    });

    expect(() => safeLocalStorageGet('k')).not.toThrow();
    expect(safeLocalStorageGet('k')).toBeNull();
    expect(safeLocalStorageSet('k', 'v')).toBe(false);
    expect(safeLocalStorageRemove('k')).toBe(false);
  });
});
