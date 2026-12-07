# Trick It — Local Setup & Production Deployment Guide

This guide covers Windows local development, free-tier hosting evaluation, environment variables, Supabase database migrations (`0001`–`0007`), HTTPS/CORS/WebSocket configuration, CI/CD, smoke testing, and automated backup/recovery procedures.

---

## 1. Free-Tier Architecture & Hosting Evaluation

Because Trick It runs a **persistent, stateful Socket.IO multiplayer server**, the frontend and backend **must be deployed separately**. Next.js serverless functions on Vercel cannot hold long-lived WebSocket connections or in-memory room state.

```
Browser (Next.js App) ──HTTPS──► Vercel (apps/web + static WebP cards)
         │                             │
         ├──WSS (Socket.IO)────► Render / Fly.io / Railway (apps/server)
         │                             │
         └──HTTPS (Auth / CDN)─► Supabase Free Tier (Postgres + Auth + RLS + Storage)
```

### Platform Evaluation

| Layer | Recommended Provider | Free-Tier Limits | Important Caveats & Mitigations |
| --- | --- | --- | --- |
| **Frontend (`apps/web`)** | **Vercel (Hobby)** | Automatic HTTPS, preview deploys, global CDN for `public/cards/*.webp` | Non-commercial Hobby use; ideal for Next.js 15 App Router. Optional: offload card images to Supabase Storage via `NEXT_PUBLIC_CARD_BASE_URL`. |
| **Multiplayer Server (`apps/server`)** | **Render (Web Service Free)** *(one-click via `render.yaml`)* | 750 free instance hours/month, 512 MB RAM, native WebSockets (`wss://`), automatic TLS | **Spins down after 15 minutes of inactivity.** Cold start takes ~30–50s, and **in-memory active rooms are lost on spin-down**. Mitigation: upgrade to Render Starter ($7/mo) for always-on instances. |
| **Multiplayer Server (Alt 1)** | **Fly.io** | Pay-as-you-go (small single shared-cpu-1x 256MB VM), persistent WebSockets, global regions | Requires credit card on file; auto-stop/auto-start can be configured via `fly.toml`. |
| **Multiplayer Server (Alt 2)** | **Railway** | Trial credit (then Hobby $5/mo usage-based) | No 15-minute cold sleep on paid Hobby plan; simple monorepo deployment. |
| **Database, Auth & Storage** | **Supabase (Free Tier)** | 500 MB Postgres, 50,000 MAUs, 5 GB egress, built-in Auth, RLS & Storage | **Projects pause after 7 days of database inactivity** on the free tier. Mitigation: configure the weekly backup/keepalive GitHub Action (Section 9) or upgrade to Pro ($25/mo). |

> **Note:** `apps/server` works **completely in-memory without Supabase** for instant guest play. Supabase is only required when you want persistent accounts, leaderboards, match history, or card CDN hosting.

### Card Asset Layout (Intentional Duplication)

The 250-card WebP deck is intentionally stored in two tracked locations:

- `assets/cards/` — canonical pipeline output (`manifest.json`, `descriptions.json`, `contact-sheet.webp`, `optimized/*.webp`, `thumbnails/*.webp`). `apps/server` reads `manifest.json` and `descriptions.json` from here at boot. (`assets/cards/original/` raw PNGs are `.gitignore`d and stay local.)
- `apps/web/public/cards/` — mirror of `manifest.json`, `optimized/*.webp`, and `thumbnails/*.webp` served directly by Next.js / Vercel as a zero-config fallback when `NEXT_PUBLIC_CARD_BASE_URL` is unset (and used as the upload source by `pnpm upload-cards`).

Both copies are kept tracked so Vercel (`Root Directory: apps/web`) and Render (`apps/server`) can each build and run independently without cross-service runtime coupling. Regenerate both directories deterministically from source artwork with `pnpm import-cards`.

---

## 2. Windows Local Development Guide

### Prerequisites
- **Node.js** `22.x` (pinned in `.node-version` and root `package.json` `engines.node`)
- **pnpm** `12.25.1` (pinned in `packageManager`; enable via `corepack enable` or `npm install -g pnpm@12.25.1`)
- **Git**

### Step-by-Step Setup (PowerShell)

1. **Install dependencies** from the repository root:
   ```powershell
   pnpm install --frozen-lockfile
   ```

