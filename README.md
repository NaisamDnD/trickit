<p align="center">
  <img src="assets/brand/logo-primary.svg" width="320" alt="Trick It">
</p>

# Trick It — Online Multiplayer Storytelling & Card-Guessing Game

**Trick It** is a production-ready, server-authoritative online multiplayer storytelling and card-guessing browser game for **3–12 players**, inspired by the classic *Dixit* ruleset (including the 3-player variant) and powered by **150 custom illustrated cards**.

---

## Features

- **Server-Authoritative 11-Phase Game Engine (`@trickit/game-engine`)**
  - Classic *Dixit* rules for **4–12 players** (6-card hands, 1 decoy submission) and **3-player variant** (7-card hands, 2 decoy submissions, 5 revealed cards).
  - Exact classic scoring (all/none guessed = 0 storyteller / +2 others; partial = +3 storyteller & correct guessers; +1 decoy bonus per vote for non-storytellers only).
  - Strict anti-cheat per-player state projection (`getPlayerView`) — private hands, hidden submission owners, and in-progress votes are never leaked to clients.
- **Persistent Multiplayer Server (`apps/server`)**
  - Express + Socket.IO with cryptographically secure 6-character room codes.
  - Public room browser, private rooms, shareable invite links, and configurable host settings (visibility, max players 3–12, winning score, round limit, late join, turn timer).
  - Reconnection grace periods, per-room reconnect-token refresh recovery, duplicate-socket superseding, automatic host transfer, AFK turn auto-resolution, rate limiting, and `/health` + `/ops/stats` endpoints.
- **150-Card Automated Asset Pipeline (`scripts/import-cards.mjs`)**
  - Preserves all 150 originals untouched in `assets/cards/original/`.
  - Generates WebP optimized derivatives (`800×1200`), thumbnails (`320×480`), SHA-256 duplicate/corruption checks, a `15×10` visual contact sheet (`assets/cards/contact-sheet.webp`), and `manifest.json`.
- **Original Brand Identity & Responsive Frontend (`apps/web`)**
  - Warm storybook gallery aesthetic (**Fraunces** + **Plus Jakarta Sans** + **JetBrains Mono**), custom SVG logos, heirloom card back, and favicon.
  - Framer Motion animations with `prefers-reduced-motion` support and synthesized Web Audio sound effects (zero copyrighted audio).
  - Instant guest play (nickname + avatar) plus optional Supabase Auth accounts, match history, and player statistics.

---

## Project Structure

```text
dixit-website/
├── packages/
│   ├── shared/                 # @trickit/shared — Types, Zod schemas, Socket.IO event contracts
│   └── game-engine/            # @trickit/game-engine — Pure authoritative state machine + Vitest suite
├── apps/
│   ├── server/                 # @trickit/server — Express + Socket.IO multiplayer server + integration tests
│   └── web/                    # @trickit/web — Next.js App Router frontend + Playwright E2E tests
├── scripts/
│   └── import-cards.mjs        # Automated 150-card discovery, validation, WebP & contact sheet pipeline
├── assets/
│   ├── brand/                  # Primary/secondary logos, app icon, favicon, card back, OG image
│   └── cards/                  # original/, optimized/, thumbnails/, contact-sheet.webp, manifest.json
├── supabase/
│   └── migrations/
│       └── 0001_initial_schema.sql  # Postgres schema, triggers, RPC, and strict RLS policies
├── docs/
│   ├── ARCHITECTURE.md         # System design & architectural decisions
│   ├── GAME_RULES.md           # Full ruleset, 11-phase transitions, scoring examples, timeout policy
│   ├── BRAND_IDENTITY.md       # Color palette (HEX), typography, logos, card back, UI tokens
│   └── DEPLOYMENT.md           # Free-tier deployment guide (Vercel + Render + Supabase) & Windows dev
├── render.yaml                 # Render persistent WebSocket server blueprint
└── .env.example                # Complete environment variables template
```

---

## Quick Start (Windows PowerShell)

### Prerequisites
- **Node.js** 20+ (tested on v26.12.0)
- **pnpm** 10+ (`npm install -g pnpm`)

### 1. Install dependencies
```powershell
pnpm install
```

### 2. Import / re-validate the 150 cards (already imported!)
```powershell
pnpm import-cards
# Or specify a custom source directory:
node scripts/import-cards.mjs --source "D:\Claude Projects\Dixit\generated"
```

### 3. Configure environment variables (optional for local guest play)
Copy `.env.example` to `.env` (and `apps/web/.env.local` if using Supabase Auth). The game works out-of-the-box in local guest mode with zero external keys required!

### 4. Build shared packages and start dev servers
```powershell
pnpm --filter @trickit/shared build
pnpm --filter @trickit/game-engine build
pnpm dev
```
- **Frontend**: `http://localhost:3000`
- **Multiplayer Server**: `http://localhost:4000` (`GET /health`, `GET /api/rooms/public`)

---

## Running Tests

```powershell
# Unit tests (game engine — 3 to 12 players, scoring, anti-cheat, timeouts)
pnpm test:unit

# Socket.IO integration tests (rooms, 3/4/6/8/12-player games, reconnection, host transfer)
pnpm test:integration

# Full unit + integration suite
pnpm test

# Playwright multi-browser end-to-end tests (including mobile 390x844 viewport)
pnpm test:e2e

# Workspace-wide TypeScript check
pnpm typecheck
```

---

## Documentation

- [Architecture & Development Plan](docs/ARCHITECTURE.md)
- [Complete Game Rules & Edge Cases](docs/GAME_RULES.md)
- [Trick It Brand Identity & Design Tokens](docs/BRAND_IDENTITY.md)
- [Deployment & Operations Guide](docs/DEPLOYMENT.md)
- [Supabase Schema & RLS Migration](supabase/migrations/0001_initial_schema.sql)
- [Environment Variables Reference](.env.example)
