import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createPremiumService, signBmlRequest } from './premium.js';

const config = {
  supabaseUrl: 'https://example.supabase.co',
  supabaseServiceRoleKey: 'service-key',
  bmlApiKey: 'test-key',
  bmlMode: 'sandbox' as const,
  siteUrl: 'https://trickit.example',
};

function respond(body: object) {
  return vi.fn(async () => new Response(JSON.stringify(body), { status: 200 }));
}

function fakeClient() {
  const rpc = vi.fn(async () => ({ data: '2027-01-01T00:00:00Z', error: null }));
  return { rpc, client: { rpc } as unknown as SupabaseClient };
}

describe('premium', () => {
  it('signs amount and currency like the official BML Connect client', () => {
    expect(signBmlRequest(5000, 'MVR', 'test-key')).toBe('c2d8102288a393848cb97694dcebb17708aa7e6a');
  });

  it('grants premium only for a confirmed payment of the right amount, read back from BML', async () => {
    const { rpc, client } = fakeClient();
    await createPremiumService(config, {
      client,
      fetchFn: respond({ id: 'tx1', state: 'CONFIRMED', amount: 5000, currency: 'MVR' }),
    }).confirmTransaction('tx1');
    expect(rpc).toHaveBeenCalledWith('confirm_premium_payment', { p_bml_transaction_id: 'tx1', p_days: 30 });

    for (const tx of [
      { id: 'tx2', state: 'QR_CODE_GENERATED', amount: 5000, currency: 'MVR' },
      { id: 'tx3', state: 'CONFIRMED', amount: 1, currency: 'MVR' },
      { id: 'tx4', state: 'CONFIRMED', amount: 5000, currency: 'USD' },
    ]) {
      const fake = fakeClient();
      await createPremiumService(config, { client: fake.client, fetchFn: respond(tx) }).confirmTransaction(tx.id);
      expect(fake.rpc).not.toHaveBeenCalled();
    }
  });

  it('is disabled without a BML API key', () => {
    expect(createPremiumService({ ...config, bmlApiKey: undefined }, fakeClient()).isEnabled()).toBe(false);
  });
});
