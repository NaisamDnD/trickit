import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  __resetCardManifestForTests,
  getCardBaseUrl,
  getCardThumbnailUrl,
  getCardUrls,
  isUsingLocalCardFallback,
  loadCardManifest,
} from './cards';
import { CARD_COUNT } from './deck';

const SAMPLE_MANIFEST = {
  version: 3,
  generatedAt: '2026-01-01T00:00:00.000Z',
  totalCards: 2,
  cards: [
    {
      id: 'card_001',
      optimizedUrl: '/cards/optimized/card_001.webp',
      thumbnailUrl: '/cards/thumbnails/card_001.webp',
      width: 800,
      height: 1200,
      sha256: 'abcdef1234567890',
    },
    {
      id: 'card_002',
      optimizedUrl: 'https://cdn.example.com/cards/optimized/card_002.webp',
      thumbnailUrl: 'https://cdn.example.com/cards/thumbnails/card_002.webp',
      width: 800,
      height: 1200,
      sha256: '1234567890abcdef',
    },
  ],
};

describe('cards manifest loader & L8 local fallback', () => {
  const originalBase = process.env.NEXT_PUBLIC_CARD_BASE_URL;

  beforeEach(() => {
    __resetCardManifestForTests();
  });

  afterEach(() => {
    __resetCardManifestForTests();
    vi.unstubAllGlobals();
    if (originalBase === undefined) {
      delete process.env.NEXT_PUBLIC_CARD_BASE_URL;
    } else {
      process.env.NEXT_PUBLIC_CARD_BASE_URL = originalBase;
    }
  });

  it('uses local /cards URLs for all cards when the remote manifest fails (L8)', async () => {
    process.env.NEXT_PUBLIC_CARD_BASE_URL = 'https://cdn.example.com/cards';

    const fetchMock = vi.fn(async (url: string) => {
      if (url.startsWith('https://cdn.example.com/')) {
        return { ok: false, status: 503 } as Response;
      }
      if (url.startsWith('/cards/manifest.json')) {
        return {
          ok: true,
          status: 200,
          json: async () => SAMPLE_MANIFEST,
        } as Response;
      }
      throw new Error(`Unexpected fetch URL: ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    const map = await loadCardManifest();

    expect(isUsingLocalCardFallback()).toBe(true);
    expect(getCardBaseUrl()).toBe('/cards');

    const card1 = map.get('card_001');
    expect(card1?.optimizedUrl).toBe('/cards/optimized/card_001.webp?v=abcdef12');
    expect(card1?.thumbnailUrl).toBe('/cards/thumbnails/card_001.webp?v=abcdef12');

    // Even absolute remote entries in a manifest resolve locally under fallback
    const card2 = map.get('card_002');
    expect(card2?.optimizedUrl).toBe('/cards/optimized/card_002.webp?v=12345678');
    expect(card2?.thumbnailUrl).toBe('/cards/thumbnails/card_002.webp?v=12345678');

    // Uncached cards requested synchronously also resolve locally
    const uncached = getCardUrls('card_099');
    expect(uncached.optimizedUrl).toMatch(/^\/cards\/optimized\/card_099\.webp\?v=/);
    expect(uncached.thumbnailUrl).toMatch(/^\/cards\/thumbnails\/card_099\.webp\?v=/);
    expect(getCardThumbnailUrl('card_099')).toBe(uncached.thumbnailUrl);
  });

  it('pins to local URLs even when remote manifest throws a network error', async () => {
    process.env.NEXT_PUBLIC_CARD_BASE_URL = 'https://offline-cdn.example.com/cards';

    const fetchMock = vi.fn(async (url: string) => {
      if (url.startsWith('https://offline-cdn.example.com/')) {
        throw new TypeError('Failed to fetch');
      }
      return { ok: false, status: 500 } as Response;
    });
    vi.stubGlobal('fetch', fetchMock);

    await expect(loadCardManifest()).rejects.toThrow(/Failed to load card manifest/);
    expect(isUsingLocalCardFallback()).toBe(true);
    expect(getCardUrls('card_007').thumbnailUrl).toMatch(/^\/cards\/thumbnails\/card_007\.webp\?v=/);
  });

  it('memoizes loadCardManifest so repeated/concurrent calls fetch once (F10)', async () => {
    delete process.env.NEXT_PUBLIC_CARD_BASE_URL;

    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => SAMPLE_MANIFEST,
    })) as unknown as typeof fetch;
    vi.stubGlobal('fetch', fetchMock);

    const [m1, m2] = await Promise.all([loadCardManifest(), loadCardManifest()]);
    const m3 = await loadCardManifest();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(m1).toBe(m2);
    expect(m2).toBe(m3);
  });
});

describe('CARD_COUNT', () => {
  it('matches the shipped card manifest', () => {
    const manifest = JSON.parse(
      readFileSync(new URL('../../public/cards/manifest.json', import.meta.url), 'utf8'),
    ) as { totalCards: number };
    expect(CARD_COUNT).toBe(manifest.totalCards);
  });
});
