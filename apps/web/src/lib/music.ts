'use client';

const STORAGE_KEY_MUSIC_ENABLED = 'lickit:music:enabled';
const STORAGE_KEY_MUSIC_VOLUME = 'lickit:music:volume';

export const SOUNDTRACK_SRC = '/audio/the-map-unfolds.mp3';
export const SOUNDTRACK_TITLE = 'The Map Unfolds';
export const DEFAULT_MUSIC_ENABLED = true;
export const DEFAULT_MUSIC_VOLUME = 0.18;

export interface MusicSettings {
  enabled: boolean;
  volume: number;
}

const UNLOCK_EVENTS: Array<keyof DocumentEventMap> = [
  'click',
  'pointerdown',
  'touchend',
  'keydown',
];

let audioEl: HTMLAudioElement | null = null;
let unlockAttached = false;
let desiredEnabled = DEFAULT_MUSIC_ENABLED;
let desiredVolume = DEFAULT_MUSIC_VOLUME;
let syncGeneration = 0;

export function getMusicSettings(): MusicSettings {
  if (typeof window === 'undefined') {
    return { enabled: DEFAULT_MUSIC_ENABLED, volume: DEFAULT_MUSIC_VOLUME };
  }
  const rawEnabled = window.localStorage.getItem(STORAGE_KEY_MUSIC_ENABLED);
  const enabled = rawEnabled === null ? DEFAULT_MUSIC_ENABLED : rawEnabled === 'true';

  const rawVol = window.localStorage.getItem(STORAGE_KEY_MUSIC_VOLUME);
  const parsed = rawVol !== null ? Number.parseFloat(rawVol) : DEFAULT_MUSIC_VOLUME;
  const volume = Number.isFinite(parsed) ? Math.min(1, Math.max(0, parsed)) : DEFAULT_MUSIC_VOLUME;

  return { enabled, volume };
}

export function setMusicSettings(settings: Partial<MusicSettings>): void {
  if (typeof window === 'undefined') return;
  if (settings.enabled !== undefined) {
    window.localStorage.setItem(STORAGE_KEY_MUSIC_ENABLED, String(settings.enabled));
  }
  if (settings.volume !== undefined) {
    const clamped = Math.min(1, Math.max(0, settings.volume));
    window.localStorage.setItem(STORAGE_KEY_MUSIC_VOLUME, String(clamped));
  }
}

function ensureAudio(): HTMLAudioElement | null {
  if (typeof window === 'undefined') return null;
  if (!audioEl) {
    const el = new window.Audio(SOUNDTRACK_SRC);
    el.loop = true;
    el.preload = 'auto';
    el.volume = desiredVolume;
    audioEl = el;
  }
  return audioEl;
}

function attemptPlay(gen: number): void {
  if (!desiredEnabled || desiredVolume <= 0.001) return;
  const el = ensureAudio();
  if (!el) return;

  el.muted = false;
  el.volume = desiredVolume;

  if (!el.paused) {
    detachUnlockListeners();
    return;
  }

  const playPromise = el.play();
  if (playPromise && typeof playPromise.then === 'function') {
    playPromise
      .then(() => {
        if (gen !== syncGeneration || !desiredEnabled || desiredVolume <= 0.001) {
          el.pause();
          return;
        }
        detachUnlockListeners();
      })
      .catch(() => {
        if (gen !== syncGeneration || !desiredEnabled || desiredVolume <= 0.001) return;
        attachUnlockListeners();
      });
  }
}

function handleUserUnlock(): void {
  if (!desiredEnabled || desiredVolume <= 0.001) {
    detachUnlockListeners();
    return;
  }
  attemptPlay(syncGeneration);
}

function attachUnlockListeners(): void {
  if (typeof document === 'undefined' || unlockAttached) return;
  unlockAttached = true;
  for (const evt of UNLOCK_EVENTS) {
    document.addEventListener(evt, handleUserUnlock, { capture: true, passive: true });
  }
}

function detachUnlockListeners(): void {
  if (typeof document === 'undefined' || !unlockAttached) return;
  unlockAttached = false;
  for (const evt of UNLOCK_EVENTS) {
    document.removeEventListener(evt, handleUserUnlock, { capture: true });
  }
}

/**
 * Synchronize the persistent background soundtrack player with user preferences.
 * Attempts immediate playback on load; if blocked by browser autoplay policy,
 * starts seamlessly on the very first click, tap, or keypress anywhere on the page.
 */
export function syncBackgroundMusic(settings: MusicSettings): void {
  syncGeneration += 1;
  const gen = syncGeneration;
  desiredEnabled = settings.enabled;
  desiredVolume = Math.min(1, Math.max(0, settings.volume));

  if (typeof window === 'undefined') return;

  if (!desiredEnabled || desiredVolume <= 0.001) {
    detachUnlockListeners();
    if (audioEl) {
      audioEl.volume = desiredVolume;
      if (!audioEl.paused) {
        audioEl.pause();
      }
    }
    return;
  }

  // Attach gesture unlock proactively so even a fast first click before play() rejects starts playback
  attachUnlockListeners();
  attemptPlay(gen);
}

export function stopBackgroundMusic(): void {
  syncGeneration += 1;
  detachUnlockListeners();
  if (audioEl && !audioEl.paused) {
    audioEl.pause();
  }
}
