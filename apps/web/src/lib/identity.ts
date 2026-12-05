import {
  AVATAR_PRESETS,
  DEFAULT_AVATAR_ID,
  DISPLAY_NAME_MAX_LENGTH,
  sanitizeText,
} from '@lick-it/shared';
import { getSupabaseClient } from './supabase';
import {
  safeLocalStorageGet,
  safeLocalStorageRemove,
  safeLocalStorageSet,
  STORAGE_KEYS,
} from './storage';

export interface PlayerIdentity {
  displayName: string;
  avatarId: string;
  supabaseUserId: string | null;
  email: string | null;
}

export interface IdentitySupabaseAuthClient {
  auth: {
    getUser(): Promise<{
      data: {
        user: {
          id: string;
          email?: string | null;
          user_metadata?: Record<string, unknown> | null;
        } | null;
      };
    }>;
  };
}


/**
 * Strips control/invisible/bidi characters, collapses whitespace, trims, and clamps to the display-name cap
 * to match `public.handle_new_user()` and `playerNameSchema`.
 */
export function sanitizeProfileUsername(input: string): string {
  return sanitizeText(input).slice(0, DISPLAY_NAME_MAX_LENGTH).trim();
}

/**
 * Normalizes a username identically to `public.handle_new_user()` (enforces 2..24 chars after
 * sanitization + truncation, falling back to `'player'`).
 */
export function normalizeProfileUsername(input: string): string {
  const sanitized = sanitizeProfileUsername(input);
  return sanitized.length >= 2 ? sanitized : 'player';
}

export function loadLocalIdentity(): PlayerIdentity {
  if (typeof window === 'undefined') {
    return {
      displayName: '',
      avatarId: DEFAULT_AVATAR_ID,
      supabaseUserId: null,
      email: null,
    };
  }

  const displayName = safeLocalStorageGet(STORAGE_KEYS.identityName) ?? '';
  const storedAvatar = safeLocalStorageGet(STORAGE_KEYS.identityAvatar);
  const validAvatar = AVATAR_PRESETS.some((p) => p.id === storedAvatar)
    ? (storedAvatar as string)
    : DEFAULT_AVATAR_ID;

  return {
    displayName,
    avatarId: validAvatar,
    supabaseUserId: null,
    email: null,
  };
}

export function saveLocalIdentity(updates: {
  displayName?: string;
  avatarId?: string;
}): PlayerIdentity {
  if (typeof window !== 'undefined') {
    if (updates.displayName !== undefined) {
      safeLocalStorageSet(STORAGE_KEYS.identityName, updates.displayName.trim());
    }
    if (updates.avatarId !== undefined) {
      safeLocalStorageSet(STORAGE_KEYS.identityAvatar, updates.avatarId);
    }
  }
  return loadLocalIdentity();
}

/**
 * Sync identity with Supabase user metadata if signed in.
 * Prefers the cloud display name and avatar over locally cached guest values.
 */
export async function syncIdentityWithSupabase(
  supabaseOverride?: IdentitySupabaseAuthClient | null,
): Promise<PlayerIdentity> {
  const local = loadLocalIdentity();
  const supabase = supabaseOverride !== undefined ? supabaseOverride : getSupabaseClient();
  if (!supabase) return local;

  try {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return local;

    const rawMetaName =
      typeof user.user_metadata?.display_name === 'string'
        ? user.user_metadata.display_name
        : typeof user.user_metadata?.username === 'string'
          ? user.user_metadata.username
          : '';
    const metaName = sanitizeProfileUsername(rawMetaName);

    const metaAvatar =
      typeof user.user_metadata?.avatar_id === 'string'
        ? user.user_metadata.avatar_id
        : typeof user.user_metadata?.avatar_url === 'string'
          ? user.user_metadata.avatar_url
          : '';

    // Prefer the signed-in account's cloud display name over stale local guest cache.
    const displayName = metaName || local.displayName || user.email?.split('@')[0] || '';
    const avatarId = AVATAR_PRESETS.some((p) => p.id === metaAvatar)
      ? metaAvatar
      : local.avatarId;

    if (displayName && displayName !== local.displayName) {
      saveLocalIdentity({ displayName });
    }
    if (avatarId !== local.avatarId) {
      saveLocalIdentity({ avatarId });
    }

    return {
      ...local,
      displayName,
      avatarId,
      supabaseUserId: user.id,
      email: user.email ?? null,
    };
  } catch {
    return local;
  }
}

export function saveRoomReconnectToken(roomCode: string, reconnectToken: string): void {
  if (typeof window === 'undefined') return;
  try {
    const raw = safeLocalStorageGet(STORAGE_KEYS.roomReconnectTokens);
    const map: Record<string, string> = raw ? (JSON.parse(raw) as Record<string, string>) : {};
    map[roomCode.toUpperCase()] = reconnectToken;
    safeLocalStorageSet(STORAGE_KEYS.roomReconnectTokens, JSON.stringify(map));
  } catch {
    // ignore storage errors
  }
}

export function getRoomReconnectToken(roomCode: string): string | undefined {
  if (typeof window === 'undefined') return undefined;
  try {
    const raw = safeLocalStorageGet(STORAGE_KEYS.roomReconnectTokens);
    if (!raw) return undefined;
    const map = JSON.parse(raw) as Record<string, string>;
    return map[roomCode.toUpperCase()];
  } catch {
    return undefined;
  }
}

export function clearRoomReconnectToken(roomCode: string): void {
  if (typeof window === 'undefined') return;
  try {
    const raw = safeLocalStorageGet(STORAGE_KEYS.roomReconnectTokens);
    if (!raw) return;
    const map = JSON.parse(raw) as Record<string, string>;
    delete map[roomCode.toUpperCase()];
    safeLocalStorageSet(STORAGE_KEYS.roomReconnectTokens, JSON.stringify(map));
  } catch {
    // ignore
  }
}

/**
 * Clears all room reconnect tokens and local identity fields when signing out so the next guest
 * or user on this browser never inherits the signed-out account's seats or profile.
 */
export function clearLocalIdentityOnSignOut(): PlayerIdentity {
  safeLocalStorageRemove(STORAGE_KEYS.roomReconnectTokens);
  safeLocalStorageRemove(STORAGE_KEYS.identityName);
  safeLocalStorageRemove(STORAGE_KEYS.identityAvatar);
  return loadLocalIdentity();
}

/**
 * Auth state change handler helper for `game-store.tsx`'s `onAuthStateChange` subscription:
 * clears local identity & reconnect tokens on sign-out and re-syncs cloud metadata on sign-in
 * or profile updates.
 */
export async function syncIdentityForAuthChange(
  event: string,
  nextUserId: string | null,
  supabaseOverride?: IdentitySupabaseAuthClient | null,
): Promise<PlayerIdentity> {
  if (event === 'SIGNED_OUT' || nextUserId === null) {
    return clearLocalIdentityOnSignOut();
  }
  return syncIdentityWithSupabase(supabaseOverride);
}
