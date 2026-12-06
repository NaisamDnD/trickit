'use client';

import { useCallback, useEffect, useState } from 'react';
import { SOCKET_URL } from './env';
import { useGame } from './game-store';
import { getSupabaseClient } from './supabase';

export function isPremiumActive(premiumUntil: string | null): boolean {
  return premiumUntil !== null && Date.parse(premiumUntil) > Date.now();
}

export function usePremium() {
  const { identity } = useGame();
  const userId = identity.supabaseUserId ?? null;
  const [premiumUntil, setPremiumUntil] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  const refresh = useCallback(async () => {
    const supabase = getSupabaseClient();
    if (!supabase || !userId) {
      setPremiumUntil(null);
      setLoaded(true);
      return;
    }
    const { data } = await supabase
      .from('premium_memberships')
      .select('premium_until')
      .eq('user_id', userId)
      .maybeSingle();
    setPremiumUntil(data?.premium_until ?? null);
    setLoaded(true);
  }, [userId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return { userId, premiumUntil, isPremium: isPremiumActive(premiumUntil), loaded, refresh };
}

export async function callPremiumApi<T>(path: 'checkout' | 'confirm'): Promise<T> {
  const { data } = (await getSupabaseClient()?.auth.getSession()) ?? { data: { session: null } };
  const token = data.session?.access_token;
  if (!token) throw new Error('Sign in to get premium.');
  const res = await fetch(`${SOCKET_URL}/api/premium/${path}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  });
  const body = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(body.error ?? 'Payment failed. Try again.');
  return body;
}
