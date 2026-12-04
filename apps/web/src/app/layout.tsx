import type { Metadata, Viewport } from 'next';
import { Cinzel, Fraunces, Manrope } from 'next/font/google';
import './globals.css';
import { GameProvider } from '@/lib/game-store';
import { Navbar } from '@/components/Navbar';

const cinzel = Cinzel({
  subsets: ['latin'],
  weight: ['500', '600', '700'],
  variable: '--font-fantasy',
  display: 'swap',
});

const fraunces = Fraunces({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  style: ['normal', 'italic'],
  variable: '--font-display',
  display: 'swap',
});

const manrope = Manrope({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-sans',
  display: 'swap',
});

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL ?? 'https://lick-it.vercel.app'),
  title: {
    default: 'LICK IT — Realm of Whispered Tales',
    template: '%s | LICK IT',
  },
  description:
    'Step into an enchanted storybook world for 3–12 players. Whisper clever clues, weave illustrated illusions from 250 hand-painted cards, and uncover the Storyteller’s secret online.',
  icons: {
    icon: '/favicon.svg',
    apple: '/brand/app-icon.svg',
  },
  openGraph: {
    title: 'LICK IT — Realm of Whispered Tales',
    description:
      'Play LICK IT online with friends! 250 hand-illustrated fairytale cards, 3–12 players, real-time multiplayer.',
    images: [{ url: '/assets/backgrounds/hero-enchanted-kingdom.webp', width: 1920, height: 1080, alt: 'LICK IT — Realm of Whispered Tales' }],
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'LICK IT — Realm of Whispered Tales',
    description:
      'Play LICK IT online with friends! 250 hand-illustrated fairytale cards, 3–12 players, real-time multiplayer.',
    images: ['/assets/backgrounds/hero-enchanted-kingdom.webp'],
  },
};

export const viewport: Viewport = {
  themeColor: '#131E26',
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
      className={`${cinzel.variable} ${fraunces.variable} ${manrope.variable}`}
    >
      <body className="antialiased min-h-dvh flex flex-col bg-[#0D1B18] text-[#F0E5CF]">
        <GameProvider>
          <Navbar />
          <main className="flex-1 flex flex-col">{children}</main>
        </GameProvider>
      </body>
    </html>
  );
}
