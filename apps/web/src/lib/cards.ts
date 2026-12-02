'use client';

import type { CardAsset } from '@lick-it/shared';

interface CardManifest {
  version: number;
  generatedAt: string;
  totalCards: number;
  cards: CardAsset[];
}

export interface CardUrlEntry {
  optimizedUrl: string;
  thumbnailUrl: string;
  width: number;
  height: number;
}

let manifestPromise: Promise<Map<string, CardUrlEntry>> | null = null;
let cachedMap: Map<string, CardUrlEntry> | null = null;
const preloadedUrls = new Set<string>();

export async function loadCardManifest(): Promise<Map<string, CardUrlEntry>> {
  if (cachedMap) return cachedMap;
  if (!manifestPromise) {
    manifestPromise = fetch('/cards/manifest.json')
      .then(async (res) => {
        if (!res.ok) throw new Error(`Failed to load card manifest (${res.status})`);
        const data = (await res.json()) as CardManifest;
        const map = new Map<string, CardUrlEntry>();
        for (const card of data.cards) {
          map.set(card.id, {
            optimizedUrl: card.optimizedUrl,
            thumbnailUrl: card.thumbnailUrl,
            width: card.width,
            height: card.height,
          });
        }
        cachedMap = map;
        return map;
      })
      .catch((err) => {
        manifestPromise = null;
        throw err;
      });
  }
  return manifestPromise;
}

/**
 * Synchronous URL resolver with deterministic fallback matching the canonical card pipeline.
 */
export function getCardUrls(cardId: string): CardUrlEntry {
  const fromCache = cachedMap?.get(cardId);
  if (fromCache) return fromCache;

  const safeId = cardId.replace(/[^a-zA-Z0-9_-]/g, '');
  return {
    optimizedUrl: `/cards/optimized/${safeId}.webp`,
    thumbnailUrl: `/cards/thumbnails/${safeId}.webp`,
    width: 800,
    height: 1200,
  };
}

/**
 * Preload a list of card images into the browser cache.
 */
export function preloadCards(
  cardIds: string[],
  variant: 'optimized' | 'thumbnail' = 'optimized',
): void {
  if (typeof window === 'undefined' || cardIds.length === 0) return;

  for (const id of cardIds) {
    const entry = getCardUrls(id);
    const url = variant === 'thumbnail' ? entry.thumbnailUrl : entry.optimizedUrl;
    if (preloadedUrls.has(url)) continue;
    preloadedUrls.add(url);
    const img = new window.Image();
    img.decoding = 'async';
    img.src = url;
  }
}
