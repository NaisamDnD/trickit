/** Every localStorage key the app uses; the privacy page describes what each one holds. */
export const STORAGE_KEYS = {
  identityName: 'lickit:identity:name',
  identityAvatar: 'lickit:identity:avatar',
  roomReconnectTokens: 'lickit:room:reconnectTokens',
  soundMuted: 'lickit:sound:muted',
  soundVolume: 'lickit:sound:volume',
  musicEnabled: 'lickit:music:enabled',
  vesperVoice: 'lickit:vesper:voice',
  musicVolume: 'lickit:music:volume',
  reducedMotion: 'lickit:pref:reducedMotion',
  highContrast: 'lickit:pref:highContrast',
  haptics: 'lickit:pref:haptics',
  firstGameGuide: 'lickit:guide:v1',
} as const;

/**
 * Safe wrappers around `window.localStorage` so private browsing, disabled storage,
 * or quota errors never throw and break UI state.
 */
export function safeLocalStorageGet(key: string): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function safeLocalStorageSet(key: string, value: string): boolean {
  if (typeof window === 'undefined') return false;
  try {
    window.localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

export function safeLocalStorageRemove(key: string): boolean {
  if (typeof window === 'undefined') return false;
  try {
    window.localStorage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}
