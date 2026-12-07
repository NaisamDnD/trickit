# Resuming the "untangle" refactor

This folder holds everything needed to continue the structural refactor that was paused on 2026-12-06.
Hand this file to an agent (or follow it yourself) and work through the steps in order.

## Goal

Restructure the codebase so pieces that change together live together, pieces that change for different
reasons are not tied, and everything depends on what changes less (`packages/shared` < `game-engine` <
`apps/server` / `apps/web`). **Game behaviour must not change.** The site is live, so every step must leave
`main` deployable.

## Files here

| File | What it is |
|---|---|
| `DECISION-LOG.md` | The redesign: six fixes and which problems each removes. Read first. |
| `problems-server.md` | Problem list for `packages/shared`, `game-engine`, `apps/server` (non-bot), SQL, config. |
| `problems-bots.md` | Problem list for the bots (`bot-brain.ts`, `bots.ts`, bot scheduling in `room-manager.ts`). |
| `problems-web.md` | Problem list for `apps/web`. |
| `BRIEF-COMMON.md` | Rules every refactor agent follows (ownership, verification, report format). |
| `BRIEF-LIST.md` | How the problem lists were produced (use it to regenerate a list if it goes stale). |

Items already removed are ticked `[x]` in the problem lists. **Line numbers in the lists are stale**: three
commits landed after they were written (shared contract, web plumbing, comment cleanup), so find items by
name/content.

## Status

| Step | Fix in DECISION-LOG | Status |
|---|---|---|
| R1 | Fix 1 — one game contract in `@trickit/shared` (limits, settings ranges, phases, error codes, handshake types, zod 4) | **Done** (`ac02652`) |
| W1 | Fix 4 — web preferences, env module, slim `game-store`, pure libs, one framer-motion mode | **Done** (`15ba70a`, docs `473be92`) |
| C | Comments half of Fix 6 — remove comments that restate code | **Done** (`581553c`) |
| R2 | Fix 2 — split bots into `apps/server/src/bots/` + deadline-bounded `decide()` + runner | **Done** (commit "Refactor: split bots into apps/server/src/bots") |
| W2 | Fix 5 — web UI kit + split the room page by phase | **Done** (commit "Refactor: web UI kit and room page split by phase") |
| R3 | Fix 3 — split `RoomManager` behind one commit pipeline + injectable clock; one Supabase client; config owns defaults | **Done** (commit "Refactor: split RoomManager behind one commit pipeline") |
| T | Tests half of Fix 6 — remove/rewrite tests that restate the implementation, can't fail, or sleep | **Done** for web + packages (commit "Refactor: tests check behaviour"); server tests moved to the injected clock and off internals during R3 |
| Loop | Fresh read-only agents re-check for special cases / hidden links / needless links / surplus; fix; repeat | **Round 1 checked, fixes not started.** Findings: `recheck/server.md` (32), `recheck/web.md` (32), `recheck/packages.md` (24). Next: one fix agent for server+packages+scripts and one for web, in parallel (disjoint files); keep `ROOM_CODE_PATTERN`, `RoomGoneCode`, `isRoomGoneCode`, `AVATAR_PRESETS` exported; keep Gemini's single 503 retry (move it onto ServerClock); swallowed errors get logged only. Then web adopts the new shared `canStartGame` / `isBetweenGamesPhase` / `isTimedActionPhase`, then re-check round 2. |

## Order and why

Run **one step at a time** (running two large agents in parallel exhausted the usage limit last time), commit and
push after each, and confirm CI is green before the next.

1. **R2 — bots.** Only touches `apps/server/src/bot-brain.ts`, `bots.ts`, their tests, the bot-scheduling section of
   `room-manager.ts` (`syncBotTimers`, `startBotTask`, `applyBotDecision`), bot settings in `config.ts`, and may
   *export* the existing rng/shuffle helpers from `game-engine` (no engine behaviour change). Must finish in one go —
   a half-done R2 leaves the server uncompilable.
2. **W2 — web UI kit + room page split.** Web only. Also folds in the leftovers from W1: one `<AudioControls>` shared
   by Navbar and Settings, and the FirstGameGuide controlled `open` prop.
3. **R3 — RoomManager split.** Do after R2 (R2 removes the bot section first). This is the riskiest step: it rewires
   reconnects, host transfer, timers and persistence. Lean on `server.integration.test.ts` and
   `server.audit.test.ts`, and add an injectable clock so tests stop sleeping.
4. **T — tests cleanup.** Last, because the tests are the safety net for 1–3.
5. **Loop** until the re-check agents find nothing worth fixing.

## How to run a step (agent prompt template)

