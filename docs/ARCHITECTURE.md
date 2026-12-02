# LICK IT — Architecture & Development Plan

## 1. Environment Inspection Summary

- **Workspace**: `C:\Users\naisa\.t3\projects\dixit-website` (fresh Git repository with starter `README.md` and `assets/icon.svg`)
- **Runtime & Tooling**: Node.js `v26.12.0`, npm `11.20.0`, pnpm `12.25.1`, Git `2.55.0`, Python `3.12.10`
- **Card Assets**: 150 original framed illustrations (`card_001.png` – `card_150.png`, `800×1200` RGBA PNG, 2:3 ratio with rounded corners) located at `D:\Claude Projects\Dixit\generated`

## 2. Monorepo Structure

```
dixit-website/
├── packages/
│   ├── shared/        # Zod schemas, TypeScript types, Socket.IO contracts, constants
│   └── game-engine/   # Pure server-authoritative Dixit state machine + scoring + unit tests
├── apps/
│   ├── server/        # Persistent Node.js + Express + Socket.IO multiplayer server
│   └── web/           # Next.js App Router + React + Tailwind CSS + Framer Motion frontend
├── scripts/           # Automated 150-card import, validation, WebP & contact sheet generator
├── assets/            # Brand identity SVGs + imported card collection (original/optimized/thumbnails)
├── supabase/          # PostgreSQL migrations + Row Level Security policies
└── docs/              # Architecture, game rules, brand identity, and deployment guides
```

## 3. Core Architectural Decisions

1. **Server-Authoritative State Machine (`@lick-it/game-engine`)**
   - Pure TypeScript state machine with zero DOM/network dependencies.
   - Explicit 11-phase lifecycle: `WAITING_FOR_PLAYERS` → `LOBBY` → `ROUND_START` → `STORYTELLER_SELECTION` → `CLUE_SUBMISSION` → `CARD_SUBMISSION` → `CARD_REVEAL` → `VOTING` → `SCORE_CALCULATION` → `ROUND_RESULTS` → `GAME_RESULTS`.
   - Generates per-player sanitized projections (`getPlayerView(state, playerId)`) so private hands, hidden submission ownership, and in-progress votes are never sent to unauthorized clients.
   - Supports classic 3-player variant (7 cards dealt, 2 submitted per non-storyteller, 5 revealed) and 4–12 player rules (6 cards dealt, 1 submitted per player).

2. **Persistent Multiplayer Server (`apps/server`)**
   - Express + Socket.IO server deployed independently from the frontend (never as serverless functions).
   - Cryptographically random room codes (6 unambiguous uppercase alphanumeric characters, `crypto.randomBytes`).
   - Persistent `playerToken` (UUID) for seamless browser refresh recovery and duplicate-socket superseding.
   - Reconnection grace periods (90s default), AFK/auto-action policy so disconnected players never stall a round, automatic host transfer on host disconnect, inactive room sweeping, per-IP/per-socket rate limiting, and `/health` + `/ops/stats` operational endpoints.

3. **Card Asset Pipeline (`scripts/import-cards.mjs`)**
   - Discovers JPG/JPEG/PNG cards from source folder without modifying or deleting originals.
   - Computes SHA-256 content hashes to detect duplicates and validates image integrity with `sharp`.
   - Outputs `original/`, `optimized/` (WebP quality 85, `800×1200`), `thumbnails/` (WebP quality 80, `320×480`), `contact-sheet.webp` (15×10 grid of all 150 cards), and `manifest.json`.
   - Copies WebP assets and manifest into `apps/web/public/cards/` for zero-latency cached static delivery and phase-based preloading.

4. **Frontend & Original Brand Identity (`apps/web`)**
   - Next.js App Router, Tailwind CSS, Framer Motion (with `prefers-reduced-motion` support), and synthesized Web Audio sound effects (zero copyrighted audio).
   - Warm storybook gallery aesthetic (**LICK IT** — playful, tactile, cream parchment & deep midnight ink palette with coral-vermilion and marigold accents, Fraunces display serif + Plus Jakarta Sans UI).
   - Optional Supabase Auth accounts alongside instant guest play (nickname + avatar).

5. **Database & Persistence (`supabase/migrations/`)**
   - Normalized PostgreSQL schema with UUID primary keys, indexes, and strict RLS policies: `profiles`, `games`, `game_players`, `game_rounds`, `cards`, `player_statistics`.
   - Active turn-by-turn state stays in server memory for sub-20ms latency; completed rounds, games, and player stats persist asynchronously to Supabase when configured.

6. **Deployment Strategy (Free-Tier Friendly)**
   - **Frontend**: Vercel (Hobby free tier) — native Next.js App Router + edge CDN for card WebP assets.
   - **Backend**: Render (Web Service) or Fly.io / Railway — persistent Node.js process with full WebSocket support (noting Render free tier spin-down after 15 min idle, documented with mitigation options).
   - **Database & Auth**: Supabase Free Tier (500 MB Postgres, Auth, RLS).
