#!/usr/bin/env node
/**
 * LICK IT — Automated 250-Card Asset Import Pipeline
 *
 * Discovers source card artwork (.jpg, .jpeg, .png), validates every image,
 * detects SHA-256 duplicates, preserves untouched originals, generates
 * optimized WebP (800x1200) and thumbnail WebP (320x480) derivatives,
 * mirrors public assets to apps/web/public/cards/, builds a visual
 * contact sheet, and writes canonical manifest.json files.
 *
 * Usage:
 *   node scripts/import-cards.mjs [--source "D:\Claude Projects\Dixit\pile_40"]
 *   CARD_SOURCE_DIR="..." node scripts/import-cards.mjs
 */

import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, "..");

const DEFAULT_SOURCE_DIR = "D:\\Claude Projects\\Dixit\\pile_40";
const ALLOWED_EXTENSIONS = new Set([".jpg", ".jpeg", ".png"]);
const EXPECTED_CARD_COUNT = 250;
const CONCURRENCY = 8;

const OPTIMIZED_WIDTH = 800;
const OPTIMIZED_HEIGHT = 1200;
const OPTIMIZED_QUALITY = 85;

const THUMB_WIDTH = 320;
const THUMB_HEIGHT = 480;
const THUMB_QUALITY = 80;

const CONTACT_COLS = 25;
const CONTACT_ROWS = 10;
const CONTACT_TILE_W = 120;
const CONTACT_TILE_H = 180;

const PATHS = {
  originalDir: path.join(REPO_ROOT, "assets", "cards", "original"),
  optimizedDir: path.join(REPO_ROOT, "assets", "cards", "optimized"),
  thumbnailsDir: path.join(REPO_ROOT, "assets", "cards", "thumbnails"),
  contactSheet: path.join(REPO_ROOT, "assets", "cards", "contact-sheet.webp"),
  assetsManifest: path.join(REPO_ROOT, "assets", "cards", "manifest.json"),
  webOptimizedDir: path.join(REPO_ROOT, "apps", "web", "public", "cards", "optimized"),
  webThumbnailsDir: path.join(REPO_ROOT, "apps", "web", "public", "cards", "thumbnails"),
  webManifest: path.join(REPO_ROOT, "apps", "web", "public", "cards", "manifest.json"),
};

function parseArgs(argv) {
  let sourceDir = process.env.CARD_SOURCE_DIR || DEFAULT_SOURCE_DIR;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--source" && argv[i + 1]) {
      sourceDir = argv[i + 1];
      i++;
    } else if (arg.startsWith("--source=")) {
      sourceDir = arg.slice("--source=".length);
    }
  }
  return { sourceDir: path.resolve(sourceDir) };
}

function naturalSort(a, b) {
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });
}

function formatCardId(index) {
  return `card_${String(index + 1).padStart(3, "0")}`;
}

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

async function ensureDirs(dirs) {
  await Promise.all(dirs.map((d) => fs.mkdir(d, { recursive: true })));
}

async function runPool(items, concurrency, worker) {
  const results = new Array(items.length);
  let cursor = 0;

  async function next() {
    while (cursor < items.length) {
      const idx = cursor++;
      results[idx] = await worker(items[idx], idx);
    }
  }

  const runners = Array.from({ length: Math.min(concurrency, items.length) }, () => next());
  await Promise.all(runners);
  return results;
}

