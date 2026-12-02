# LICK IT — Local Setup & Production Deployment Guide

This guide covers Windows local development, free-tier hosting evaluation, Supabase database migrations, HTTPS/CORS/WebSocket configuration, smoke testing, and backup/recovery procedures.

---

## 1. Free-Tier Architecture & Hosting Evaluation

Because LICK IT runs a **persistent, stateful Socket.IO multiplayer server**, the frontend and backend **must be deployed separately**. Next.js serverless functions on Vercel cannot hold long-lived WebSocket connections or in-memory room state.

```
Browser (Next.js App) ──HTTPS──► Vercel (apps/web + static WebP cards)
         │
         ├──WSS (Socket.IO)────► Render / Fly.io / Railway (apps/server)
         │                              │
         └──HTTPS (Auth)───────► Supabase Free Tier (Postgres + Auth + RLS)
```

### Platform Evaluation

| Layer | Recommended Provider | Free-Tier Limits | Important Caveats & Mitigations |
| --- | --- | --- | --- |
| **Frontend (`apps/web`)** | **Vercel (Hobby)** | Unlimited static/edge bandwidth for personal projects, automatic HTTPS, preview deploys, global CDN for `public/cards/*.webp` | Non-commercial Hobby use; ideal for Next.js 15 App Router. |
| **Multiplayer Server (`apps/server`)** | **Render (Web Service Free)** *(one-click via `render.yaml`)* | 750 free instance hours/month, 512 MB RAM, native WebSockets (`wss://`), automatic TLS | **Spins down after 15 minutes of inactivity.** Cold start takes ~30–50s, and **in-memory active rooms are lost on spin-down**. Mitigation: upgrade to Render Starter ($7/mo) for always-on instances, or keep an active room session. |
| **Multiplayer Server (Alt 1)** | **Fly.io** | Pay-as-you-go (small single shared-cpu-1x 256MB VM often falls under monthly free/low-cost billing threshold), persistent WebSockets, global regions | Requires credit card on file; auto-stop/auto-start can be configured via `fly.toml`. |
| **Multiplayer Server (Alt 2)** | **Railway** | $5 trial credit (then Hobby $5/mo usage-based) | No 15-minute cold sleep on paid Hobby plan; very simple monorepo deployment. |
| **Database & Auth** | **Supabase (Free Tier)** | 500 MB Postgres, 50,000 MAUs, 5 GB egress, built-in Auth & RLS | **Projects pause after 7 days of database inactivity** on the free tier. Unpause from the Supabase dashboard, or upgrade to Pro ($25/mo) for production. |

> **Note:** `apps/server` works **completely in-memory without Supabase** for instant guest play. Supabase is only required when you want persistent accounts, leaderboards, and match history.

---

## 2. Windows Local Development Guide

### Prerequisites
- **Node.js** `>= 20` (tested on `v26.12.0`)
- **pnpm** `>= 10` (`corepack enable` or `npm install -g pnpm`)
- **Git**

### Step-by-Step Setup (PowerShell)

1. **Install dependencies** from the repository root:
   ```powershell
   pnpm install
   ```

2. **Import and optimize the 150-card deck** (reads from `CARD_SOURCE_DIR` without modifying originals):
   ```powershell
   $env:CARD_SOURCE_DIR = "D:\Claude Projects\Dixit\generated"
   pnpm import-cards
   ```
   This generates WebP cards, thumbnails, a contact sheet, and `manifest.json` in `assets/cards/` and copies public WebP assets into `apps/web/public/cards/`.

3. **Configure environment files:**
   - Copy `.env.example` to `.env` in the repository root (used by `apps/server`):
     ```powershell
     Copy-Item .env.example .env
     ```
   - Create `apps/web/.env.local` with the frontend variables:
     ```env
     NEXT_PUBLIC_APP_URL=http://localhost:3000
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
   pnpm typecheck
   pnpm test
   pnpm build
   ```

---

## 3. Environment Variables Reference