> Repo `D:\Claude Projects\Dixit`. Read `docs/refactor/BRIEF-COMMON.md` and follow it. Your batch is
> **<R2 | W2 | R3 | T>** = "<Fix N — title>" in `docs/refactor/DECISION-LOG.md`, removing the items in
> `docs/refactor/<problems-*.md>` (see its "Suspected one-fix-behind-many" section). YOU OWN: <files>. <Step-specific
> notes below.> Final report per BRIEF-COMMON.

Step-specific notes:

- **R2:** target shape `bots/heuristics/*`, `bots/prompts.ts`, `bots/providers/{gemini,anthropic}.ts` behind a small
  `complete(prompt, schema, { signal })` interface (no Anthropic-shaped Gemini client), `bots/guard.ts` (budget,
  circuit breaker, semaphore — limits from one bot config block), `bots/brain.ts` with
  `decide(kind, input, { deadlineAt })` that always resolves by the deadline with the heuristic fallback,
  `bots/runner.ts` (schedule, apply via engine, stale-timer guard); `usedClues` derived from `roundHistory` + current
  clue. Bot behaviour must be identical: same delays, difficulty tuning, fallbacks, logged outcomes. Re-run the
  balance sims before/after if they still exist (they lived in the untracked `.scratch-shots/audit/phase5/`); reference
  numbers: 3-player hard "some found" ≈ 46%, normal-difficulty clue keyword leak ≈ 5%. Docs/.env.example/render.yaml
  must say Gemini is preferred when `GEMINI_API_KEY` is set.
- **W2:** `components/ui/` (Button variants, Field/Input, Modal = portal + `useDialogFocus` + Escape, BotPill,
  PlayerChip, AvatarPicker, RoomCodeBadge); map `globals.css` tokens to Tailwind theme colours and replace hex
  literals (high contrast then works through tokens — remove the override block). Room page →
  `RoomEntryGate`, `ActiveRoom`, `RoomHeader`, `HostSettingsForm`, `CluePanel` / `SubmissionPanel` / `VotePanel` /
  `RoundResultsPanel` / `GameResultsPanel` (each owns its desktop button and its mobile sticky-bar button),
  `RoomSidebar` / `MobileDrawer`, hooks `useRoomActions` / `useRoundSelection` / `useLiveRoundTransition`; typed test
  ids shared with `e2e/`. Verify with screenshots at 1440 and 390 widths before/after.
- **R3:** `SocketGateway`, `SessionStore`, `PhaseScheduler`, `MatchRecorder`, plus the R2 runner; every room mutation
  through `commit(room, fn)`; one Supabase client shared by the auth verifier and persistence; persistence payload
  aligned with the SQL function (drop the dead `record_player_game_stats` in a NEW migration — never edit applied
  ones); `config.ts` owns defaults (trim `render.yaml` / `.env.example`); `rate-limiter.ts` pure +
  `http-security.ts`.
- **T:** delete tests that restate the implementation or can't fail; rewrite tests coupled to internals (private
  `roomsById`, imported-constant asserts, data-coupled statistical thresholds) to behaviour; replace `sleep` with the
  injected clock from R3.

## Verification for every step (all must pass before commit)

```bash
pnpm --filter @trickit/shared build && pnpm --filter @trickit/game-engine build
pnpm -r typecheck
pnpm test
NEXT_PUBLIC_SOCKET_URL=http://localhost:4001 pnpm --filter @trickit/web build
cd apps/web && E2E_PREBUILT=1 npx playwright test
pnpm audit --prod --audit-level=high
```

Then push and check the GitHub Actions run (`gh run list --repo NaisamDnD/trickit --limit 1`).

## Things that must keep working (easy to break)

- **Owner view key:** the server sends the storyteller's card only to a socket whose Socket.IO handshake `auth.k`
  matches `VIEW_KEY` (see `getPlayerView(..., { includeStorytellerCard })`). The owner's private browser extension
  depends on this exact contract. Keep it; keep docs vague about what it does.
- **Reconnect tokens rotate on every reattach** and are sent in `player:session`; the web stores each new one.
- **Terminal room states** (`ROOM_NOT_FOUND`, `ROOM_EXPIRED`, `SERVER_RESTARTING`, `SESSION_SUPERSEDED`, kicked)
  are handled in one place on the web (`lib/room-terminal.ts` + `game-store`).
- **Persistence** goes through the `persist_completed_game` RPC from migration `0003`.
- **CSP** in `next.config.ts` allows exactly `NEXT_PUBLIC_SOCKET_URL`; Vercel must keep that variable set.

## Known gotchas

- `next/font` downloads Google Fonts at build time and occasionally fails with
  `TypeError: Cannot read properties of null (reading '1')`. It is a network flake — retry the build. (Self-hosting
  the fonts would remove it.)
- Windows: use `apps/web` for Playwright commands; `git stash` while parallel agents run touches the whole tree —
  avoid it.
- Never commit `.scratch-shots/`.
- Commit trailer: `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
