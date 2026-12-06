import type { MetadataRoute } from 'next';
import { MAX_PLAYERS, MIN_PLAYERS } from '@trickit/shared';
import { CARD_COUNT } from '@/lib/deck';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Trick It',
    short_name: 'Trick It',
    description:
      `Step into an enchanted storybook world for ${MIN_PLAYERS}–${MAX_PLAYERS} players. Whisper clever clues, weave illustrated illusions from ${CARD_COUNT} hand-painted cards, and uncover the Storyteller’s secret online.`,
    start_url: '/',
    display: 'standalone',
    background_color: '#0D1B18',
    theme_color: '#0D1B18',
    icons: [
      {
        src: '/icons/icon-192.png',
        sizes: '192x192',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/icons/icon-512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/icons/icon-512-maskable.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
    ],
  };
}
