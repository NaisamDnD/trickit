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

let audioEl: HTMLAudioElement | null = null;
let unlockAttached = false;
let desiredEnabled = DEFAULT_MUSIC_ENABLED;
let desiredVolume = DEFAULT_MUSIC_VOLUME;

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

function handleUserUnlock(): void {
  detachUnlockListeners();
  if (!desiredEnabled || desiredVolume <= 0.001) return;
  const el = ensureAudio();
  if (!el) return;
  el.volume = desiredVolume;
  void el.play().catch(() => {
    // Re-attach if playback was still blocked
    attachUnlockListeners();
  });
}

function attachUnlockListeners(): void {
  if (typeof window === 'undefined' || unlockAttached) return;
  unlockAttached = true;
  window.addEventListener('pointerdown', handleUserUnlock, { passive: true });
  window.addEventListener('keydown', handleUserUnlock, { passive: true });
}

function detachUnlockListeners(): void {
  if (typeof window === 'undefined' || !unlockAttached) return;
  unlockAttached = false;
  window.removeEventListener('pointerdown', handleUserUnlock);
  window.removeEventListener('keydown', handleUserUnlock);
}

/**
 * Synchronize the persistent background soundtrack player with user preferences.
 * Respects browser autoplay policies by seamlessly starting on the first interaction
 * if autoplay is blocked.
 */
export function syncBackgroundMusic(settings: MusicSettings): void {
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

  const el = ensureAudio();
  if (!el) return;
  el.volume = desiredVolume;

  if (el.paused) {
    const playPromise = el.play();
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch(() => {
        // Browser blocked autoplay before user gesture — start on first click/tap/key
        attachUnlockListeners();
      });
    }
  }
}

export function stopBackgroundMusic(): void {
  detachUnlockListeners();
  if (audioEl && !audioEl.paused) {
    audioEl.pause();
  }
}
