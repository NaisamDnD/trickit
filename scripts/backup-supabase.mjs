#!/usr/bin/env node
/**
 * Trick It — Supabase PostgreSQL Backup Script
 *
 * Exports the `public` schema and data via `pg_dump` using SUPABASE_DB_URL.
 * Never logs the connection string.
 *
 * Required environment variable:
 *   SUPABASE_DB_URL   Direct or session-pooler Postgres connection URI
 *                     (e.g. postgresql://postgres:<password>@db.<ref>.supabase.co:5432/postgres)
 *
 * Optional flags:
 *   --output <path>     Destination file path (default: backups/trickit-supabase-<timestamp>.dump)
 *   --format <fmt>      pg_dump format: custom (default) or plain
 *   --skip-if-missing   Exit 0 cleanly when SUPABASE_DB_URL is unset
 *   --help              Show usage
 */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

function formatTimestamp(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return [
    date.getUTCFullYear(),
    pad(date.getUTCMonth() + 1),
    pad(date.getUTCDate()),
    '-',
    pad(date.getUTCHours()),
    pad(date.getUTCMinutes()),
    pad(date.getUTCSeconds()),
    'Z',
  ].join('');
}

function parseArgs(argv) {
  let output = process.env.BACKUP_OUTPUT_PATH?.trim() || '';
  let format = 'custom';
  let skipIfMissing = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if ((arg === '--output' || arg === '-o') && argv[i + 1]) {
      output = argv[++i].trim();
    } else if (arg.startsWith('--output=')) {
      output = arg.slice('--output='.length).trim();
    } else if (arg === '--format' && argv[i + 1]) {
      format = argv[++i].trim();
    } else if (arg.startsWith('--format=')) {
      format = arg.slice('--format='.length).trim();
    } else if (arg === '--skip-if-missing') {
      skipIfMissing = true;
    } else if (arg === '--help' || arg === '-h') {
      console.log(
        'Usage: SUPABASE_DB_URL="postgresql://..." node scripts/backup-supabase.mjs [--output path] [--format custom|plain] [--skip-if-missing]',
      );
      process.exit(0);
    } else {
      console.error(`[backup-supabase] Unknown argument: ${arg}`);
      process.exit(1);
    }
  }

  if (format !== 'custom' && format !== 'plain') {
    console.error(`[backup-supabase] Unsupported --format "${format}". Use "custom" or "plain".`);
    process.exit(1);
  }

  const ext = format === 'plain' ? 'sql' : 'dump';
  const outputPath = output
    ? path.resolve(output)
    : path.join(REPO_ROOT, 'backups', `trickit-supabase-${formatTimestamp()}.${ext}`);

  return { outputPath, format, skipIfMissing };
}

function main() {
  const { outputPath, format, skipIfMissing } = parseArgs(process.argv.slice(2));
  const dbUrl = process.env.SUPABASE_DB_URL?.trim();

  if (!dbUrl) {
    if (skipIfMissing) {
      console.log('[backup-supabase] SUPABASE_DB_URL is not set; skipping backup cleanly.');
      process.exit(0);
    }
    console.error(
      '[backup-supabase] Missing SUPABASE_DB_URL environment variable. Set it to your Supabase Postgres URI (or pass --skip-if-missing).',
    );
    process.exit(1);
  }

  fs.mkdirSync(path.dirname(outputPath), { recursive: true });

  const args = [
    '--schema=public',
    `--format=${format}`,
    '--no-owner',
    '--no-privileges',
    '--file',
    outputPath,
    '--dbname',
    dbUrl,
  ];

  console.log(`[backup-supabase] Dumping public schema+data (${format}) to ${outputPath}...`);
  const result = spawnSync('pg_dump', args, {
    stdio: 'inherit',
    shell: false,
  });

  if (result.error) {
    if (result.error.code === 'ENOENT') {
      console.error(
        '[backup-supabase] pg_dump was not found on PATH. Install PostgreSQL client tools (e.g. postgresql-client-17) and retry.',
      );
    } else {
      console.error(`[backup-supabase] Failed to invoke pg_dump: ${result.error.message}`);
    }
    process.exit(1);
  }

  if (result.status !== 0) {
    // Remove empty/partial dump file on failure so callers do not upload corrupt artifacts.
    try {
      fs.rmSync(outputPath, { force: true });
    } catch {
      // ignore cleanup error
    }
    console.error(`[backup-supabase] pg_dump exited with status ${result.status}.`);
    process.exit(result.status ?? 1);
  }

  const stats = fs.statSync(outputPath);
  if (stats.size === 0) {
    console.error(`[backup-supabase] Backup file ${outputPath} is empty.`);
    process.exit(1);
  }

  console.log(`[backup-supabase] Backup complete: ${outputPath} (${stats.size} bytes).`);
}

main();