2. **(Optional) Re-import and optimize the card deck** (reads from `CARD_SOURCE_DIR` without modifying originals; pre-built WebPs are already tracked in Git):
   ```powershell
   $env:CARD_SOURCE_DIR = "<path-to-card-artwork>"
   pnpm import-cards
   ```
   This generates WebP cards (`800x1200`), thumbnails (`320x480`), a `25x10` contact sheet, and `manifest.json` in `assets/cards/` and mirrors public WebP assets into `apps/web/public/cards/`.

3. **Configure environment files:**
   - Copy `.env.example` to `.env` in the repository root (used by `apps/server`):
     ```powershell
     Copy-Item .env.example .env
     ```
   - Create `apps/web/.env.local` with the frontend variables:
     ```env
     NEXT_PUBLIC_SITE_URL=http://localhost:3000
     NEXT_PUBLIC_SOCKET_URL=http://localhost:4000
     NEXT_PUBLIC_SUPABASE_URL=https://your-project-id.supabase.co
     NEXT_PUBLIC_SUPABASE_ANON_KEY=your-supabase-anon-key
     ```

4. **Start both the multiplayer server and Next.js frontend:**
   ```powershell
   pnpm dev
   ```
   - Frontend: `http://localhost:3000`
   - Multiplayer Server: `http://localhost:4000`
   - Health check: `http://localhost:4000/health`

5. **Run verification checks:**
   ```powershell
   pnpm --filter @trickit/shared build
   pnpm --filter @trickit/game-engine build
   pnpm -r typecheck
   pnpm test
   pnpm build
   ```

---

## 3. Environment Variables Reference

Every variable below matches the actual `process.env` reads in `apps/server`, `apps/web`, and `scripts/`. Built-in server defaults live in `apps/server/src/config.ts` and `apps/server/src/bots/defaults.ts`; `render.yaml` and `.env.example` only list variables that must be set or overridden.

### Backend (`apps/server` — `.env` or Render Environment)

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `PORT` | No | `4000` | HTTP & Socket.IO listening port (Render injects this automatically). |
| `NODE_ENV` | No | `development` | Set to `production` in deployed environments. |
| `CORS_ORIGIN` | **Yes (prod)** | `http://localhost:3000` | Comma-separated list of exact allowed frontend origins (e.g. `https://trickit.nrgnaisam.workers.dev`, no trailing slash). |
| `OPS_ADMIN_TOKEN` | **Yes (prod)** | — | Secret protecting `/ops/stats` via the `x-ops-token` request header (constant-time comparison). When unset, `/ops/stats` returns `404`. Render generates this automatically (`generateValue: true`). |
| `VIEW_KEY` | Optional | — | Private owner key (`sync: false` on Render). Leave unset. |
| `CARD_MANIFEST_PATH` | No | `assets/cards/manifest.json` | Path to the card manifest JSON (resolved relative to cwd, `apps/server`, or repo root). |
| `CARD_DESCRIPTIONS_PATH` | No | `descriptions.json` beside manifest | Path to card artwork descriptions used by AI bots (`assets/cards/descriptions.json`). |
| `RECONNECT_GRACE_MS` | No | `90000` | Milliseconds a disconnected player's seat is preserved (90s). |
| `HOST_GRACE_MS` | No | `15000` | Milliseconds before host role transfers after the host disconnects (15s). |
| `INACTIVE_ROOM_TTL_MS` | No | `1800000` | Milliseconds before an idle/empty room is swept (30m). |
| `CARD_REVEAL_DELAY_MS` | No | `2500` | Delay (ms) for the card reveal pause before voting starts. |
| `CLEANUP_INTERVAL_MS` | No | `60000` | Room garbage-collection sweep interval (ms). |
| `MAX_ACTIVE_ROOMS` | No | `200` | Maximum concurrent active rooms per server instance. |
| `MAX_ACTIVE_ROOMS_PER_IP` | No | `5` | Maximum concurrent active rooms created per client IP. |
| `MAX_CONCURRENT_SOCKETS_PER_IP` | No | `30` | Maximum concurrent Socket.IO connections per client IP. |
| `GEMINI_API_KEY` | Optional | — | Google AI Studio API key for AI bot brains. Preferred over `ANTHROPIC_API_KEY` when both are set. |
| `ANTHROPIC_API_KEY` | Optional | — | Claude API key for AI bot brains (used when `GEMINI_API_KEY` is unset). |
| `GEMINI_MODEL` | No | `gemini-3.8-flash` | Gemini model ID used when `GEMINI_API_KEY` is active. |
| `BOT_AI_MODEL` | No | `claude-haiku-5-5` | Anthropic Claude model ID used when `ANTHROPIC_API_KEY` is active. |
| `BOT_AI_ENABLED` | No | `true` | Set to `false` to disable LLM calls and run purely heuristic bots. |
| `BOT_AI_TIMEOUT_MS` | No | `25000` | Per-call timeout (ms) for LLM bot decisions before falling back to heuristics. |
| `BOT_AI_MAX_CALLS_PER_ROOM` | No | `300` | Per-room LLM call cap to bound API spend. |
| `BOT_AI_MAX_CALLS_PER_HOUR` | No | `600` | Process-wide rolling hourly LLM call cap across all rooms. |
| `BOT_AI_MAX_CONCURRENT` | No | `3` | Maximum concurrent in-flight LLM calls across all rooms. |
| `BOT_DEADLINE_BUFFER_MS` | No | `5000` | Safety margin (ms) before turn deadline by which bots finish acting. |
| `BOT_DELAY_MIN_MS` / `BOT_DELAY_MAX_MS` | Optional | *(per-phase defaults)* | Optional global bot thinking-delay overrides (ms). Leave unset in production to preserve tuned per-phase delays (clue 10–25s, decoy 6–15s, vote 5–12s). |
| `SUPABASE_URL` | Optional | — | Supabase project URL (`https://<ref>.supabase.co`). |
| `SUPABASE_SERVICE_ROLE_KEY` | Optional | — | **BACKEND ONLY.** Service-role key used to verify JWTs and persist completed games via `public.persist_completed_game`. **Never expose in `NEXT_PUBLIC_*`.** |
| `SENTRY_DSN` | Optional | — | Sentry DSN for server error tracking (complete no-op when unset). |
| `SENTRY_ENVIRONMENT` | No | `NODE_ENV` | Sentry environment tag (e.g. `production`). |

