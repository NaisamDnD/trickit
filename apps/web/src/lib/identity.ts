'use client';

import { AVATAR_PRESETS } from '@lick-it/shared';
import { getSupabaseClient } from './supabase';

export interface PlayerIdentity {
  playerToken: string;
  displayName: string;
  avatarId: string;
  supabaseUserId: string | null;
  email: string | null;
}

const STORAGE_KEY_TOKEN = 'lickit:identity:token';
const STORAGE_KEY_NAME = 'lickit:identity:name';
const STORAGE_KEY_AVATAR = 'lickit:identity:avatar';
const STORAGE_KEY_ROOM_TOKENS = 'lickit:room:reconnectTokens';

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
  let token = window.localStorage.getItem(STORAGE_KEY_TOKEN);
  if (!token || token.length < 8) {
    token = generateUUID();
    window.localStorage.setItem(STORAGE_KEY_TOKEN, token);
  }
  return token;
}

export function loadLocalIdentity(): PlayerIdentity {
  if (typeof window === 'undefined') {
    return {
      playerToken: 'ssr-token',
      displayName: '',
      avatarId: AVATAR_PRESETS[0]?.id ?? 'fox',
      supabaseUserId: null,
      email: null,
    };
  }

  const playerToken = getOrCreatePlayerToken();
  const displayName = window.localStorage.getItem(STORAGE_KEY_NAME) ?? '';
  const storedAvatar = window.localStorage.getItem(STORAGE_KEY_AVATAR);
  const validAvatar = AVATAR_PRESETS.some((p) => p.id === storedAvatar)
    ? (storedAvatar as string)
    : (AVATAR_PRESETS[0]?.id ?? 'fox');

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
      window.localStorage.setItem(STORAGE_KEY_NAME, updates.displayName.trim());
    }
    if (updates.avatarId !== undefined) {
      window.localStorage.setItem(STORAGE_KEY_AVATAR, updates.avatarId);
    }
  }
  return loadLocalIdentity();
}

/**
 * Sync identity with Supabase user metadata if signed in.
 */
export async function syncIdentityWithSupabase(): Promise<PlayerIdentity> {
  const local = loadLocalIdentity();
  const supabase = getSupabaseClient();
  if (!supabase) return local;

  try {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return local;

    const metaName =
      typeof user.user_metadata?.display_name === 'string'
        ? user.user_metadata.display_name.trim()
        : '';
    const metaAvatar =
      typeof user.user_metadata?.avatar_id === 'string' ? user.user_metadata.avatar_id : '';

    const displayName = local.displayName || metaName || user.email?.split('@')[0] || '';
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
    const raw = window.localStorage.getItem(STORAGE_KEY_ROOM_TOKENS);
    const map: Record<string, string> = raw ? (JSON.parse(raw) as Record<string, string>) : {};
    map[roomCode.toUpperCase()] = reconnectToken;
    window.localStorage.setItem(STORAGE_KEY_ROOM_TOKENS, JSON.stringify(map));
  } catch {
    // ignore storage errors
  }
}

export function getRoomReconnectToken(roomCode: string): string | undefined {
  if (typeof window === 'undefined') return undefined;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY_ROOM_TOKENS);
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
    const raw = window.localStorage.getItem(STORAGE_KEY_ROOM_TOKENS);
    if (!raw) return;
    const map = JSON.parse(raw) as Record<string, string>;
    delete map[roomCode.toUpperCase()];
    window.localStorage.setItem(STORAGE_KEY_ROOM_TOKENS, JSON.stringify(map));
  } catch {
    // ignore
  }
}
