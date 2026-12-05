'use client';

import { createClient, type SupabaseClient } from '@supabase/supabase-js';

let client: SupabaseClient | null = null;
let cachedConfigKey: string | null = null;

const PLACEHOLDER_ANON_KEYS = new Set([
  'your-supabase-anon-key',
  'your-supabase-service-role-key',
]);

function isConfiguredSupabaseUrl(url: string | undefined): url is string {
  if (!url) {
    return false;
  }
  if (url.includes('your-project-id.supabase.co')) {
    return false;
  }
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function isConfiguredAnonKey(key: string | undefined): key is string {
  if (!key) {
    return false;
  }
  return !PLACEHOLDER_ANON_KEYS.has(key) && key.length >= 16;
}

export function isValidSupabaseConfig(
  url: string | undefined,
  anonKey: string | undefined,
): boolean {
  return isConfiguredSupabaseUrl(url?.trim()) && isConfiguredAnonKey(anonKey?.trim());
}

export function isSupabaseConfigured(): boolean {
  return isValidSupabaseConfig(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  );
}

export function getSupabaseClient(): SupabaseClient | null {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();

  if (!isValidSupabaseConfig(supabaseUrl, supabaseAnonKey)) {
    return null;
  }

  const configKey = `${supabaseUrl}|${supabaseAnonKey}`;
  if (!client || cachedConfigKey !== configKey) {
    client = createClient(supabaseUrl!, supabaseAnonKey!, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
      },
    });
    cachedConfigKey = configKey;
  }
  return client;
}

export interface AuthCallbackParams {
  error: string | null;
  errorCode: string | null;
  isRecovery: boolean;
}

/**
 * Parses Supabase auth redirect parameters from URL hash and query string
 * (e.g. `#error=access_denied&error_code=otp_expired&error_description=...` or `#type=recovery`).
 */
export function parseAuthCallbackParams(hash: string, search: string): AuthCallbackParams {
  const hashParams = new URLSearchParams(hash.startsWith('#') ? hash.slice(1) : hash);
  const queryParams = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);

  const getParam = (name: string): string | null => {
    const fromHash = hashParams.get(name)?.trim();
    if (fromHash) return fromHash;
    const fromQuery = queryParams.get(name)?.trim();
    return fromQuery || null;
  };

  const errorCode = getParam('error_code');
  const errorDescription = getParam('error_description');
  const rawError = getParam('error');
  const type = getParam('type');

  return {
    error: errorDescription || rawError || null,
    errorCode,
    isRecovery: type === 'recovery',
  };
}
