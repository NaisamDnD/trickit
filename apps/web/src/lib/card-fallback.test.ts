import { afterEach, describe, expect, it } from 'vitest';
import { getCardImageSources, getLocalCardFallbackUrl } from './card-fallback';

describe('card-fallback helpers', () => {
  const originalBase = process.env.NEXT_PUBLIC_CARD_BASE_URL;

  afterEach(() => {
    if (originalBase === undefined) {
      delete process.env.NEXT_PUBLIC_CARD_BASE_URL;
    } else {
      process.env.NEXT_PUBLIC_CARD_BASE_URL = originalBase;
    }
  });

  it('builds sanitized deterministic local fallback URLs', () => {
    expect(getLocalCardFallbackUrl('card_042', 'thumbnail')).toMatch(
      /^\/cards\/thumbnails\/card_042\.webp\?v=/,
    );
    expect(getLocalCardFallbackUrl('../card_042?bad', 'optimized')).toMatch(
      /^\/cards\/optimized\/card_042bad\.webp\?v=/,
    );
  });

  it('produces 320w/800w srcSet and distinct local fallback when remote CDN base is set', () => {
    process.env.NEXT_PUBLIC_CARD_BASE_URL = 'https://cdn.example.com/cards/';
    const sources = getCardImageSources('card_007');

    expect(sources.thumbnailUrl).toMatch(
      /^https:\/\/cdn\.example\.com\/cards\/thumbnails\/card_007\.webp\?v=/,
    );
    expect(sources.optimizedUrl).toMatch(
      /^https:\/\/cdn\.example\.com\/cards\/optimized\/card_007\.webp\?v=/,
    );
    expect(sources.srcSet).toBe(`${sources.thumbnailUrl} 320w, ${sources.optimizedUrl} 800w`);
    expect(sources.hasDistinctLocalFallback).toBe(true);
    expect(sources.localThumbnailUrl).toMatch(/^\/cards\/thumbnails\/card_007\.webp\?v=/);
    expect(sources.localOptimizedUrl).toMatch(/^\/cards\/optimized\/card_007\.webp\?v=/);
    expect(sources.localSrcSet).toBe(
      `${sources.localThumbnailUrl} 320w, ${sources.localOptimizedUrl} 800w`,
    );
  });

  it('marks hasDistinctLocalFallback false when already serving from local /cards', () => {
    delete process.env.NEXT_PUBLIC_CARD_BASE_URL;
    const sources = getCardImageSources('card_007');
    expect(sources.hasDistinctLocalFallback).toBe(false);
  });
});
