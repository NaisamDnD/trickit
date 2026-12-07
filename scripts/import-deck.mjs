#!/usr/bin/env node
// Adds one extra card deck (e.g. Claydreams) to the existing card catalog without touching the other decks.
// Usage: node scripts/import-deck.mjs <source-dir> <card-id-prefix>   e.g. node scripts/import-deck.mjs ./clay clay_
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TARGETS = [path.join(REPO_ROOT, 'assets', 'cards'), path.join(REPO_ROOT, 'apps', 'web', 'public', 'cards')];
const SIZES = { optimized: [800, 1200, 85], medium: [560, 840, 75], thumbnails: [320, 480, 80] };

const [sourceDir, prefix] = process.argv.slice(2);
if (!sourceDir || !/^[a-z]+_$/.test(prefix ?? '')) {
  console.error('Usage: node scripts/import-deck.mjs <source-dir> <card-id-prefix ending in _>');
  process.exit(1);
}

const files = (await fs.readdir(sourceDir)).filter((f) => /\.(png|jpe?g|webp)$/i.test(f)).sort();
if (files.length === 0) throw new Error(`No images in ${sourceDir}`);

const entries = [];
for (const [i, file] of files.entries()) {
  const id = `${prefix}${String(i + 1).padStart(3, '0')}`;
  const source = await fs.readFile(path.join(sourceDir, file));
  for (const [folder, [width, height, quality]] of Object.entries(SIZES)) {
    // cover crops the generator's 3:4 frame to the cards' 2:3 shape from the centre.
    const webp = await sharp(source).resize(width, height, { fit: 'cover' }).webp({ quality }).toBuffer();
    for (const target of TARGETS) {
      await fs.mkdir(path.join(target, folder), { recursive: true });
      await fs.writeFile(path.join(target, folder, `${id}.webp`), webp);
    }
  }
  entries.push({
    id,
    filename: `${id}.webp`,
    originalFile: file,
    optimizedUrl: `/cards/optimized/${id}.webp`,
    mediumUrl: `/cards/medium/${id}.webp`,
    thumbnailUrl: `/cards/thumbnails/${id}.webp`,
    width: 800,
    height: 1200,
    sha256: crypto.createHash('sha256').update(source).digest('hex'),
  });
}

for (const target of TARGETS) {
  const manifestPath = path.join(target, 'manifest.json');
  const manifest = JSON.parse(await fs.readFile(manifestPath, 'utf8'));
  manifest.cards = [...manifest.cards.filter((card) => !card.id.startsWith(prefix)), ...entries];
  manifest.totalCards = manifest.cards.length;
  manifest.generatedAt = new Date().toISOString();
  await fs.writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
}

console.log(`Imported ${entries.length} ${prefix}* cards into ${TARGETS.length} catalogs.`);
