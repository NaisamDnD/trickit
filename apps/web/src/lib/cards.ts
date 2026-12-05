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
export const CARD_THUMBNAIL_WIDTH = 320;
export const CARD_THUMBNAIL_HEIGHT = 480;

const LOCAL_CARD_BASE_PATH = '/cards';

let manifestPromise: Promise<Map<string, CardUrlEntry>> | null = null;
let cachedMap: Map<string, CardUrlEntry> | null = null;
let forceLocalFallback = false;
const preloadedUrls = new Set<string>();

/**
 * Returns the configured card asset base URL.
 * When NEXT_PUBLIC_CARD_BASE_URL is set (e.g.
 * https://<project>.supabase.co/storage/v1/object/public/cards), trailing
 * slashes are stripped and card URLs resolve against that base.
 * When unset—or after a remote manifest failure (L8)—defaults to `/cards`.
 */
export function getCardBaseUrl(): string {
  if (forceLocalFallback) return LOCAL_CARD_BASE_PATH;
  const configured = process.env.NEXT_PUBLIC_CARD_BASE_URL?.trim();
  if (!configured) return LOCAL_CARD_BASE_PATH;
  return configured.replace(/\/+$/, '');
}

/**
 * Resolves a card asset path (e.g. `/cards/optimized/card_001.webp` or
 * `thumbnails/card_001.webp`) against the configured card base URL.
 * Absolute http(s) URLs are returned unchanged unless forced to local fallback.
 */
export function resolveCardAssetUrl(assetPath: string, useLocal = false): string {
  const localOnly = useLocal || forceLocalFallback;
  if (/^https?:\/\//i.test(assetPath)) {
    if (!localOnly) return assetPath;
    // Strip remote host/prefix to recover the local /cards relative path when falling back.
    const match = assetPath.match(/\/((?:optimized|thumbnails)\/[^?#]+)$/i);
    if (match) {
      return `${LOCAL_CARD_BASE_PATH}/${match[1]}`;
    }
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

  const base = localOnly ? LOCAL_CARD_BASE_PATH : getCardBaseUrl();
  return relative ? `${base}/${relative}` : base;
}

function withVersion(url: string, version: string): string {
  return url.includes('?') ? url : `${url}?v=${version}`;
}

interface ManifestFetchResult {
  manifest: CardManifest;
  usedLocalFallback: boolean;
}

async function fetchManifestData(): Promise<ManifestFetchResult> {
  const primaryUrl = withVersion(resolveCardAssetUrl('manifest.json'), CARD_DECK_VERSION);
  const localUrl = withVersion(`${LOCAL_CARD_BASE_PATH}/manifest.json`, CARD_DECK_VERSION);
  const isRemotePrimary = primaryUrl !== localUrl;

  try {
    const res = await fetch(primaryUrl);
    if (res.ok) {
      return { manifest: (await res.json()) as CardManifest, usedLocalFallback: forceLocalFallback };
    }
    if (!isRemotePrimary) {
      throw new Error(`Failed to load card manifest (${res.status})`);
    }
  } catch (err) {
    if (!isRemotePrimary) {
      throw err;
    }
  }

  // Remote manifest failed: pin all subsequent card URLs to local /cards assets (L8).
  forceLocalFallback = true;
  const fallbackRes = await fetch(localUrl);
  if (!fallbackRes.ok) {
    throw new Error(`Failed to load card manifest (${fallbackRes.status})`);
  }
  return { manifest: (await fallbackRes.json()) as CardManifest, usedLocalFallback: true };
}

export async function loadCardManifest(): Promise<Map<string, CardUrlEntry>> {
  if (cachedMap) return cachedMap;
  if (!manifestPromise) {
    manifestPromise = fetchManifestData()
      .then(({ manifest, usedLocalFallback }) => {
        const map = new Map<string, CardUrlEntry>();
        for (const card of manifest.cards) {
          const v = card.sha256 ? card.sha256.slice(0, 8) : CARD_DECK_VERSION;
          map.set(card.id, {
            optimizedUrl: withVersion(resolveCardAssetUrl(card.optimizedUrl, usedLocalFallback), v),
            thumbnailUrl: withVersion(resolveCardAssetUrl(card.thumbnailUrl, usedLocalFallback), v),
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
 * Returns whether remote card fetches have fallen back to local `/cards` URLs.
 */
export function isUsingLocalCardFallback(): boolean {
  return forceLocalFallback;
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
 * Helper for thumbnail-sized showcase/gallery artwork using the canonical cards pipeline.
 */
export function getCardThumbnailUrl(cardId: string): string {
  return getCardUrls(cardId).thumbnailUrl;
}

/** Test-only reset for module-level manifest cache and fallback flag. */
export function __resetCardManifestForTests(): void {
  manifestPromise = null;
  cachedMap = null;
  forceLocalFallback = false;
  preloadedUrls.clear();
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
