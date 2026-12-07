import { existsSync, readFileSync } from 'node:fs';
import { isAbsolute } from 'node:path';
import { z } from 'zod';
import type { CardAsset } from '@trickit/shared';
import { resolveCardDescriptionsPath, resolveCardManifestPath } from './config.js';

export interface CardDescription {
  description: string;
  mood: string;
  keywords: string[];
  themes: string[];
}

export type CardDescriptionsCatalog = Readonly<Record<string, CardDescription>>;

const cardAssetSchema = z.object({
  id: z.string().trim().min(1),
  filename: z.string().trim().min(1),
  optimizedUrl: z.string().trim().min(1),
  mediumUrl: z.string().trim().min(1),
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

const cardDescriptionSchema = z.object({
  description: z.string().trim().min(1),
  mood: z.string().trim().min(1),
  keywords: z.array(z.string().trim().min(1)),
  themes: z.array(z.string().trim().min(1)),
});

const cardDescriptionsFileSchema = z.object({
  version: z.number().int().positive(),
  generatedAt: z.string().optional(),
  cards: z.record(z.string().trim().min(1), cardDescriptionSchema),
});

export function loadCardDeck(manifestPath?: string): CardAsset[] {
  const resolvedPath =
    manifestPath && isAbsolute(manifestPath)
      ? manifestPath
      : resolveCardManifestPath(manifestPath);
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
      mediumUrl: card.mediumUrl,
      thumbnailUrl: card.thumbnailUrl,
      width: card.width,
      height: card.height,
      ...(card.sha256 ? { sha256: card.sha256 } : {}),
    });
  }

  return cards;
}

/**
 * Loads optional card descriptions from descriptions.json alongside the card manifest.
 * Returns null if the file does not exist or cannot be parsed so bots fall back gracefully.
 */
export function loadCardDescriptions(
  manifestPath?: string,
  descriptionsPath?: string,
): CardDescriptionsCatalog | null {
  const resolvedPath =
    descriptionsPath && isAbsolute(descriptionsPath)
      ? descriptionsPath
      : resolveCardDescriptionsPath(manifestPath, descriptionsPath);
  if (!existsSync(resolvedPath)) {
    return null;
  }

  try {
    const raw = readFileSync(resolvedPath, 'utf8');
    const parsedJson: unknown = JSON.parse(raw);
    const catalog = cardDescriptionsFileSchema.parse(parsedJson);

    const entries = Object.entries(catalog.cards);
    if (entries.length === 0) {
      return null;
    }

    const normalized: Record<string, CardDescription> = Object.create(null) as Record<
      string,
      CardDescription
    >;
    for (const [cardId, entry] of entries) {
      normalized[cardId] = {
        description: entry.description,
        mood: entry.mood,
        keywords: [...entry.keywords],
        themes: [...entry.themes],
      };
    }
    return normalized;
  } catch (err) {
    console.warn(
      `[cards] Failed to load card descriptions from ${resolvedPath}; bots will fall back to random play.`,
      err instanceof Error ? err.message : err,
    );
    return null;
  }
}
