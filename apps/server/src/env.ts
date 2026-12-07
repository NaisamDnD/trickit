import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

export const SERVER_ROOT = resolve(__dirname, '..');
export const REPO_ROOT = resolve(__dirname, '..', '..', '..');

let loaded = false;

export function loadEnv(): void {
  if (loaded) {
    return;
  }
  loaded = true;
  dotenv.config({ path: resolve(REPO_ROOT, '.env') });
  dotenv.config({ path: resolve(SERVER_ROOT, '.env') });
}
