'use client';

import { useCallback, useEffect, useState } from 'react';
import { useGame } from './game-store';
import { callServerApi } from './server-api';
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

export function callPremiumApi<T>(path: 'checkout' | 'confirm'): Promise<T> {
  return callServerApi<T>(`/api/premium/${path}`, {
    method: 'POST',
    unauthenticatedMessage: 'Sign in to get premium.',
    fallbackError: 'Payment failed. Try again.',
  });
}
