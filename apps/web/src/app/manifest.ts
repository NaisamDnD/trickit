import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'LICK IT',
    short_name: 'LICK IT',
    description:
      'Step into an enchanted storybook world for 3–12 players. Whisper clever clues, weave illustrated illusions from 250 hand-painted cards, and uncover the Storyteller’s secret online.',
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