async function main() {
  const startedAt = Date.now();
  const { sourceDir } = parseArgs(process.argv.slice(2));

  console.log("============================================================");
  console.log("  LICK IT — Card Asset Import Pipeline");
  console.log("============================================================");
  console.log(`Source directory : ${sourceDir}`);

  // 1. Verify source directory exists
  try {
    const stat = await fs.stat(sourceDir);
    if (!stat.isDirectory()) {
      console.error(`ERROR: Source path is not a directory: ${sourceDir}`);
      process.exit(1);
    }
  } catch {
    console.error(`ERROR: Source directory does not exist: ${sourceDir}`);
    console.error("Set CARD_SOURCE_DIR or pass --source <dir> to specify card artwork.");
    process.exit(1);
  }

  // 2. Discover candidate image files
  const dirEntries = await fs.readdir(sourceDir, { withFileTypes: true });
  const discoveredFiles = dirEntries
    .filter((entry) => entry.isFile() && ALLOWED_EXTENSIONS.has(path.extname(entry.name).toLowerCase()))
    .map((entry) => entry.name)
    .sort(naturalSort);

  console.log(`Discovered images: ${discoveredFiles.length}`);

  if (discoveredFiles.length === 0) {
    console.error("ERROR: No .jpg, .jpeg, or .png files found in source directory.");
    process.exit(1);
  }

  // 3. Ensure all output directories exist
  await ensureDirs([
    PATHS.originalDir,
    PATHS.optimizedDir,
    PATHS.thumbnailsDir,
    PATHS.webOptimizedDir,
    PATHS.webThumbnailsDir,
  ]);

  // 4. Validate, hash, preserve originals, and generate derivatives
  const invalidFiles = [];
  const hashToIds = new Map();
  let totalOriginalBytes = 0;
  let totalOptimizedBytes = 0;
  let totalThumbBytes = 0;

  const processed = await runPool(discoveredFiles, CONCURRENCY, async (originalFile, index) => {
    const srcPath = path.join(sourceDir, originalFile);
    const id = formatCardId(index);
    const ext = path.extname(originalFile).toLowerCase();
    const preservedOriginalName = `${id}${ext}`;
    const webpFilename = `${id}.webp`;

    try {
      const buffer = await fs.readFile(srcPath);
      const sha256 = crypto.createHash("sha256").update(buffer).digest("hex");

      const meta = await sharp(buffer).metadata();
      if (!meta.width || !meta.height) {
        throw new Error("Missing image dimensions in metadata");
      }

      totalOriginalBytes += buffer.length;

      // Copy original untouched to assets/cards/original/
      const originalDest = path.join(PATHS.originalDir, preservedOriginalName);
      await fs.copyFile(srcPath, originalDest);

      // Generate optimized WebP (800x1200, quality 85, preserving aspect ratio & alpha)
      const optimizedBuffer = await sharp(buffer)
        .resize(OPTIMIZED_WIDTH, OPTIMIZED_HEIGHT, {
          fit: "inside",
          withoutEnlargement: true,
        })
        .webp({ quality: OPTIMIZED_QUALITY, alphaQuality: 100 })
        .toBuffer();

      const optimizedMeta = await sharp(optimizedBuffer).metadata();
      totalOptimizedBytes += optimizedBuffer.length;

      await Promise.all([
        fs.writeFile(path.join(PATHS.optimizedDir, webpFilename), optimizedBuffer),
        fs.writeFile(path.join(PATHS.webOptimizedDir, webpFilename), optimizedBuffer),
      ]);

      // Generate thumbnail WebP (320x480, quality 80, preserving aspect ratio & alpha)
      const thumbBuffer = await sharp(buffer)
        .resize(THUMB_WIDTH, THUMB_HEIGHT, {
          fit: "inside",
          withoutEnlargement: true,
        })
        .webp({ quality: THUMB_QUALITY, alphaQuality: 95 })
        .toBuffer();

      totalThumbBytes += thumbBuffer.length;

      await Promise.all([
        fs.writeFile(path.join(PATHS.thumbnailsDir, webpFilename), thumbBuffer),
        fs.writeFile(path.join(PATHS.webThumbnailsDir, webpFilename), thumbBuffer),
      ]);

      // Generate 120x180 contact sheet tile buffer in memory
      const tileBuffer = await sharp(buffer)
        .resize(CONTACT_TILE_W, CONTACT_TILE_H, {
          fit: "contain",
          background: { r: 251, g: 247, b: 240, alpha: 0 },
        })
        .png()
        .toBuffer();

      return {
        ok: true,
        entry: {
          id,
          filename: webpFilename,
          originalFile,
          optimizedUrl: `/cards/optimized/${webpFilename}`,
          thumbnailUrl: `/cards/thumbnails/${webpFilename}`,
          width: optimizedMeta.width || meta.width,
          height: optimizedMeta.height || meta.height,
          sha256,
        },
        tileBuffer,
      };
    } catch (err) {
      invalidFiles.push({ file: originalFile, error: err instanceof Error ? err.message : String(err) });
      return { ok: false };
    }
  });

  const validResults = processed.filter((r) => r && r.ok);
  const cards = validResults.map((r) => r.entry);

  // 5. Duplicate detection via SHA-256
  for (const card of cards) {
    const list = hashToIds.get(card.sha256) || [];
    list.push(`${card.id} (${card.originalFile})`);
    hashToIds.set(card.sha256, list);
  }
  const duplicates = [...hashToIds.entries()].filter(([, list]) => list.length > 1);

  // 6. Generate 15x10 visual contact sheet (assets/cards/contact-sheet.webp)
  const rowsNeeded = Math.max(CONTACT_ROWS, Math.ceil(validResults.length / CONTACT_COLS));
  const sheetWidth = CONTACT_COLS * CONTACT_TILE_W;
  const sheetHeight = rowsNeeded * CONTACT_TILE_H;

  const composites = validResults.map((r, i) => ({
    input: r.tileBuffer,
    left: (i % CONTACT_COLS) * CONTACT_TILE_W,
    top: Math.floor(i / CONTACT_COLS) * CONTACT_TILE_H,
  }));

  await sharp({
    create: {
      width: sheetWidth,
      height: sheetHeight,
      channels: 4,
      background: { r: 251, g: 247, b: 240, alpha: 1 }, // Warm Parchment #FBF7F0
    },
  })
    .composite(composites)
    .webp({ quality: 82 })
    .toFile(PATHS.contactSheet);

  const contactSheetStat = await fs.stat(PATHS.contactSheet);

  // 7. Write canonical manifest.json to both assets/cards/ and apps/web/public/cards/
  const manifest = {
    version: 1,
    generatedAt: new Date().toISOString(),
    totalCards: cards.length,
    cards,
  };
  const manifestJson = JSON.stringify(manifest, null, 2) + "\n";

  await Promise.all([
    fs.writeFile(PATHS.assetsManifest, manifestJson, "utf8"),
    fs.writeFile(PATHS.webManifest, manifestJson, "utf8"),
  ]);

  // 8. Print summary report & verify expected card count
  const elapsedSec = ((Date.now() - startedAt) / 1000).toFixed(2);

  console.log("------------------------------------------------------------");
  console.log(`Imported cards   : ${cards.length} / ${EXPECTED_CARD_COUNT}`);
  console.log(`Invalid/corrupt  : ${invalidFiles.length}`);
  console.log(`Duplicate hashes : ${duplicates.length}`);
  console.log(`Originals size   : ${formatBytes(totalOriginalBytes)}`);
  console.log(`Optimized WebP   : ${formatBytes(totalOptimizedBytes)} (${OPTIMIZED_WIDTH}x${OPTIMIZED_HEIGHT} q${OPTIMIZED_QUALITY})`);
  console.log(`Thumbnails WebP  : ${formatBytes(totalThumbBytes)} (${THUMB_WIDTH}x${THUMB_HEIGHT} q${THUMB_QUALITY})`);
  console.log(`Contact sheet    : ${sheetWidth}x${sheetHeight} (${formatBytes(contactSheetStat.size)}) -> assets/cards/contact-sheet.webp`);
  console.log(`Manifests        : assets/cards/manifest.json & apps/web/public/cards/manifest.json`);
  console.log(`Elapsed time     : ${elapsedSec}s`);
  console.log("============================================================");

  if (invalidFiles.length > 0) {
    console.error("Invalid/corrupted files:");
    for (const f of invalidFiles) {
      console.error(`  - ${f.file}: ${f.error}`);
    }
  }

  if (duplicates.length > 0) {
    console.warn("Duplicate SHA-256 hashes detected:");
    for (const [hash, list] of duplicates) {
      console.warn(`  - ${hash.slice(0, 12)}...: ${list.join(", ")}`);
    }
  }

  if (invalidFiles.length > 0) {
    console.error("FAILED: One or more card files could not be validated.");
    process.exit(1);
  }

  if (cards.length !== EXPECTED_CARD_COUNT) {
    console.error(`FAILED: Expected ${EXPECTED_CARD_COUNT} cards, but imported ${cards.length}.`);
    process.exit(1);
  }

  console.log(`SUCCESS: All ${cards.length} cards validated, optimized, mirrored, and manifested.`);
}

main().catch((err) => {
  console.error("Fatal error during card import:", err);
  process.exit(1);
});
