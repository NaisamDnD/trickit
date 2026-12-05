import { clampVolume, DEFAULT_PREFERENCES } from './preferences';

export const SOUNDTRACK_SRC = '/audio/the-map-unfolds.mp3';
export const SOUNDTRACK_TITLE = 'The Map Unfolds';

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
let desiredEnabled = DEFAULT_PREFERENCES.musicEnabled;
let desiredVolume = DEFAULT_PREFERENCES.musicVolume;
let syncGeneration = 0;
let hasSyncedOnce = false;
let userInteracted = false;

function ensureAudio(): HTMLAudioElement | null {
  if (typeof window === 'undefined') return null;
  if (!audioEl) {
    // Lazy creation with preload="none" avoids fetching the 4MB soundtrack before interaction.
    const el = new window.Audio();
    el.preload = 'none';
    el.loop = true;
    el.src = SOUNDTRACK_SRC;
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
  userInteracted = true;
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

function hasBrowserUserActivation(): boolean {
  if (typeof navigator === 'undefined') return false;
  const activation = (
    navigator as Navigator & {
      userActivation?: { isActive?: boolean; hasBeenActive?: boolean };
    }
  ).userActivation;
  return Boolean(activation?.isActive || activation?.hasBeenActive);
}

/**
 * Synchronize the persistent background soundtrack player with user preferences.
 * Defers creating/loading the audio element until the first user gesture or an
 * explicit toggle, keeping initial page load free of soundtrack transfer.
 */
export function syncBackgroundMusic(
  settings: MusicSettings,
  options?: { userInitiated?: boolean },
): void {
  const prevEnabled = desiredEnabled;
  syncGeneration += 1;
  const gen = syncGeneration;
  desiredEnabled = settings.enabled;
  desiredVolume = clampVolume(settings.volume);

  if (typeof window === 'undefined') return;

  if (!desiredEnabled || desiredVolume <= 0.001) {
    hasSyncedOnce = true;
    detachUnlockListeners();
    if (audioEl) {
      audioEl.volume = desiredVolume;
      if (!audioEl.paused) {
        audioEl.pause();
      }
    }
    return;
  }

  const isExplicitReenable = hasSyncedOnce && !prevEnabled && desiredEnabled;
  const canStartImmediately =
    Boolean(options?.userInitiated) ||
    userInteracted ||
    audioEl !== null ||
    isExplicitReenable ||
    hasBrowserUserActivation();
  hasSyncedOnce = true;

  // Always attach gesture unlock so the very first click/tap/keypress starts playback.
  attachUnlockListeners();
  if (canStartImmediately) {
    attemptPlay(gen);
  }
}

export function stopBackgroundMusic(): void {
  syncGeneration += 1;
  detachUnlockListeners();
  if (audioEl && !audioEl.paused) {
    audioEl.pause();
  }
}

/** Test-only reset for module-level audio state. */
export function __resetMusicStateForTests(): void {
  detachUnlockListeners();
  audioEl = null;
  desiredEnabled = DEFAULT_PREFERENCES.musicEnabled;
  desiredVolume = DEFAULT_PREFERENCES.musicVolume;
  syncGeneration = 0;
  hasSyncedOnce = false;
  userInteracted = false;
}