### Backend (`apps/server` — `.env` or Render/Fly/Railway Environment)

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `PORT` | No | `4000` | HTTP & Socket.IO listening port (Render sets this automatically). |
| `NODE_ENV` | No | `development` | Set to `production` in deployed environments. |
| `CORS_ORIGIN` | **Yes (prod)** | `http://localhost:3000` | Comma-separated list of allowed frontend origins (e.g., `https://lick-it.vercel.app`). |
| `OPS_ADMIN_TOKEN` | Recommended | — | Bearer/header token protecting `/ops/stats`. Use a strong 32+ char random secret. |
| `CARD_MANIFEST_PATH` | No | `../../assets/cards/manifest.json` | Path to the generated card manifest JSON. |
| `RECONNECT_GRACE_MS` | No | `90000` | Milliseconds a disconnected player's seat is preserved (90s). |
| `INACTIVE_ROOM_TTL_MS` | No | `1800000` | Milliseconds before an idle/empty room is garbage-collected (30m). |
| `TURN_AFK_TIMEOUT_MS` | No | `120000` | Milliseconds before an AFK player is auto-acted for (120s). |
| `SUPABASE_URL` | Optional | — | Your Supabase project URL (`https://<ref>.supabase.co`). |
| `SUPABASE_SERVICE_ROLE_KEY` | Optional | — | **BACKEND ONLY.** Service-role JWT used to persist completed games and call `record_player_game_stats`. **Never expose in `NEXT_PUBLIC_*`.** |

### Frontend (`apps/web` — `apps/web/.env.local` or Vercel Environment)

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `NEXT_PUBLIC_APP_URL` | **Yes (prod)** | `http://localhost:3000` | Canonical public URL of the frontend (e.g., `https://lick-it.vercel.app`). |
| `NEXT_PUBLIC_SOCKET_URL` | **Yes (prod)** | `http://localhost:4000` | Public HTTPS URL of the Socket.IO backend (e.g., `https://lick-it-server.onrender.com`). |
| `NEXT_PUBLIC_SUPABASE_URL` | Optional | — | Supabase project URL for client-side auth & leaderboard reads. |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Optional | — | Supabase public `anon` key (safe for browser; protected by RLS). |

---

## 4. Supabase Setup & Migration Instructions

