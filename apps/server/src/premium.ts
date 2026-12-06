import { createHash } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { PREMIUM_CURRENCY, PREMIUM_DAYS, PREMIUM_PRICE_LAARI } from '@lick-it/shared';
import type { ServerConfig } from './config.js';
import { isConfiguredServiceKey, isConfiguredSupabaseUrl } from './supabase.js';

const BML_BASE_URLS = {
  production: 'https://api.merchants.bankofmaldives.com.mv/public/',
  sandbox: 'https://api.uat.merchants.bankofmaldives.com.mv/public/',
} as const;

// shortcut: state name taken from BML Connect v2 integrations, not their docs; confirm it in the sandbox before going live.
const BML_PAID_STATE = 'CONFIRMED';

export interface BmlTransaction {
  id: string;
  url?: string;
  state?: string;
  amount?: number;
  currency?: string;
}

export class PremiumError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export interface PremiumService {
  isEnabled(): boolean;
  isPremium(userId: string): Promise<boolean>;
  startCheckout(userId: string): Promise<string>;
  confirmTransaction(transactionId: string): Promise<void>;
  confirmPending(userId: string): Promise<string | null>;
}

export interface PremiumServiceOptions {
  client?: SupabaseClient;
  fetchFn?: typeof fetch;
}

// BML Connect signs only amount and currency: sha1("amount=..&currency=..&apiKey=..") as lowercase hex.
export function signBmlRequest(amount: number, currency: string, apiKey: string): string {
  return createHash('sha1').update(`amount=${amount}&currency=${currency}&apiKey=${apiKey}`).digest('hex');
}

export function createPremiumService(
  config: Pick<ServerConfig, 'supabaseUrl' | 'supabaseServiceRoleKey' | 'bmlApiKey' | 'bmlMode' | 'siteUrl'>,
  options: PremiumServiceOptions = {},
): PremiumService {
  const client =
    options.client ??
    (isConfiguredSupabaseUrl(config.supabaseUrl) && isConfiguredServiceKey(config.supabaseServiceRoleKey)
      ? createClient(config.supabaseUrl, config.supabaseServiceRoleKey, {
          auth: { persistSession: false, autoRefreshToken: false },
        })
      : null);
  const fetchFn = options.fetchFn ?? fetch;
  const apiKey = config.bmlApiKey;
  const baseUrl = BML_BASE_URLS[config.bmlMode];

  async function bml(path: string, init?: RequestInit): Promise<BmlTransaction> {
    const res = await fetchFn(`${baseUrl}${path}`, {
      ...init,
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', Authorization: apiKey ?? '' },
    });
    if (!res.ok) {
      throw new PremiumError(502, `Payment gateway returned ${res.status}.`);
    }
    return (await res.json()) as BmlTransaction;
  }

  function db(): SupabaseClient {
    if (!client || !apiKey) {
      throw new PremiumError(503, 'Premium is not available right now.');
    }
    return client;
  }

  async function getPremiumUntil(userId: string): Promise<string | null> {
    const { data, error } = await db()
      .from('premium_memberships')
      .select('premium_until')
      .eq('user_id', userId)
      .maybeSingle();
    if (error) throw new PremiumError(500, error.message);
    return data?.premium_until ?? null;
  }

  async function confirmTransaction(transactionId: string): Promise<void> {
    const tx = await bml(`transactions/${encodeURIComponent(transactionId)}`);
    if (
      tx.state !== BML_PAID_STATE ||
      tx.amount !== PREMIUM_PRICE_LAARI ||
      tx.currency !== PREMIUM_CURRENCY
    ) {
      return;
    }
    const { error } = await db().rpc('confirm_premium_payment', {
      p_bml_transaction_id: transactionId,
      p_days: PREMIUM_DAYS,
    });
    if (error) throw new PremiumError(500, error.message);
  }

  return {
    isEnabled: () => Boolean(client && apiKey),

    async isPremium(userId) {
      if (!client || !apiKey) return false;
      const until = await getPremiumUntil(userId).catch(() => null);
      return until !== null && Date.parse(until) > Date.now();
    },

    async startCheckout(userId) {
      const { data: payment, error } = await db()
        .from('premium_payments')
        .insert({ user_id: userId, amount: PREMIUM_PRICE_LAARI, currency: PREMIUM_CURRENCY })
        .select('id')
        .single();
      if (error) throw new PremiumError(500, error.message);

      const tx = await bml('transactions', {
        method: 'POST',
        body: JSON.stringify({
          amount: PREMIUM_PRICE_LAARI,
          currency: PREMIUM_CURRENCY,
          redirectUrl: `${config.siteUrl}/premium?paid=1`,
          localId: payment.id,
          apiVersion: '2.0',
          appVersion: 'lick-it',
          signMethod: 'sha1',
          signature: signBmlRequest(PREMIUM_PRICE_LAARI, PREMIUM_CURRENCY, apiKey ?? ''),
        }),
      });
      if (!tx.id || !tx.url) {
        throw new PremiumError(502, 'Payment gateway did not return a payment page.');
      }

      const { error: linkError } = await db()
        .from('premium_payments')
        .update({ bml_transaction_id: tx.id })
        .eq('id', payment.id);
      if (linkError) throw new PremiumError(500, linkError.message);
      return tx.url;
    },

    confirmTransaction,

    async confirmPending(userId) {
      const { data, error } = await db()
        .from('premium_payments')
        .select('bml_transaction_id')
        .eq('user_id', userId)
        .eq('status', 'pending')
        .not('bml_transaction_id', 'is', null)
        .order('created_at', { ascending: false })
        .limit(5);
      if (error) throw new PremiumError(500, error.message);
      for (const row of data ?? []) {
        await confirmTransaction(row.bml_transaction_id as string);
      }
      return getPremiumUntil(userId);
    },
  };
}