### Frontend (`apps/web` — `apps/web/.env.local` or Vercel Environment)

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `NEXT_PUBLIC_SITE_URL` | **Yes (prod)** | `https://trickit.nrgnaisam.workers.dev` | Canonical public URL of the frontend used for Next.js `metadataBase` / OpenGraph URLs, robots/sitemap and the shared results card footer. |
| `NEXT_PUBLIC_SOCKET_URL` | **Yes (prod)** | `http://localhost:4000` | Public HTTPS URL of the Socket.IO backend (e.g. `https://lick-it-server.onrender.com`). The Content-Security-Policy `connect-src` allows exactly this origin, so it is read at build time. |
| `NEXT_PUBLIC_SUPABASE_URL` | Optional | — | Supabase project URL for browser auth & leaderboard reads. |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Optional | — | Supabase public `anon` key (safe for browser; protected by RLS). |
| `NEXT_PUBLIC_CARD_BASE_URL` | Optional | *(unset -> `/cards`)* | Public CDN or Supabase Storage base URL for card images (e.g. `https://<ref>.supabase.co/storage/v1/object/public/cards`). Falls back to local `/cards` if unset or if an image fails to load. |
| `NEXT_PUBLIC_SENTRY_DSN` | Optional | — | Sentry DSN for Next.js client/server/edge error tracking (no-op when unset). |
| `NEXT_PUBLIC_SENTRY_ENVIRONMENT` | No | `NODE_ENV` | Sentry environment tag for the web app. |
| `SENTRY_AUTH_TOKEN` | Optional | — | Build-time Sentry auth token for source map upload (skipped unless set). |
| `SENTRY_ORG` / `SENTRY_PROJECT` | Optional | — | Sentry org and project slugs used when `SENTRY_AUTH_TOKEN` is set. |

### Scripts & CI (`scripts/`, `.github/workflows/`)

