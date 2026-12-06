#!/usr/bin/env node
/**
 * Trick It — Upload Card Assets to Supabase Storage
 *
 * Uploads all files under apps/web/public/cards/** (optimized/*.webp,
 * thumbnails/*.webp, manifest.json) to a public Supabase Storage bucket
 * (default: "cards"), preserving relative paths, setting Content-Type and
 * long Cache-Control headers, and using upsert so re-runs are idempotent.
 * Local files in apps/web/public/cards/ are kept untouched as a fallback.
 *
 * Required environment variables:
 *   SUPABASE_URL               e.g. https://<project-ref>.supabase.co
 *   SUPABASE_SERVICE_ROLE_KEY  Supabase service_role key (never expose publicly)
 *
 * Optional environment variables / CLI flags:
 *   SUPABASE_CARD_BUCKET / --bucket <name>   Bucket name (default: "cards")
 *   --concurrency <n>                        Parallel uploads (default: 8)
 *   --dry-run                                List files without uploading
 *
 * Usage (bash/zsh):
 *   SUPABASE_URL="https://<project>.supabase.co" \
 *   SUPABASE_SERVICE_ROLE_KEY="<service-role-key>" \
 *   node scripts/upload-cards-to-supabase.mjs
 *
 * Usage (PowerShell):
 *   $env:SUPABASE_URL="https://<project>.supabase.co"
 *   $env:SUPABASE_SERVICE_ROLE_KEY="<service-role-key>"
 *   node scripts/upload-cards-to-supabase.mjs
 */

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, "..");
const CARDS_DIR = path.join(REPO_ROOT, "apps", "web", "public", "cards");

const DEFAULT_BUCKET = "cards";
const DEFAULT_CONCURRENCY = 8;
const MAX_RETRIES = 3;

const IMAGE_CACHE_CONTROL = "max-age=31536000";
const MANIFEST_CACHE_CONTROL = "max-age=3600";

const CONTENT_TYPES = new Map([
  [".webp", "image/webp"],
  [".png", "image/png"],
  [".jpg", "image/jpeg"],
  [".jpeg", "image/jpeg"],
  [".svg", "image/svg+xml"],
  [".json", "application/json; charset=utf-8"],
]);

function parseArgs(argv) {
  let bucket = process.env.SUPABASE_CARD_BUCKET?.trim() || DEFAULT_BUCKET;
  let concurrency = DEFAULT_CONCURRENCY;
  let dryRun = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--bucket" && argv[i + 1]) {
      bucket = argv[++i].trim();
    } else if (arg.startsWith("--bucket=")) {
      bucket = arg.slice("--bucket=".length).trim();
    } else if (arg === "--concurrency" && argv[i + 1]) {
      concurrency = Math.max(1, Number.parseInt(argv[++i], 10) || DEFAULT_CONCURRENCY);
    } else if (arg.startsWith("--concurrency=")) {
      concurrency = Math.max(1, Number.parseInt(arg.slice("--concurrency=".length), 10) || DEFAULT_CONCURRENCY);
    } else if (arg === "--dry-run") {
      dryRun = true;
    } else if (arg === "--help" || arg === "-h") {
      console.log(
        "Usage: SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... node scripts/upload-cards-to-supabase.mjs [--bucket cards] [--concurrency 8] [--dry-run]",
      );
      process.exit(0);
    }
  }

  return { bucket, concurrency, dryRun };
}

function getContentType(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  return CONTENT_TYPES.get(ext) ?? "application/octet-stream";
}

function getCacheControl(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  return ext === ".json" ? MANIFEST_CACHE_CONTROL : IMAGE_CACHE_CONTROL;
}

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

async function collectFiles(dir) {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  const files = [];

  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await collectFiles(fullPath)));
    } else if (entry.isFile()) {
      files.push(fullPath);
    }
  }

  return files.sort((a, b) => a.localeCompare(b));
}

function encodeObjectPath(relativePosixPath) {
  return relativePosixPath
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/");
}

async function sleep(ms) {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchWithRetry(url, init) {
  let lastError;
  for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
    try {
      const res = await fetch(url, init);
      if (res.ok || (res.status >= 400 && res.status < 500 && res.status !== 429)) {
        return res;
      }
      const body = await res.text().catch(() => "");
      lastError = new Error(`HTTP ${res.status} ${res.statusText}: ${body}`);
    } catch (err) {
      lastError = err;
    }

    if (attempt < MAX_RETRIES) {
      await sleep(300 * 2 ** (attempt - 1));
    }
  }
  throw lastError;
}

async function ensurePublicBucket(storageBase, authHeaders, bucket) {
  const bucketUrl = `${storageBase}/bucket/${encodeURIComponent(bucket)}`;
  const checkRes = await fetchWithRetry(bucketUrl, {
    method: "GET",
    headers: authHeaders,
  });

  if (checkRes.ok) {
    const existing = await checkRes.json().catch(() => null);
    if (existing && existing.public === false) {
      console.log(`Bucket "${bucket}" exists as private; updating to public...`);
      const updateRes = await fetchWithRetry(bucketUrl, {
        method: "PUT",
        headers: {
          ...authHeaders,
          "content-type": "application/json",
        },
        body: JSON.stringify({ id: bucket, name: bucket, public: true }),
      });
      if (!updateRes.ok) {
        const text = await updateRes.text().catch(() => "");
        throw new Error(`Failed to make bucket "${bucket}" public (HTTP ${updateRes.status}): ${text}`);
      }
    } else {
      console.log(`Bucket "${bucket}" already exists and is public.`);
    }
    return;
  }

  // Supabase returns 400 or 404 when a bucket does not exist yet
  if (checkRes.status !== 404 && checkRes.status !== 400) {
    const text = await checkRes.text().catch(() => "");
    throw new Error(`Failed to inspect bucket "${bucket}" (HTTP ${checkRes.status}): ${text}`);
  }

  console.log(`Creating public bucket "${bucket}"...`);
  const createRes = await fetchWithRetry(`${storageBase}/bucket`, {
    method: "POST",
    headers: {
      ...authHeaders,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      id: bucket,
      name: bucket,
      public: true,
    }),
  });

  if (!createRes.ok) {
    const text = await createRes.text().catch(() => "");
    throw new Error(`Failed to create bucket "${bucket}" (HTTP ${createRes.status}): ${text}`);
  }
  console.log(`Created public bucket "${bucket}".`);
}

