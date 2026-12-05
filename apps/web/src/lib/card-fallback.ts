'use client';

import { CARD_DECK_VERSION, getCardUrls } from './cards';

const LOCAL_CARD_BASE_PATH = '/cards';

export function sanitizeCardId(cardId: string): string {
  return cardId.replace(/[^a-zA-Z0-9_-]/g, '');
}

/**
 * Deterministic local `/cards/...` fallback URL for when a remote CDN/storage
 * image fails to load (L8).
 */
export function getLocalCardFallbackUrl(
  cardId: string,
  variant: 'optimized' | 'thumbnail' = 'optimized',
): string {
  const safeId = sanitizeCardId(cardId);
  const folder = variant === 'thumbnail' ? 'thumbnails' : 'optimized';
  return `${LOCAL_CARD_BASE_PATH}/${folder}/${safeId}.webp?v=${CARD_DECK_VERSION}`;
}

export interface CardImageSources {
  thumbnailUrl: string;
  optimizedUrl: string;
  srcSet: string;
  localThumbnailUrl: string;
  localOptimizedUrl: string;
  localSrcSet: string;
  hasDistinctLocalFallback: boolean;
}

/**
 * Builds responsive thumbnail/optimized sources and their local `/cards/...`
 * fallback equivalents for a card face.
 */
export function getCardImageSources(cardId: string): CardImageSources {
  const urls = getCardUrls(cardId);
  const localThumbnailUrl = getLocalCardFallbackUrl(cardId, 'thumbnail');
  const localOptimizedUrl = getLocalCardFallbackUrl(cardId, 'optimized');

  const srcSet = `${urls.thumbnailUrl} 320w, ${urls.optimizedUrl} 800w`;
  const localSrcSet = `${localThumbnailUrl} 320w, ${localOptimizedUrl} 800w`;
  const hasDistinctLocalFallback =
    urls.thumbnailUrl !== localThumbnailUrl || urls.optimizedUrl !== localOptimizedUrl;

  return {
    thumbnailUrl: urls.thumbnailUrl,
    optimizedUrl: urls.optimizedUrl,
    srcSet,
    localThumbnailUrl,
    localOptimizedUrl,
    localSrcSet,
    hasDistinctLocalFallback,
  };
}
