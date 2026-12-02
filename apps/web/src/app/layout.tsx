import type { Metadata, Viewport } from 'next';
import { Fraunces, Plus_Jakarta_Sans, JetBrains_Mono } from 'next/font/google';
import './globals.css';
import { GameProvider } from '@/lib/game-store';
import { Navbar } from '@/components/Navbar';

const fraunces = Fraunces({
  subsets: ['latin'],
  weight: ['600', '700', '800'],
  style: ['normal', 'italic'],
  variable: '--font-fraunces',
  display: 'swap',
});

const plusJakarta = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-jakarta',
  display: 'swap',
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  weight: ['500', '700'],
  variable: '--font-jetbrains',
  display: 'swap',
});

export const metadata: Metadata = {
  title: {
    default: 'LICK IT — Whimsical Storytelling Card Game',
    template: '%s | LICK IT',
  },
  description:
    'A warm, illustrated multiplayer storytelling party game for 3–12 players. Give clever clues, bluff with decoys, and guess the Storyteller’s card online.',
  icons: {
    icon: '/favicon.svg',
    apple: '/brand/app-icon.svg',
  },
  openGraph: {
    title: 'LICK IT — Whimsical Storytelling Card Game',
    description:
      'Play LICK IT online with friends! 150 hand-illustrated cards, 3–12 players, real-time multiplayer.',
    images: [{ url: '/brand/og-image.svg', width: 1200, height: 630, alt: 'LICK IT' }],
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'LICK IT — Whimsical Storytelling Card Game',
    description:
      'Play LICK IT online with friends! 150 hand-illustrated cards, 3–12 players, real-time multiplayer.',
    images: ['/brand/og-image.svg'],
  },
};

export const viewport: Viewport = {
  themeColor: '#FBF7F0',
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
      className={`${fraunces.variable} ${plusJakarta.variable} ${jetbrainsMono.variable}`}
    >
      <body className="antialiased min-h-dvh flex flex-col bg-canvas text-ink">
        <GameProvider>
          <Navbar />
          <main className="flex-1 flex flex-col">{children}</main>
        </GameProvider>
      </body>
    </html>
  );
}
