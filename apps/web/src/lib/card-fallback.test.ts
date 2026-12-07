import { afterEach, describe, expect, it, vi } from 'vitest';

// Fresh modules per test: the card base URL is read when lib/env is imported.
async function importCardFallback(cardBaseUrl = '') {
  vi.resetModules();
  vi.stubEnv('NEXT_PUBLIC_CARD_BASE_URL', cardBaseUrl);
  return import('./card-fallback');
}

describe('card-fallback helpers', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('builds sanitized deterministic local fallback URLs', async () => {
    const { getLocalCardFallbackUrl } = await importCardFallback();
    expect(getLocalCardFallbackUrl('card_042', 'thumbnail')).toMatch(
      /^\/cards\/thumbnails\/card_042\.webp\?v=/,
    );
    expect(getLocalCardFallbackUrl('../card_042?bad', 'optimized')).toMatch(
      /^\/cards\/optimized\/card_042bad\.webp\?v=/,
    );
  });

  it('provides remote primary sources and distinct local fallback sources with responsive srcSets', async () => {
    const { getCardImageSources } = await importCardFallback('https://cdn.example.com/cards/');
    const sources = getCardImageSources('card_007');

    expect(sources.thumbnailUrl).toMatch(
      /^https:\/\/cdn\.example\.com\/cards\/thumbnails\/card_007\.webp\?v=/,
    );
    expect(sources.optimizedUrl).toMatch(
      /^https:\/\/cdn\.example\.com\/cards\/optimized\/card_007\.webp\?v=/,
    );
    expect(sources.srcSet).toContain(`${sources.thumbnailUrl} `);
    expect(sources.srcSet).toContain(`${sources.optimizedUrl} `);
    expect(sources.hasDistinctLocalFallback).toBe(true);
    expect(sources.localThumbnailUrl).toMatch(/^\/cards\/thumbnails\/card_007\.webp\?v=/);
    expect(sources.localOptimizedUrl).toMatch(/^\/cards\/optimized\/card_007\.webp\?v=/);
    expect(sources.localSrcSet).toContain(`${sources.localThumbnailUrl} `);
    expect(sources.localSrcSet).toContain(`${sources.localOptimizedUrl} `);
  });

  it('marks hasDistinctLocalFallback false when already serving from local /cards', async () => {
    const { getCardImageSources } = await importCardFallback();
    const sources = getCardImageSources('card_007');
    expect(sources.hasDistinctLocalFallback).toBe(false);
  });
});