1. Create a free project at [supabase.com](https://supabase.com).
2. In **Project Settings → API**, copy:
   - **Project URL** → `SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_URL`
   - **anon public** key → `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - **service_role** key → `SUPABASE_SERVICE_ROLE_KEY` (backend only)
3. **Apply the initial schema migration (`supabase/migrations/0001_initial_schema.sql`):**
   - **Option A — Supabase SQL Editor (no CLI required):**
     1. Open **SQL Editor → New Query** in the Supabase dashboard.
     2. Paste the entire contents of `supabase/migrations/0001_initial_schema.sql`.
     3. Click **Run**.
   - **Option B — Supabase CLI:**
     ```powershell
     supabase login
     supabase link --project-ref <your-project-ref>
     supabase db push
     ```
4. **Verify RLS & Triggers:**
   - In **Authentication → Policies**, confirm RLS is enabled on all 6 tables (`profiles`, `games`, `game_players`, `game_rounds`, `cards`, `player_statistics`).
   - In **Authentication → URL Configuration**, set **Site URL** to your Vercel domain (`https://your-app.vercel.app`) and add `http://localhost:3000/**` to **Redirect URLs** for local testing.

---

## 5. Deploying to Production

### 5.1 Deploy the Multiplayer Server on Render (via `render.yaml`)

1. Push this repository to GitHub/GitLab.
2. In the [Render Dashboard](https://dashboard.render.com), click **New → Blueprint** and select your repository.
3. Render reads `render.yaml` at the repo root and configures the `lick-it-server` Node.js web service:
   - **Build Command:** `pnpm install --frozen-lockfile && pnpm --filter @lick-it/shared build && pnpm --filter @lick-it/game-engine build && pnpm --filter @lick-it/server build`
   - **Start Command:** `pnpm --filter @lick-it/server start`
   - **Health Check Path:** `/health`
4. Set the secret environment variables in the Render dashboard:
   - `CORS_ORIGIN` = `https://<your-vercel-domain>` (no trailing slash)
   - `OPS_ADMIN_TOKEN` = `<random-32-byte-hex>`
   - `SUPABASE_URL` & `SUPABASE_SERVICE_ROLE_KEY` (if using Supabase)
5. Note the deployed Render URL (e.g., `https://lick-it-server.onrender.com`).

### 5.2 Deploy the Frontend on Vercel (`apps/web/vercel.json`)

1. In the [Vercel Dashboard](https://vercel.com/new), import your Git repository.
2. Set **Root Directory** to `apps/web`.
3. Vercel automatically detects Next.js and uses `apps/web/vercel.json` (which sets monorepo-aware install/build commands and cache headers for static card WebP assets).
4. Add Environment Variables:
   - `NEXT_PUBLIC_APP_URL` = `https://<your-vercel-domain>`
   - `NEXT_PUBLIC_SOCKET_URL` = `https://lick-it-server.onrender.com`
   - `NEXT_PUBLIC_SUPABASE_URL` & `NEXT_PUBLIC_SUPABASE_ANON_KEY` (if using Supabase)
5. Deploy, then update `CORS_ORIGIN` on Render if your final Vercel URL changed.

---

## 6. HTTPS, CORS & WebSocket Configuration

- **HTTPS everywhere:** Both Vercel and Render terminate TLS automatically. Always use `https://` in `NEXT_PUBLIC_SOCKET_URL`; Socket.IO upgrades `https://` to `wss://` automatically.
- **Exact CORS origin match:** `CORS_ORIGIN` on `apps/server` must match the exact scheme + host of the frontend (e.g., `https://lick-it.vercel.app`, **without** a trailing `/`). Multiple origins (such as a custom domain + Vercel preview URL) can be comma-separated.
- **Sticky sessions & single instance:** Because active game state is held in memory, run **1 instance** of `apps/server` (default on Render Free/Starter). Scaling horizontally to multiple server replicas requires adding a Redis adapter (`@socket.io/redis-adapter`) and externalized room state.
- **Render Free Tier Cold Starts:** If the server has spun down after 15 minutes of inactivity, the first Socket.IO connection attempt may wait 30–50 seconds while Render boots the container. The frontend handles reconnect retries automatically.

---

## 7. Production Smoke Testing Checklist

Run these checks after every production deployment:

1. **Backend Health Endpoint:**
   ```powershell
   Invoke-RestMethod https://lick-it-server.onrender.com/health
   ```
   Expect HTTP `200` with `{ "status": "ok", ... }`.
2. **Operational Stats Endpoint (authenticated):**
   ```powershell
   Invoke-RestMethod -Headers @{ Authorization = "Bearer <OPS_ADMIN_TOKEN>" } https://lick-it-server.onrender.com/ops/stats
   ```
   Confirm `200` with valid token and `401`/`403` without it.
3. **Frontend & Static Card Delivery:**
   - Open `https://<your-vercel-domain>` in an incognito browser.
   - Open DevTools → Network and confirm `wss://` WebSocket connects with `101 Switching Protocols` and zero CORS errors.
   - Verify card thumbnails load with `200` and `Cache-Control: public, max-age=31536000, immutable`.
4. **End-to-End 3-Player Round:**
   - Open 3 browser tabs/incognito windows, create a private room, join with the 6-character room code, play 1 full round through `ROUND_RESULTS`, and refresh one tab mid-round to verify seamless `playerToken` reconnection.
5. **Supabase Persistence (if enabled):**
   - Complete a match with at least one signed-in user and confirm rows appear in `public.games`, `public.game_players`, `public.game_rounds`, and `public.player_statistics`.

---

## 8. Backup & Recovery Procedures

### Database Backups (Supabase)
- **Free Tier:** Supabase does not include automated daily PITR backups on the Free tier. Export schema and data periodically using `pg_dump` (using the direct Postgres connection string from **Project Settings → Database**):
  ```powershell
  pg_dump --format=custom --no-owner --no-privileges "postgresql://postgres:<PASSWORD>@db.<PROJECT_REF>.supabase.co:5432/postgres" -f "lick-it-backup-$(Get-Date -Format yyyyMMdd).dump"
  ```
- **Pro Tier:** Enable automated daily backups and Point-in-Time Recovery (PITR) in **Database → Backups**.

### Restoring from Backup
```powershell
pg_restore --clean --if-exists --no-owner --no-privileges --dbname="postgresql://postgres:<PASSWORD>@db.<PROJECT_REF>.supabase.co:5432/postgres" lick-it-backup-YYYYMMDD.dump
```

### Schema & Asset Recovery
- **Schema:** Re-run `supabase/migrations/0001_initial_schema.sql` against a fresh Supabase project (all DDL statements use `if not exists` / `create or replace` / `drop ... if exists` for idempotency).
- **Card Assets:** Keep the original source illustrations backed up separately; re-run `pnpm import-cards` at any time to deterministically regenerate all WebP assets, thumbnails, and `manifest.json`.
