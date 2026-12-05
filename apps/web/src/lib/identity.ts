'use client';

import { AVATAR_PRESETS, sanitizeText } from '@lick-it/shared';
import { getSupabaseClient } from './supabase';
import {
  safeLocalStorageGet,
  safeLocalStorageRemove,
  safeLocalStorageSet,
} from './storage';

export interface PlayerIdentity {
  playerToken: string;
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

const STORAGE_KEY_TOKEN = 'lickit:identity:token';
const STORAGE_KEY_NAME = 'lickit:identity:name';
const STORAGE_KEY_AVATAR = 'lickit:identity:avatar';
const STORAGE_KEY_ROOM_TOKENS = 'lickit:room:reconnectTokens';

const DEFAULT_AVATAR_ID = AVATAR_PRESETS[0]?.id ?? 'fox';

/**
 * Strips control/invisible/bidi characters, collapses whitespace, trims, and clamps to 24 chars
 * to match `public.handle_new_user()` and `playerNameSchema`.
 */
export function sanitizeProfileUsername(input: string): string {
  return sanitizeText(input).slice(0, 24).trim();
}

/**
 * Normalizes a username identically to `public.handle_new_user()` (enforces 2..24 chars after
 * sanitization + truncation, falling back to `'player'`).
 */
export function normalizeProfileUsername(input: string): string {
  const sanitized = sanitizeProfileUsername(input);
  return sanitized.length >= 2 ? sanitized : 'player';
}

function generateUUID(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export function getOrCreatePlayerToken(): string {
  if (typeof window === 'undefined') return 'ssr-token';
  let token = safeLocalStorageGet(STORAGE_KEY_TOKEN);
  if (!token || token.length < 8) {
    token = generateUUID();
    safeLocalStorageSet(STORAGE_KEY_TOKEN, token);
  }
  return token;
}

export function loadLocalIdentity(): PlayerIdentity {
  if (typeof window === 'undefined') {
    return {
      playerToken: 'ssr-token',
      displayName: '',
      avatarId: DEFAULT_AVATAR_ID,
      supabaseUserId: null,
      email: null,
    };
  }

  const playerToken = getOrCreatePlayerToken();
  const displayName = safeLocalStorageGet(STORAGE_KEY_NAME) ?? '';
  const storedAvatar = safeLocalStorageGet(STORAGE_KEY_AVATAR);
  const validAvatar = AVATAR_PRESETS.some((p) => p.id === storedAvatar)
    ? (storedAvatar as string)
    : DEFAULT_AVATAR_ID;

  return {
    playerToken,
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
      safeLocalStorageSet(STORAGE_KEY_NAME, updates.displayName.trim());
    }
    if (updates.avatarId !== undefined) {
      safeLocalStorageSet(STORAGE_KEY_AVATAR, updates.avatarId);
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
    const raw = safeLocalStorageGet(STORAGE_KEY_ROOM_TOKENS);
    const map: Record<string, string> = raw ? (JSON.parse(raw) as Record<string, string>) : {};
    map[roomCode.toUpperCase()] = reconnectToken;
    safeLocalStorageSet(STORAGE_KEY_ROOM_TOKENS, JSON.stringify(map));
  } catch {
    // ignore storage errors
  }
}

export function getRoomReconnectToken(roomCode: string): string | undefined {
  if (typeof window === 'undefined') return undefined;
  try {
    const raw = safeLocalStorageGet(STORAGE_KEY_ROOM_TOKENS);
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
    const raw = safeLocalStorageGet(STORAGE_KEY_ROOM_TOKENS);
    if (!raw) return;
    const map = JSON.parse(raw) as Record<string, string>;
    delete map[roomCode.toUpperCase()];
    safeLocalStorageSet(STORAGE_KEY_ROOM_TOKENS, JSON.stringify(map));
  } catch {
    // ignore
  }
}

export function clearAllRoomReconnectTokens(): void {
  safeLocalStorageRemove(STORAGE_KEY_ROOM_TOKENS);
}

/**
 * Clears all room reconnect tokens and local identity fields when signing out so the next guest
 * or user on this browser never inherits the signed-out account's seats or profile.
 */
export function clearLocalIdentityOnSignOut(): PlayerIdentity {
  clearAllRoomReconnectTokens();
  safeLocalStorageRemove(STORAGE_KEY_NAME);
  safeLocalStorageRemove(STORAGE_KEY_AVATAR);
  safeLocalStorageRemove(STORAGE_KEY_TOKEN);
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