| Variable | Used By | Description |
| --- | --- | --- |
| `CARD_SOURCE_DIR` | `scripts/import-cards.mjs` | Local directory containing raw source card illustrations. |
| `SUPABASE_CARD_BUCKET` | `scripts/upload-cards-to-supabase.mjs` | Supabase Storage bucket name (default: `cards`). |
| `SUPABASE_DB_URL` | `scripts/backup-supabase.mjs`, `.github/workflows/supabase-backup.yml` | Direct or session-pooler Postgres URI used for `pg_dump` backups and keepalive pings. |
| `BACKUP_OUTPUT_PATH` | `scripts/backup-supabase.mjs` | Optional output file path override for manual backups. |
| `E2E_SERVER_PORT` / `E2E_WEB_PORT` | `apps/web/playwright.config.ts` | Optional port overrides for Playwright E2E servers (defaults: `4001` / `3101`). |

---

## 4. Supabase Setup & Migration Instructions (`0001`–`0007`)

1. Create a free project at [supabase.com](https://supabase.com).
2. In **Project Settings → API**, copy:
   - **Project URL** → `SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_URL`
   - **anon public** key → `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - **service_role** key → `SUPABASE_SERVICE_ROLE_KEY` (backend only)
3. **Apply migrations `0001` through `0007` in order:**
   - `supabase/migrations/0001_initial_schema.sql` — creates core tables, indexes, triggers, and RLS policies.
   - `supabase/migrations/0002_drop_guest_token.sql` — drops `public.game_players.guest_token` so seat credentials are never stored in Postgres.
   - `supabase/migrations/0003_persistence_and_auth_hardening.sql` — adds `game_players.session_player_id` and a partial unique index on `(game_id, player_id)`, drops the unused `public.cards` table, pins `search_path` on `set_updated_at`, revokes `anon` execute on `is_game_participant`, hardens `handle_new_user`, and adds the atomic `public.persist_completed_game(jsonb)` RPC (`service_role` only).
   - `supabase/migrations/0004_profiles_rls_initplan.sql` — optimizes `profiles` RLS policy evaluation.
   - `supabase/migrations/0005_lock_down_security_definer_functions.sql` — locks down `handle_new_user` and moves `is_game_participant` to the `private` schema.
   - `supabase/migrations/0006_premium.sql` — adds `premium_memberships`, `premium_payments`, and `confirm_premium_payment`.
   - `supabase/migrations/0007_drop_unused_record_player_game_stats.sql` — drops the dead `record_player_game_stats` RPC superseded by `persist_completed_game`.
   - **Option A — Supabase SQL Editor (no CLI required):**
     1. Open **SQL Editor → New Query** in the Supabase dashboard.
     2. Run migrations `0001` through `0007` in order (all migrations are idempotent).
   - **Option B — Supabase CLI:**
     ```powershell
     supabase login
     supabase link --project-ref <your-project-ref>
     supabase db push
     ```
4. **Verify RLS & Auth URLs:**
   - In **Authentication → Policies**, confirm RLS is enabled on all 5 tables (`profiles`, `games`, `game_players`, `game_rounds`, `player_statistics`).
   - In **Authentication → URL Configuration**, set **Site URL** to your Vercel domain (`https://<your-vercel-domain>`) and add `http://localhost:3000/**` to **Redirect URLs** for local testing.
5. **(Optional) Upload 250 WebP cards to Supabase Storage CDN:**
   ```powershell
   $env:SUPABASE_URL = "https://<project-ref>.supabase.co"
   $env:SUPABASE_SERVICE_ROLE_KEY = "<service-role-key>"
   pnpm upload-cards
   ```
   Then set `NEXT_PUBLIC_CARD_BASE_URL=https://<project-ref>.supabase.co/storage/v1/object/public/cards` on Vercel.

---

## 5. Deploying to Production

### 5.1 Deploy the Multiplayer Server on Render (via `render.yaml`)

1. Push this repository to GitHub/GitLab.
2. In the [Render Dashboard](https://dashboard.render.com), click **New → Blueprint** and select your repository.
3. Render reads `render.yaml` at the repo root and configures `lick-it-server` on Node 22:
   - **Build Command:**
     ```bash
     npm install -g pnpm@12.25.1 && pnpm install --prod=false --frozen-lockfile && pnpm --filter @trickit/shared build && pnpm --filter @trickit/game-engine build && pnpm --filter @trickit/server build
     ```
   - **Start Command:**
     ```bash
     cd apps/server && exec node --enable-source-maps --import @sentry/node/import dist/index.js
     ```
     Running from `apps/server` lets Node resolve `@sentry/node/import` inside pnpm's strict `node_modules` layout, `--enable-source-maps` produces readable stack traces, and `exec` keeps `node` as PID 1 for clean `SIGTERM` graceful shutdown. The hook is a complete no-op when `SENTRY_DSN` is unset.
   - **Health Check Path:** `/health`
4. Set the `sync: false` environment variables in the Render dashboard:
   - `CORS_ORIGIN` = `https://<your-vercel-domain>` (no trailing slash)
   - `OPS_ADMIN_TOKEN` = auto-generated by Blueprint (`generateValue: true`), or set a strong 32+ byte secret manually
   - `SUPABASE_URL` & `SUPABASE_SERVICE_ROLE_KEY` (if using Supabase)
   - `ANTHROPIC_API_KEY` or `GEMINI_API_KEY` (if using AI bots; omit both for heuristic bots)
   - `SENTRY_DSN` (optional)
   - `VIEW_KEY` (optional private owner key; leave unset to disable)
5. Note the deployed Render URL (e.g. `https://lick-it-server.onrender.com`).

### 5.2 Deploy the Frontend on Cloudflare Workers (`.github/workflows/deploy-cloudflare.yml`)

The web app is built with OpenNext (`apps/web/open-next.config.ts`, `apps/web/wrangler.jsonc`) and deployed as the `trickit` Worker at `https://trickit.nrgnaisam.workers.dev` on every push to `main`.

1. Add a GitHub secret `CLOUDFLARE_API_TOKEN` with Account · Workers Scripts · Edit, Account · Account Settings · Read and User · User Details · Read.
2. Public `NEXT_PUBLIC_*` values are set in the workflow's `env`; AdSense ids come from repository variables `NEXT_PUBLIC_ADSENSE_CLIENT` / `NEXT_PUBLIC_ADSENSE_SLOT`.
3. Static cache headers for `public/` files live in `apps/web/public/_headers`, because Workers static assets skip `next.config.ts` `headers()`.
4. The OpenNext build needs Linux or WSL (Windows blocks the symlinks Next.js standalone output creates), so build through the workflow rather than locally.
5. The Worker must stay under the free plan's 3 MiB compressed size; the deploy log prints `Total Upload … gzip`.
6. Add the Worker origin to `CORS_ORIGIN` on Render and to Supabase **Redirect URLs**.

---

## 6. Continuous Integration (`.github/workflows/ci.yml`)

Every `push` and `pull_request` targeting `main` runs two GitHub Actions jobs on Node 22 (`.node-version`) and `pnpm@12.25.1` (`packageManager`) with a cached pnpm store:

1. **`verify` job:**
   - `pnpm install --frozen-lockfile`
   - Build `@trickit/shared` and `@trickit/game-engine`
   - `pnpm -r typecheck`
   - `pnpm test` (game-engine unit tests, server integration/audit tests, web unit tests)
   - `pnpm --filter @trickit/web build` (with harmless placeholder `NEXT_PUBLIC_*` values)
   - `pnpm audit --prod --audit-level=high --ignore GHSA-mrhx-c7xc-m3w5` (see comment in `.github/workflows/ci.yml` for the mitigated Zod v3 exception pending Zod 4 migration)
2. **`e2e` job:**
   - Installs Playwright Chromium (`pnpm --filter @trickit/web exec playwright install --with-deps chromium`)
   - Runs `pnpm test:e2e` using `apps/web/playwright.config.ts`

### Recommended Hosting & Branch Protection Controls
- **GitHub Branch Protection (`main`):** Require pull requests before merging and require both `verify` and `e2e` status checks to pass.
- **Vercel / Render:** Enable "Wait for GitHub checks" / deploy-after-CI (or Render Auto-Deploy = "After CI Checks Pass") so broken commits never deploy to production.

---

## 7. HTTPS, CORS & WebSocket Configuration

- **HTTPS everywhere:** Both Vercel and Render terminate TLS automatically. Always use `https://` in `NEXT_PUBLIC_SOCKET_URL`; Socket.IO upgrades `https://` to `wss://` automatically.
- **Exact CORS origin match:** `CORS_ORIGIN` on `apps/server` must match the exact scheme + host of the frontend (e.g. `https://trickit.nrgnaisam.workers.dev`, **without** a trailing `/`). Multiple origins can be comma-separated. `/ops/*` endpoints intentionally omit CORS headers.
- **Sticky sessions & single instance:** Active game state is held in memory; run **1 instance** of `apps/server` (default on Render Free/Starter). Horizontal scaling requires `@socket.io/redis-adapter` and externalized room state.
- **Render Free Tier Cold Starts:** If the server spun down after 15 minutes idle, the first Socket.IO connection waits ~30–50s while Render boots. The frontend surfaces a waking-realm banner and retries automatically.

---

## 8. Production Smoke Testing Checklist

Run these checks after every production deployment:

1. **Backend Health Endpoint:**
   ```powershell
   Invoke-RestMethod https://lick-it-server.onrender.com/health
   ```
   Expect HTTP `200` with `{ "status": "ok", "cardsLoaded": 250, ... }`.
2. **Operational Stats Endpoint (authenticated via `x-ops-token`):**
   ```powershell
   Invoke-RestMethod -Headers @{ "x-ops-token" = "<OPS_ADMIN_TOKEN>" } https://lick-it-server.onrender.com/ops/stats
   ```
   Confirm `200` with valid token and `401` without it (or `404` if `OPS_ADMIN_TOKEN` is unset).
3. **Frontend & Static Card Delivery:**
   - Open `https://<your-vercel-domain>` in an incognito browser.
   - Open DevTools → Network and confirm `wss://` WebSocket connects with `101 Switching Protocols` and zero CORS errors.
   - Verify card thumbnails load with `200` and `Cache-Control: public, max-age=31536000, immutable`.
4. **End-to-End 3-Player Round:**
   - Open 3 browser tabs/incognito windows, create a private room, join with the 6-character room code, play 1 full round through `ROUND_RESULTS`, and refresh one tab mid-round to verify seamless `playerToken` reconnection.
5. **Supabase Persistence (if enabled):**
   - Complete a match with at least one signed-in user and confirm rows appear in `public.games`, `public.game_players`, `public.game_rounds`, and `public.player_statistics`.

---

## 9. Backup, Keepalive & Recovery Procedures

### Automated Weekly Backups + Free-Tier Keepalive (`.github/workflows/supabase-backup.yml`)

Because Supabase Free Tier does not include automated PITR backups and pauses databases after 7 days of inactivity, this repository includes:
- `scripts/backup-supabase.mjs` — runs `pg_dump --schema=public --format=custom --no-owner --no-privileges` via `SUPABASE_DB_URL`.
- `.github/workflows/supabase-backup.yml` — runs weekly (Sunday 04:00 UTC) and on manual `workflow_dispatch`, executes a lightweight read query (`select now(), count(*) ...`) to keep the database active, runs `scripts/backup-supabase.mjs`, and uploads the `.dump` file as a 30-day GitHub Actions artifact. When `SUPABASE_DB_URL` is not configured, the workflow skips cleanly without failing.

#### Owner Setup Steps
1. In the Supabase dashboard, open **Project Settings → Database → Connection string** and copy the **URI** (use the **Session pooler** URI if connecting over IPv4-only runners like GitHub Actions, replacing `[YOUR-PASSWORD]` with your database password).
2. In GitHub, open **Settings → Secrets and variables → Actions → New repository secret**:
   - Name: `SUPABASE_DB_URL`
   - Value: your Postgres connection URI
3. Trigger **Actions → Supabase Backup & Keepalive → Run workflow** once to confirm the dump artifact uploads cleanly.

### Manual Backup (Local)
```powershell
$env:SUPABASE_DB_URL = "postgresql://postgres:<PASSWORD>@db.<PROJECT_REF>.supabase.co:5432/postgres"
pnpm backup:db
```

### Restoring from Backup
```powershell
pg_restore --clean --if-exists --no-owner --no-privileges --dbname="postgresql://postgres:<PASSWORD>@db.<PROJECT_REF>.supabase.co:5432/postgres" backups/trickit-supabase-YYYYMMDD-HHMMSSZ.dump
```

### Schema & Asset Recovery
- **Schema:** Re-run migrations `0001` through `0007` in `supabase/migrations/` in order against a fresh Supabase project (all migrations are idempotent).
- **Card Assets:** Keep the original source illustrations backed up separately; re-run `pnpm import-cards` at any time to deterministically regenerate all 250 WebP assets, thumbnails, contact sheet, and `manifest.json` (then optionally `pnpm upload-cards` to sync Supabase Storage).
