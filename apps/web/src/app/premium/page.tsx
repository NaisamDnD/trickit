'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Crown } from 'lucide-react';
import {
  MAX_PLAYERS,
  FREE_MAX_PLAYERS,
  PREMIUM_CURRENCY,
  PREMIUM_DAYS,
  PREMIUM_PRICE_LAARI,
} from '@lick-it/shared';
import { ChapterDivider, MidnightPanel, PageTurnShell, ParchmentSheet } from '@/components/StorybookOrnaments';
import { RealmBackdrop } from '@/components/FantasyAtmosphere';
import { callPremiumApi, isPremiumActive, usePremium } from '@/lib/premium';

const PERKS = [
  'No ads anywhere on the site',
  `Host tables of up to ${MAX_PLAYERS} players (free tables seat ${FREE_MAX_PLAYERS})`,
  'A gold ring around your portrait at every table',
  'Premium card packs as they are released',
];

const PRICE = `${PREMIUM_CURRENCY} ${PREMIUM_PRICE_LAARI / 100}`;

export default function PremiumPage() {
  const { userId, premiumUntil, isPremium, loaded, refresh } = usePremium();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const confirmedOnce = useRef(false);

  useEffect(() => {
    if (!userId || confirmedOnce.current) return;
    if (!new URLSearchParams(window.location.search).has('paid')) return;
    confirmedOnce.current = true;
    setBusy(true);
    setMessage('Checking your payment with the bank…');
    callPremiumApi<{ premiumUntil: string | null }>('confirm')
      .then(async ({ premiumUntil: until }) => {
        await refresh();
        setMessage(
          isPremiumActive(until)
            ? 'Payment received. Premium is active, enjoy!'
            : 'We could not confirm a payment yet. If you were charged, refresh this page in a minute.',
        );
        window.history.replaceState(null, '', '/premium');
      })
      .catch((err: Error) => setMessage(err.message))
      .finally(() => setBusy(false));
  }, [userId, refresh]);

  const buy = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const { url } = await callPremiumApi<{ url: string }>('checkout');
      window.location.assign(url);
    } catch (err) {
      setMessage((err as Error).message);
      setBusy(false);
    }
  };

  return (
    <PageTurnShell chapterKey="premium" className="relative min-h-viewport-main overflow-x-hidden">
      <RealmBackdrop environment="library" fixed />

      <div className="relative z-10 mx-auto max-w-2xl px-4 sm:px-6 py-8 sm:py-12 space-y-6">
        <MidnightPanel ornate className="p-6 sm:p-8">
          <ChapterDivider label="The Gilded Table" tone="dark" className="max-w-md mx-auto sm:mx-0" />
          <div className="mt-4 flex items-center gap-3">
            <Crown className="h-7 w-7 text-[#EBD191] shrink-0" aria-hidden="true" />
            <h1 className="font-fantasy text-3xl sm:text-4xl font-bold text-[#FFF8E8] text-shadow-realm">
              Premium
            </h1>
          </div>
          <p className="mt-2 font-display text-base sm:text-lg text-[#E6D6BC]">
            {PRICE} for {PREMIUM_DAYS} days. Pay once and renew when you like; nothing charges automatically.
          </p>
        </MidnightPanel>

        <ParchmentSheet ornate className="p-6 sm:p-8 space-y-5 font-sans text-sm sm:text-base text-[#2E221A]">
          <ul className="space-y-2">
            {PERKS.map((perk) => (
              <li key={perk} className="flex gap-2">
                <Crown className="mt-0.5 h-4 w-4 shrink-0 text-[#B69A62]" aria-hidden="true" />
                {perk}
              </li>
            ))}
          </ul>

          {isPremium && premiumUntil && (
            <p className="font-semibold text-[#172B27]">
              Premium is active until {new Date(premiumUntil).toLocaleDateString()}. Buying again adds{' '}
              {PREMIUM_DAYS} more days.
            </p>
          )}

          {loaded && !userId ? (
            <Link
              href="/account"
              className="inline-flex rounded-full bg-[#713D46] px-5 py-2.5 font-semibold text-[#FFF8E8]"
            >
              Sign in to get premium
            </Link>
          ) : (
            <button
              type="button"
              onClick={buy}
              disabled={busy || !loaded}
              className="rounded-full bg-[#713D46] px-5 py-2.5 font-semibold text-[#FFF8E8] disabled:opacity-60"
            >
              {isPremium ? `Add ${PREMIUM_DAYS} days · ${PRICE}` : `Get premium · ${PRICE}`}
            </button>
          )}

          {message && (
            <p role="status" className="text-[#5F4D3E]">
              {message}
            </p>
          )}

          <p className="text-xs text-[#5F4D3E]">
            Payments are processed by Bank of Maldives (BML Connect). We never see your card details.
          </p>
        </ParchmentSheet>
      </div>
    </PageTurnShell>
  );
}
