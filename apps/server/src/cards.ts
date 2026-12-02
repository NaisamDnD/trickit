import { readFileSync } from 'node:fs';
import { z } from 'zod';
import type { CardAsset } from '@lick-it/shared';
import { resolveCardManifestPath } from './config.js';

const cardAssetSchema = z.object({
  id: z.string().trim().min(1),
  filename: z.string().trim().min(1),
  optimizedUrl: z.string().trim().min(1),
  thumbnailUrl: z.string().trim().min(1),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  sha256: z.string().trim().min(1).optional(),
});

const cardManifestSchema = z.object({
  version: z.number().int().positive(),
  generatedAt: z.string().optional(),
  totalCards: z.number().int().positive(),
  cards: z.array(cardAssetSchema).min(1),
});

/**
 * Loads and validates all card assets from assets/cards/manifest.json.
 */
export function loadCardDeck(manifestPath?: string): CardAsset[] {
  const resolvedPath = resolveCardManifestPath(manifestPath);
  const raw = readFileSync(resolvedPath, 'utf8');
  const parsedJson: unknown = JSON.parse(raw);
  const manifest = cardManifestSchema.parse(parsedJson);

  if (manifest.cards.length !== manifest.totalCards) {
    throw new Error(
      `Card manifest mismatch at ${resolvedPath}: expected ${manifest.totalCards} cards, found ${manifest.cards.length}.`,
    );
  }

  const seenIds = new Set<string>();
  const cards: CardAsset[] = [];

  for (const card of manifest.cards) {
    if (seenIds.has(card.id)) {
      throw new Error(`Duplicate card id "${card.id}" found in manifest at ${resolvedPath}.`);
    }
    seenIds.add(card.id);
    cards.push({
      id: card.id,
      filename: card.filename,
      optimizedUrl: card.optimizedUrl,
      thumbnailUrl: card.thumbnailUrl,
      width: card.width,
      height: card.height,
      ...(card.sha256 ? { sha256: card.sha256 } : {}),
    });
  }

  return cards;
}
