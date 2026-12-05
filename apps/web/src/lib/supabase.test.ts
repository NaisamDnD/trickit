import { describe, expect, it } from 'vitest';
import { isValidSupabaseConfig, parseAuthCallbackParams } from './supabase';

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
