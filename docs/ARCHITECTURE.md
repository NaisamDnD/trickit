# Trick It — Architecture & Development Plan

## 1. Environment Inspection Summary

- **Workspace**: `C:\Users\naisa\.t3\projects\dixit-website` (fresh Git repository with starter `README.md` and `assets/icon.svg`)
- **Runtime & Tooling**: Node.js `22.x` (pinned in `.node-version` and `engines.node`), pnpm `12.25.1` (`packageManager`)
- **Card Assets**: 250 original framed illustrations (`card_001` – `card_250`, `800×1200` WebP + `320×480` thumbnails, 2:3 ratio with rounded corners)

## 2. Monorepo Structure

```
dixit-website/
├── packages/
│   ├── shared/        # Zod schemas, TypeScript types, Socket.IO contracts, constants
│   └── game-engine/   # Pure server-authoritative Dixit state machine + scoring + unit tests
├── apps/
│   ├── server/        # Persistent Node.js + Express + Socket.IO multiplayer server
│   └── web/           # Next.js App Router + React + Tailwind CSS + Framer Motion frontend
├── scripts/           # 250-card import, Supabase Storage upload, and Postgres backup scripts
├── assets/            # Brand identity SVGs + imported card collection (original/optimized/thumbnails)
├── supabase/          # PostgreSQL migrations + Row Level Security policies
└── docs/              # Architecture, game rules, brand identity, and deployment guides
```

## 3. Core Architectural Decisions

1. **Server-Authoritative State Machine (`@trickit/game-engine`)**
   - Pure TypeScript state machine with zero DOM/network dependencies.
   - Explicit 8-phase lifecycle: `WAITING_FOR_PLAYERS` → `LOBBY` → `CLUE_SUBMISSION` → `CARD_SUBMISSION` → `CARD_REVEAL` → `VOTING` → `ROUND_RESULTS` → `GAME_RESULTS`. Limits, settings ranges, phase groups and error codes live in `@trickit/shared`.
   - Generates per-player sanitized projections (`getPlayerView(state, playerId)`) so private hands, hidden submission ownership, and in-progress votes are never sent to unauthorized clients.
   - Supports classic 3-player variant (7 cards dealt, 2 submitted per non-storyteller, 5 revealed) and 4–12 player rules (6 cards dealt, 1 submitted per player).

2. **Persistent Multiplayer Server (`apps/server`)**
   - Express + Socket.IO server deployed independently from the frontend (never as serverless functions).
   - Cryptographically random room codes (6 unambiguous uppercase alphanumeric characters, `crypto.randomBytes`).
   - Per-room `reconnectToken` (rotated on every reattach) for seamless browser refresh recovery and duplicate-socket superseding.
   - Reconnection grace periods (90s default), AFK/auto-action policy so disconnected players never stall a round, automatic host transfer on host disconnect, inactive room sweeping, per-IP/per-socket rate limiting, and `/health` + `/ops/stats` operational endpoints.

3. **Card Asset Pipeline (`scripts/import-cards.mjs`)**
   - Discovers JPG/JPEG/PNG cards from source folder without modifying or deleting originals.
   - Computes SHA-256 content hashes to detect duplicates and validates image integrity with `sharp`.
   - Outputs `original/` (gitignored locally), `optimized/` (WebP quality 85, `800×1200`), `thumbnails/` (WebP quality 80, `320×480`), `contact-sheet.webp` (25×10 grid of all 250 cards), and `manifest.json`.
   - Intentionally mirrors WebP assets and `manifest.json` into `apps/web/public/cards/` so Vercel can serve cards directly as a static fallback when `NEXT_PUBLIC_CARD_BASE_URL` (Supabase Storage CDN) is unset, while `apps/server` reads `assets/cards/manifest.json` and `descriptions.json` independently.

4. **Frontend & Original Brand Identity (`apps/web`)**
   - Next.js App Router, Tailwind CSS, Framer Motion (with `prefers-reduced-motion` support), and synthesized Web Audio sound effects (zero copyrighted audio).
   - Warm storybook gallery aesthetic (**Trick It** — playful, tactile, cream parchment & deep midnight ink palette with coral-vermilion and marigold accents, Fraunces display serif + Plus Jakarta Sans UI).
   - Optional Supabase Auth accounts alongside instant guest play (nickname + avatar).

5. **Database & Persistence (`supabase/migrations/0001`–`0003`)**
   - Normalized PostgreSQL schema with UUID primary keys, indexes, and strict RLS policies across 5 tables: `profiles`, `games`, `game_players`, `game_rounds`, `player_statistics` (migration `0002` dropped `guest_token`; migration `0003` dropped the unused `cards` table, hardened `handle_new_user` and `is_game_participant`, and added the atomic `persist_completed_game` RPC).
   - Active turn-by-turn state stays in server memory for sub-20ms latency; completed rounds, games, and player stats persist asynchronously to Supabase when configured.

6. **Deployment Strategy (Free-Tier Friendly)**
   - **Frontend**: Vercel (Hobby free tier) — native Next.js App Router + edge CDN for card WebP assets.
   - **Backend**: Render (Web Service) or Fly.io / Railway — persistent Node.js process with full WebSocket support (noting Render free tier spin-down after 15 min idle, documented with mitigation options).
   - **Database & Auth**: Supabase Free Tier (500 MB Postgres, Auth, RLS).
