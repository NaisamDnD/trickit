import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isValidSupabaseConfig, parseAuthCallbackParams } from './supabase';
import {
  clearLocalIdentityOnSignOut,
  getRoomReconnectToken,
  loadLocalIdentity,
  normalizeProfileUsername,
  sanitizeProfileUsername,
  saveLocalIdentity,
  saveRoomReconnectToken,
  syncIdentityForAuthChange,
  syncIdentityWithSupabase,
} from './identity';

function installMockLocalStorage() {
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
  return store;
}

describe('web Supabase configuration validation (D11)', () => {
  it('rejects .env.example placeholder URLs and anon keys', () => {
    expect(
      isValidSupabaseConfig('https://your-project-id.supabase.co', 'sb_publishable_1234567890abcdef'),
    ).toBe(false);
    expect(
      isValidSupabaseConfig('https://mwkezyfaxhirikzjbkda.supabase.co', 'your-supabase-anon-key'),
    ).toBe(false);
    expect(
      isValidSupabaseConfig('https://your-project-id.supabase.co', 'your-supabase-anon-key'),
    ).toBe(false);
    expect(isValidSupabaseConfig('not-a-url', 'sb_publishable_1234567890abcdef')).toBe(false);
    expect(isValidSupabaseConfig('https://example.supabase.co', 'short')).toBe(false);
  });

  it('accepts valid Supabase project URL and publishable/anon key', () => {
    expect(
      isValidSupabaseConfig(
        'https://mwkezyfaxhirikzjbkda.supabase.co',
        'sb_publishable_abcdefghijklmnopqrstuvwxyz',
      ),
    ).toBe(true);
  });
});

describe('parseAuthCallbackParams (D5)', () => {
  it('extracts hash auth errors such as otp_expired', () => {
    const parsed = parseAuthCallbackParams(
      '#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired',
      '',
    );
    expect(parsed).toEqual({
      error: 'Email link is invalid or has expired',
      errorCode: 'otp_expired',
      isRecovery: false,
    });
  });

  it('detects password recovery links in hash or query string', () => {
    expect(parseAuthCallbackParams('#access_token=abc&type=recovery', '').isRecovery).toBe(true);
    expect(parseAuthCallbackParams('', '?type=recovery').isRecovery).toBe(true);
  });
});

describe('profile username normalization (D6, D7)', () => {
  it('preserves non-ASCII names and strips control/bidi/invisible characters', () => {
    expect(normalizeProfileUsername('  Élodie\u200B  ')).toBe('Élodie');
    expect(normalizeProfileUsername('太郎')).toBe('太郎');
    expect(normalizeProfileUsername('\u202EАлиса\x07')).toBe('Алиса');
  });

  it('normalizes and truncates to 24 chars before checking minimum length', () => {
    expect(normalizeProfileUsername(`a${' '.repeat(30)}b`)).toBe('a b');
    expect(normalizeProfileUsername(`x${'\u200B'.repeat(25)}`)).toBe('player');
    expect(sanitizeProfileUsername('12345678901234567890123 bbbbb')).toBe(
      '12345678901234567890123',
    );
  });
});

describe('identity sync and sign-out cleanup (D3/S11, D5, D6)', () => {
  let store: Map<string, string>;

  beforeEach(() => {
    store = installMockLocalStorage();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('prefers cloud display_name and avatar_id over stale local cached values when signed in', async () => {
    saveLocalIdentity({ displayName: 'StaleGuest', avatarId: 'fox' });

    const mockSupabase = {
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: {
            user: {
              id: '11111111-1111-4111-8111-111111111111',
              email: 'alice@example.com',
              user_metadata: {
                display_name: 'CloudAlice',
                avatar_id: 'owl',
              },
            },
          },
        }),
      },
    };

    const synced = await syncIdentityWithSupabase(mockSupabase);
    expect(synced.displayName).toBe('CloudAlice');
    expect(synced.avatarId).toBe('owl');
    expect(synced.supabaseUserId).toBe('11111111-1111-4111-8111-111111111111');
    expect(synced.email).toBe('alice@example.com');
    expect(loadLocalIdentity().displayName).toBe('CloudAlice');
    expect(loadLocalIdentity().avatarId).toBe('owl');
  });

  it('clears room reconnect tokens and local identity fields on sign-out', () => {
    const before = loadLocalIdentity();
    saveLocalIdentity({ displayName: 'SignedUser', avatarId: 'dragon' });
    saveRoomReconnectToken('ABCD12', 'secret-reconnect-token');
    expect(getRoomReconnectToken('ABCD12')).toBe('secret-reconnect-token');

    const cleared = clearLocalIdentityOnSignOut();
    expect(getRoomReconnectToken('ABCD12')).toBeUndefined();
    expect(store.has('lickit:room:reconnectTokens')).toBe(false);
    expect(cleared.displayName).toBe('');
    expect(cleared.avatarId).toBe('fox');
    expect(cleared.supabaseUserId).toBeNull();
    expect(cleared.email).toBeNull();
    expect(cleared.playerToken).not.toBe(before.playerToken);
  });

  it('syncIdentityForAuthChange clears state on SIGNED_OUT and syncs on SIGNED_IN', async () => {
    saveLocalIdentity({ displayName: 'OldUser', avatarId: 'cat' });
    saveRoomReconnectToken('WXYZ99', 'tok-123');

    const signedOut = await syncIdentityForAuthChange('SIGNED_OUT', null);
    expect(signedOut.displayName).toBe('');
    expect(getRoomReconnectToken('WXYZ99')).toBeUndefined();

    const mockSupabase = {
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: {
            user: {
              id: '22222222-2222-4222-8222-222222222222',
              email: 'bob@example.com',
              user_metadata: { display_name: 'BobCloud', avatar_id: 'whale' },
            },
          },
        }),
      },
    };
    const signedIn = await syncIdentityForAuthChange(
      'SIGNED_IN',
      '22222222-2222-4222-8222-222222222222',
      mockSupabase,
    );
    expect(signedIn.displayName).toBe('BobCloud');
    expect(signedIn.avatarId).toBe('whale');
  });
});
