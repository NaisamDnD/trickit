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

export const CARD_DECK_VERSION = 'v3';

const LOCAL_CARD_BASE_PATH = '/cards';

let manifestPromise: Promise<Map<string, CardUrlEntry>> | null = null;
let cachedMap: Map<string, CardUrlEntry> | null = null;
const preloadedUrls = new Set<string>();

/**
 * Returns the configured card asset base URL.
 * When NEXT_PUBLIC_CARD_BASE_URL is set (e.g.
 * https://<project>.supabase.co/storage/v1/object/public/cards), trailing
 * slashes are stripped and card URLs resolve against that base.
 * When unset, defaults to the local `/cards` public directory.
 */
export function getCardBaseUrl(): string {
  const configured = process.env.NEXT_PUBLIC_CARD_BASE_URL?.trim();
  if (!configured) return LOCAL_CARD_BASE_PATH;
  return configured.replace(/\/+$/, '');
}

/**
 * Resolves a card asset path (e.g. `/cards/optimized/card_001.webp` or
 * `thumbnails/card_001.webp`) against the configured card base URL.
 * Absolute http(s) URLs are returned unchanged.
 */
export function resolveCardAssetUrl(assetPath: string): string {
  if (/^https?:\/\//i.test(assetPath)) {
    return assetPath;
  }

  let relative = assetPath;
  if (relative.startsWith(`${LOCAL_CARD_BASE_PATH}/`)) {
    relative = relative.slice(LOCAL_CARD_BASE_PATH.length + 1);
  } else if (relative === LOCAL_CARD_BASE_PATH) {
    relative = '';
  } else {
    relative = relative.replace(/^\/+/, '');
  }

  const base = getCardBaseUrl();
  return relative ? `${base}/${relative}` : base;
}

function withVersion(url: string, version: string): string {
  return url.includes('?') ? url : `${url}?v=${version}`;
}

async function fetchManifestData(): Promise<CardManifest> {
  const primaryUrl = withVersion(resolveCardAssetUrl('manifest.json'), CARD_DECK_VERSION);
  const localUrl = withVersion(`${LOCAL_CARD_BASE_PATH}/manifest.json`, CARD_DECK_VERSION);

  try {
    const res = await fetch(primaryUrl);
    if (res.ok) {
      return (await res.json()) as CardManifest;
    }
    if (primaryUrl === localUrl) {
      throw new Error(`Failed to load card manifest (${res.status})`);
    }
  } catch (err) {
    if (primaryUrl === localUrl) {
      throw err;
    }
  }

  // Fallback to local /cards/manifest.json if the remote base does not serve it
  const fallbackRes = await fetch(localUrl);
  if (!fallbackRes.ok) {
    throw new Error(`Failed to load card manifest (${fallbackRes.status})`);
  }
  return (await fallbackRes.json()) as CardManifest;
}

export async function loadCardManifest(): Promise<Map<string, CardUrlEntry>> {
  if (cachedMap) return cachedMap;
  if (!manifestPromise) {
    manifestPromise = fetchManifestData()
      .then((data) => {
        const map = new Map<string, CardUrlEntry>();
        for (const card of data.cards) {
          const v = card.sha256 ? card.sha256.slice(0, 8) : CARD_DECK_VERSION;
          map.set(card.id, {
            optimizedUrl: withVersion(resolveCardAssetUrl(card.optimizedUrl), v),
            thumbnailUrl: withVersion(resolveCardAssetUrl(card.thumbnailUrl), v),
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
    optimizedUrl: withVersion(resolveCardAssetUrl(`optimized/${safeId}.webp`), CARD_DECK_VERSION),
    thumbnailUrl: withVersion(resolveCardAssetUrl(`thumbnails/${safeId}.webp`), CARD_DECK_VERSION),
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
