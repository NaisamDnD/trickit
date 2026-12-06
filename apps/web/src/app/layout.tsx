import type { Metadata, Viewport } from 'next';
import Link from 'next/link';
import localFont from 'next/font/local';
import { MAX_PLAYERS, MIN_PLAYERS } from '@trickit/shared';
import { CARD_COUNT } from '@/lib/deck';
import './globals.css';
import { SITE_URL } from '@/lib/env';
import { Providers } from './providers';
import { Navbar } from '@/components/Navbar';
import { Analytics } from '@vercel/analytics/next';

// Self-hosted Google Fonts (OFL, latin subset, variable weight): next/font/google downloads at build time and
// intermittently fails in CI.
const cinzel = localFont({
  src: './fonts/cinzel-latin.woff2',
  weight: '500 700',
  variable: '--font-fantasy',
  display: 'swap',
});

const fraunces = localFont({
  src: [
    { path: './fonts/fraunces-latin.woff2', weight: '400 700', style: 'normal' },
    { path: './fonts/fraunces-italic-latin.woff2', weight: '400 700', style: 'italic' },
  ],
  variable: '--font-display',
  display: 'swap',
});

const manrope = localFont({
  src: './fonts/manrope-latin.woff2',
  weight: '400 700',
  variable: '--font-sans',
  display: 'swap',
});

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: 'Trick It — Realm of Whispered Tales',
    template: '%s | Trick It',
  },
  description:
    `Step into an enchanted storybook world for ${MIN_PLAYERS}–${MAX_PLAYERS} players. Whisper clever clues, weave illustrated illusions from ${CARD_COUNT} hand-painted cards, and uncover the Storyteller’s secret online.`,
  icons: {
    icon: [
      { url: '/favicon.svg', type: 'image/svg+xml' },
      { url: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
    ],
    apple: [{ url: '/icons/apple-touch-icon.png', sizes: '180x180', type: 'image/png' }],
  },
  appleWebApp: {
    capable: true,
    title: 'Trick It',
    statusBarStyle: 'black-translucent',
  },
  openGraph: {
    title: 'Trick It — Realm of Whispered Tales',
    description:
      `Play Trick It online with friends. ${CARD_COUNT} hand-illustrated fairytale cards, ${MIN_PLAYERS}–${MAX_PLAYERS} players, real-time multiplayer.`,
    images: [
      {
        url: '/og-image.png',
        width: 1200,
        height: 630,
        alt: 'Trick It — Realm of Whispered Tales',
      },
    ],
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Trick It — Realm of Whispered Tales',
    description:
      `Play Trick It online with friends. ${CARD_COUNT} hand-illustrated fairytale cards, ${MIN_PLAYERS}–${MAX_PLAYERS} players, real-time multiplayer.`,
    images: ['/og-image.png'],
  },
};

export const viewport: Viewport = {
  themeColor: '#0D1B18',
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${cinzel.variable} ${fraunces.variable} ${manrope.variable}`}
    >
      <body className="antialiased min-h-viewport flex flex-col bg-[#0D1B18] text-[#F0E5CF]">
        <Providers>
          <Navbar />
          <main className="flex-1 flex flex-col">{children}</main>
          <footer className="relative z-10 border-t border-[#D4BA82]/20 bg-[#0A1513]/92 px-safe-inset">
            <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-4 text-xs text-[#D8C5A5] sm:px-6 lg:px-8">
              <span className="font-fantasy tracking-[0.14em] uppercase text-[#EBD191]">
                Trick It · Realm of Whispered Tales
              </span>
              <nav aria-label="Footer" className="flex items-center gap-4">
                <Link
                  href="/rooms"
                  className="hover:text-[#FFF8E8] transition-colors underline-offset-4 hover:underline"
                >
                  Public Rooms
                </Link>
                <Link
                  href="/settings"
                  className="hover:text-[#FFF8E8] transition-colors underline-offset-4 hover:underline"
                >
                  Settings
                </Link>
                <Link
                  href="/privacy"
                  className="hover:text-[#FFF8E8] transition-colors underline-offset-4 hover:underline"
                >
                  Privacy
                </Link>
              </nav>
            </div>
          </footer>
        </Providers>
        {/* The analytics script is only served on Vercel deployments. */}
        {process.env.VERCEL && <Analytics />}
      </body>
    </html>
  );
}