async function runPool(items, concurrency, worker) {
  let cursor = 0;
  async function next() {
    while (cursor < items.length) {
      const idx = cursor++;
      await worker(items[idx], idx);
    }
  }
  const runners = Array.from({ length: Math.min(concurrency, items.length) }, () => next());
  await Promise.all(runners);
}

async function main() {
  const startedAt = Date.now();
  const { bucket, concurrency, dryRun } = parseArgs(process.argv.slice(2));

  const rawSupabaseUrl = process.env.SUPABASE_URL?.trim();
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();

  if (!dryRun && (!rawSupabaseUrl || !serviceRoleKey)) {
    console.error("ERROR: SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set in the environment.");
    console.error("Example:");
    console.error('  SUPABASE_URL="https://<project>.supabase.co" \\');
    console.error('  SUPABASE_SERVICE_ROLE_KEY="<service-role-key>" \\');
    console.error("  node scripts/upload-cards-to-supabase.mjs");
    process.exit(1);
  }

  try {
    const stat = await fs.stat(CARDS_DIR);
    if (!stat.isDirectory()) {
      throw new Error("Not a directory");
    }
  } catch {
    console.error(`ERROR: Cards directory not found: ${CARDS_DIR}`);
    process.exit(1);
  }

  const files = await collectFiles(CARDS_DIR);
  if (files.length === 0) {
    console.error(`ERROR: No card files found under ${CARDS_DIR}`);
    process.exit(1);
  }

  console.log("============================================================");
  console.log("  Trick It — Upload Card Assets to Supabase Storage");
  console.log("============================================================");
  console.log(`Source dir  : ${CARDS_DIR}`);
  console.log(`Bucket      : ${bucket}`);
  console.log(`Files found : ${files.length}`);
  console.log(`Concurrency : ${concurrency}`);
  if (dryRun) {
    console.log("Mode        : DRY RUN (no network requests)");
  }

  if (dryRun) {
    let totalBytes = 0;
    for (const fullPath of files) {
      const rel = path.relative(CARDS_DIR, fullPath).split(path.sep).join("/");
      const stat = await fs.stat(fullPath);
      totalBytes += stat.size;
      console.log(`  [dry-run] ${rel} (${getContentType(fullPath)}, ${getCacheControl(fullPath)}, ${formatBytes(stat.size)})`);
    }
    console.log(`Total size  : ${formatBytes(totalBytes)} across ${files.length} files.`);
    return;
  }

  // Accept the Data API URL too (https://x.supabase.co/rest/v1/) by keeping only the origin.
  const supabaseUrl = new URL(rawSupabaseUrl).origin;
  const storageBase = `${supabaseUrl}/storage/v1`;
  const authHeaders = {
    apikey: serviceRoleKey,
    authorization: `Bearer ${serviceRoleKey}`,
  };

  await ensurePublicBucket(storageBase, authHeaders, bucket);

  let uploadedCount = 0;
  let totalBytes = 0;
  const failures = [];

  await runPool(files, concurrency, async (fullPath) => {
    const relativePath = path.relative(CARDS_DIR, fullPath).split(path.sep).join("/");
    const contentType = getContentType(fullPath);
    const cacheControl = getCacheControl(fullPath);

    try {
      const data = await fs.readFile(fullPath);
      const uploadUrl = `${storageBase}/object/${encodeURIComponent(bucket)}/${encodeObjectPath(relativePath)}`;
      const res = await fetchWithRetry(uploadUrl, {
        method: "POST",
        headers: {
          ...authHeaders,
          "content-type": contentType,
          "cache-control": cacheControl,
          "x-upsert": "true",
        },
        body: data,
      });

      if (!res.ok) {
        const text = await res.text().catch(() => "");
        throw new Error(`HTTP ${res.status} ${res.statusText}: ${text}`);
      }

      uploadedCount++;
      totalBytes += data.length;
      if (uploadedCount % 50 === 0 || uploadedCount === files.length) {
        console.log(`Uploaded ${uploadedCount}/${files.length} files (${formatBytes(totalBytes)})...`);
      }
    } catch (err) {
      failures.push({
        file: relativePath,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  const elapsedSec = ((Date.now() - startedAt) / 1000).toFixed(2);
  const publicBaseUrl = `${supabaseUrl}/storage/v1/object/public/${bucket}`;

  console.log("------------------------------------------------------------");
  console.log(`Uploaded    : ${uploadedCount} / ${files.length} files (${formatBytes(totalBytes)})`);
  console.log(`Failures    : ${failures.length}`);
  console.log(`Elapsed     : ${elapsedSec}s`);
  console.log("============================================================");

  if (failures.length > 0) {
    console.error("Failed uploads:");
    for (const f of failures) {
      console.error(`  - ${f.file}: ${f.error}`);
    }
    process.exit(1);
  }

  console.log("Set this env var on Vercel (apps/web) to serve cards from Supabase Storage:");
  console.log(`  NEXT_PUBLIC_CARD_BASE_URL=${publicBaseUrl}`);
}

main().catch((err) => {
  console.error("Fatal error uploading cards to Supabase Storage:", err);
  process.exit(1);
});
