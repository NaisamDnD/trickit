import type { Metadata, Viewport } from 'next';
import { Fraunces, Cormorant_Garamond, Manrope } from 'next/font/google';
import './globals.css';
import { GameProvider } from '@/lib/game-store';
import { Navbar } from '@/components/Navbar';

const fraunces = Fraunces({
  subsets: ['latin'],
  weight: ['600', '700', '800'],
  style: ['normal', 'italic'],
  variable: '--font-display',
  display: 'swap',
});

const cormorantGaramond = Cormorant_Garamond({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  style: ['normal', 'italic'],
  variable: '--font-literary',
  display: 'swap',
});

const manrope = Manrope({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-sans',
  display: 'swap',
});

export const metadata: Metadata = {
  title: {
    default: 'LICK IT — Enchanted Storybook Card Game',
    template: '%s | LICK IT',
  },
  description:
    'An illustrated multiplayer storytelling party game for 3–12 players. Give clever clues, weave decoys, and uncover the Storyteller’s enchanted card online.',
  icons: {
    icon: '/favicon.svg',
    apple: '/brand/app-icon.svg',
  },
  openGraph: {
    title: 'LICK IT — Enchanted Storybook Card Game',
    description:
      'Play LICK IT online with friends! 150 hand-illustrated cards, 3–12 players, real-time multiplayer.',
    images: [{ url: '/brand/og-image.svg', width: 1200, height: 630, alt: 'LICK IT' }],
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'LICK IT — Enchanted Storybook Card Game',
    description:
      'Play LICK IT online with friends! 150 hand-illustrated cards, 3–12 players, real-time multiplayer.',
    images: ['/brand/og-image.svg'],
  },
};

export const viewport: Viewport = {
  themeColor: '#172B27',
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${fraunces.variable} ${cormorantGaramond.variable} ${manrope.variable}`}
    >
      <body className="antialiased min-h-dvh flex flex-col bg-[#172B27] text-[#342820]">
        <GameProvider>
          <Navbar />
          <main className="flex-1 flex flex-col">{children}</main>
        </GameProvider>
      </body>
    </html>
  );
}
