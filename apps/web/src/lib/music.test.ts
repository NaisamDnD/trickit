import { afterEach, describe, expect, it, vi } from 'vitest';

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

async function importFreshMusic() {
  vi.resetModules();
  return import('./music');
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

  vi.stubGlobal('window', { Audio: FakeAudio });
  vi.stubGlobal('document', fakeDocument);
  vi.stubGlobal('navigator', { userActivation: { isActive: false, hasBeenActive: false } });

  return { createdAudio, fakeDocument };
}

describe('music controller', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('defers Audio creation until the first user gesture, then starts looped playback with preload=none', async () => {
    const { SOUNDTRACK_SRC, stopBackgroundMusic, syncBackgroundMusic } = await importFreshMusic();
    const { createdAudio, fakeDocument } = setupFakeBrowser();

    syncBackgroundMusic({ enabled: true, volume: 0.2 });
    stopBackgroundMusic();
    syncBackgroundMusic({ enabled: true, volume: 0.2 });

    expect(createdAudio).toHaveLength(0);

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
    const { syncBackgroundMusic } = await importFreshMusic();
    const { createdAudio } = setupFakeBrowser();

    syncBackgroundMusic({ enabled: false, volume: 0.25 });
    expect(createdAudio).toHaveLength(0);

    syncBackgroundMusic({ enabled: true, volume: 0.25 });
    await Promise.resolve();

    expect(createdAudio).toHaveLength(1);
    expect(createdAudio[0]!.preload).toBe('none');
    expect(createdAudio[0]!.play).toHaveBeenCalledTimes(1);
  });

  it('never creates Audio if disabled before any user interaction', async () => {
    const { syncBackgroundMusic } = await importFreshMusic();
    const { createdAudio, fakeDocument } = setupFakeBrowser();

    syncBackgroundMusic({ enabled: true, volume: 0.2 });
    syncBackgroundMusic({ enabled: false, volume: 0.2 });
    fakeDocument.dispatch('click');

    expect(createdAudio).toHaveLength(0);
  });
});
