'use client';

import { useEffect, useRef } from 'react';
import Script from 'next/script';
import { ADSENSE_CLIENT, ADSENSE_SLOT } from '@/lib/env';
import { usePremium } from '@/lib/premium';

declare global {
  interface Window {
    adsbygoogle?: unknown[];
  }
}

export function AdSlot({ className = '' }: { className?: string }) {
  const { isPremium, loaded } = usePremium();
  const pushed = useRef(false);
  const show = Boolean(ADSENSE_CLIENT && ADSENSE_SLOT) && loaded && !isPremium;

  useEffect(() => {
    if (!show || pushed.current) return;
    pushed.current = true;
    (window.adsbygoogle = window.adsbygoogle ?? []).push({});
  }, [show]);

  if (!show) return null;

  return (
    <aside aria-label="Advertisement" className={className}>
      <Script
        id="adsbygoogle"
        async
        strategy="afterInteractive"
        crossOrigin="anonymous"
        src={`https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${ADSENSE_CLIENT}`}
      />
      <ins
        className="adsbygoogle block"
        data-ad-client={ADSENSE_CLIENT}
        data-ad-slot={ADSENSE_SLOT}
        data-ad-format="auto"
        data-full-width-responsive="true"
      />
    </aside>
  );
}
