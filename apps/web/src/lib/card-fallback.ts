import { CARD_DECK_VERSION, getCardUrls } from './cards';

const LOCAL_CARD_BASE_PATH = '/cards';

export type CardImageVariant = 'thumbnail' | 'medium' | 'optimized';

const VARIANT_FOLDERS: Record<CardImageVariant, string> = {
  thumbnail: 'thumbnails',
  medium: 'medium',
  optimized: 'optimized',
};

export function sanitizeCardId(cardId: string): string {
  return cardId.replace(/[^a-zA-Z0-9_-]/g, '');
}

/**
 * Deterministic local `/cards/...` fallback URL for when a remote CDN/storage
 * image fails to load (L8).
 */
export function getLocalCardFallbackUrl(
  cardId: string,
  variant: CardImageVariant = 'optimized',
): string {
  return `${LOCAL_CARD_BASE_PATH}/${VARIANT_FOLDERS[variant]}/${sanitizeCardId(cardId)}.webp?v=${CARD_DECK_VERSION}`;
}

export interface CardImageSources {
  thumbnailUrl: string;
  mediumUrl: string;
  optimizedUrl: string;
  localThumbnailUrl: string;
  localMediumUrl: string;
  localOptimizedUrl: string;
  hasDistinctLocalFallback: boolean;
}

export function getCardImageSources(cardId: string): CardImageSources {
  const urls = getCardUrls(cardId);
  const localThumbnailUrl = getLocalCardFallbackUrl(cardId, 'thumbnail');
  const localMediumUrl = getLocalCardFallbackUrl(cardId, 'medium');
  const localOptimizedUrl = getLocalCardFallbackUrl(cardId, 'optimized');

  return {
    thumbnailUrl: urls.thumbnailUrl,
    mediumUrl: urls.mediumUrl,
    optimizedUrl: urls.optimizedUrl,
    localThumbnailUrl,
    localMediumUrl,
    localOptimizedUrl,
    hasDistinctLocalFallback:
      urls.thumbnailUrl !== localThumbnailUrl ||
      urls.mediumUrl !== localMediumUrl ||
      urls.optimizedUrl !== localOptimizedUrl,
  };
}
