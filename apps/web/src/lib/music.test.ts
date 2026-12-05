import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_MUSIC_ENABLED,
  DEFAULT_MUSIC_VOLUME,
  SOUNDTRACK_SRC,
  __resetMusicStateForTests,
  getMusicSettings,
  setMusicSettings,
  stopBackgroundMusic,
  syncBackgroundMusic,
} from './music';

interface FakeAudioInstance {
  src: string;
  loop: boolean;
  preload: string;
  volume: number;
  muted: boolean;
  paused: boolean;
  play: ReturnType<typeof vi.fn>;
  pause: ReturnType<typeof vi.fn>;
}

function setupFakeBrowser() {
  const listeners = new Map<string, Set<EventListener>>();
  const createdAudio: FakeAudioInstance[] = [];

  class FakeAudio implements FakeAudioInstance {
    src = '';
    loop = false;
    preload = 'auto';
    volume = 1;
    muted = false;
    paused = true;
    play = vi.fn(() => {
      this.paused = false;
      return Promise.resolve();
    });
    pause = vi.fn(() => {
      this.paused = true;
    });

    constructor(src?: string) {
      if (src) this.src = src;
      createdAudio.push(this);
    }
  }

  const fakeDocument = {
    addEventListener: vi.fn((type: string, cb: EventListener) => {
      let set = listeners.get(type);
      if (!set) {
        set = new Set();
        listeners.set(type, set);
      }
      set.add(cb);
    }),
    removeEventListener: vi.fn((type: string, cb: EventListener) => {
      listeners.get(type)?.delete(cb);
    }),
    dispatch(type: string) {
      for (const cb of [...(listeners.get(type) ?? [])]) {
        cb(new Event(type));
      }
    },
  };

  const storage = new Map<string, string>();
  const fakeWindow = {
    Audio: FakeAudio,
    localStorage: {
      getItem: (k: string) => storage.get(k) ?? null,
      setItem: (k: string, v: string) => {
        storage.set(k, v);
      },
      removeItem: (k: string) => {
        storage.delete(k);
      },
    },
  };

  vi.stubGlobal('window', fakeWindow);
  vi.stubGlobal('document', fakeDocument);
  vi.stubGlobal('navigator', { userActivation: { isActive: false, hasBeenActive: false } });

  return { createdAudio, fakeDocument, fakeWindow, listeners };
}

describe('music controller (F1 & F14)', () => {
  beforeEach(() => {
    __resetMusicStateForTests();
  });

  afterEach(() => {
    __resetMusicStateForTests();
    vi.unstubAllGlobals();
  });

  it('does not create or load Audio on initial mount and starts playback with preload=none on first gesture', async () => {
    const { createdAudio, fakeDocument } = setupFakeBrowser();

    // Initial mount sync (even across React StrictMode double-invoke)
    syncBackgroundMusic({ enabled: true, volume: 0.2 });
    stopBackgroundMusic();
    syncBackgroundMusic({ enabled: true, volume: 0.2 });

    expect(createdAudio).toHaveLength(0);

    // First user interaction unlocks and lazily creates Audio with preload='none'
    fakeDocument.dispatch('pointerdown');
    await Promise.resolve();

    expect(createdAudio).toHaveLength(1);
    const audio = createdAudio[0]!;
    expect(audio.preload).toBe('none');
    expect(audio.loop).toBe(true);
    expect(audio.src).toBe(SOUNDTRACK_SRC);
    expect(audio.volume).toBeCloseTo(0.2);
    expect(audio.play).toHaveBeenCalledTimes(1);
  });

  it('starts playback immediately on an explicit toggle from disabled to enabled', async () => {
    const { createdAudio } = setupFakeBrowser();

    syncBackgroundMusic({ enabled: false, volume: 0.25 });
    expect(createdAudio).toHaveLength(0);

    syncBackgroundMusic({ enabled: true, volume: 0.25 });
    await Promise.resolve();

    expect(createdAudio).toHaveLength(1);
    expect(createdAudio[0]!.preload).toBe('none');
    expect(createdAudio[0]!.play).toHaveBeenCalledTimes(1);
  });

  it('never creates Audio if disabled before any user interaction', () => {
    const { createdAudio, fakeDocument } = setupFakeBrowser();

    syncBackgroundMusic({ enabled: true, volume: 0.2 });
    syncBackgroundMusic({ enabled: false, volume: 0.2 });
    fakeDocument.dispatch('click');

    expect(createdAudio).toHaveLength(0);
  });

  it('falls back to defaults without throwing when localStorage throws (F14)', () => {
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

    expect(() => getMusicSettings()).not.toThrow();
    expect(getMusicSettings()).toEqual({
      enabled: DEFAULT_MUSIC_ENABLED,
      volume: DEFAULT_MUSIC_VOLUME,
    });
    expect(() => setMusicSettings({ enabled: false, volume: 0.5 })).not.toThrow();
  });
});
