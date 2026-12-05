# Untangle refactor — decision log (redesign, step 3)

Source problem lists (each line there is a problem; fixes below name which ones they remove):
problems-server.md (S-*), problems-bots.md (B-*), problems-web.md (W-*). Extras chosen by owner: COMMENTS and TESTS (done last).

Behaviour must stay the same (apart from bugs a structural fix removes). Every batch ends green:
`pnpm --filter @lick-it/shared build && pnpm --filter @lick-it/game-engine build && pnpm -r typecheck && pnpm test && pnpm --filter @lick-it/web build`
and `NEXT_PUBLIC_SOCKET_URL=http://localhost:4001 pnpm --filter @lick-it/web build` + `E2E_PREBUILT=1 pnpm --filter @lick-it/web exec playwright test`.

## Fix 1 — One game contract in @lick-it/shared (batch R1)
Shared exports every rule the engine, server, web and SQL agree on; zod schemas and web inputs read it.
- Limits: display-name min/max, room-name max, clue max, chat max, room-code pattern; settings ranges + defaults
  (maxPlayers, winningScore, maxRounds, turnTimeoutSeconds, botDifficulty list, default room name, default avatar).
- Phases: drop phantom phases that are never observable (ROUND_START, STORYTELLER_SELECTION, SCORE_CALCULATION) if the
  engine can transition without them; export phase-group predicates (isLobbyPhase, isMidRoundPhase, isResultsPhase).
- Error codes: one RoomErrorCode/GameErrorCode union; ROOM_GONE codes defined once; web stops text-matching messages.
- Wire contract: typed socket handshake auth { accessToken?, k? } (drop unused playerToken), typed socket.data,
  remove dummy payload schemas and redundant events.
- Rules helpers used by bots prompts: getRequiredSubmissions / hand size / clue length come from engine/shared.
- zod 4 (>= 4.6.6) across shared/server, one version range; remove unused zod from web; drop the CI audit --ignore.
Removes: S HIDDEN LINK limits/bounds/difficulty/phase/error-code items, S SURPLUS GAME_PHASES & unused DEFAULT_*,
W HIDDEN LINK 24/40/140/240 + 10/60/30/180 + Dreamweaver/'fox' + phase-list copies + ROOM_GONE_CODES,
B HIDDEN LINK clue-limit/decoy-count copies.

## Fix 2 — Bots: a brain that decides by a deadline, split by reason to change (batch R2, with W1)
apps/server/src/bots/: heuristics/ (word lists, templates, scoring, pickers — data-driven where possible),
prompts.ts (prompt text + output schemas, reads Fix-1 rules), providers/ (gemini.ts, anthropic.ts each behind a small
`complete(prompt, schema, {signal})` interface — no Anthropic-shaped Gemini), guard.ts (budget, breaker, semaphore,
configurable), brain.ts (`decide(kind, input, { deadlineAt })` always resolves by the deadline with the heuristic
fallback), runner.ts (bot scheduling moved out of room-manager: schedule, apply via engine, stale-timer guard).
One bot config block in config.ts (delays, ai timeout/caps/model/provider) with one documented precedence rule
(Gemini preferred) — fix .env.example/render.yaml/docs to match. Share Rng/shuffle/pickRandom from game-engine.
usedClues derived from roundHistory + current clue (delete the scattered .add sites).
Removes: B one-fix 1-6 and the listed HIDDEN/NEEDLESS/SURPLUS/SPECIAL CASE items in problems-bots.md.

## Fix 3 — RoomManager split behind one commit pipeline + injectable clock (batch R3, after R2)
SocketGateway (wiring, parse, ack, rate limit, client IP once per connection), SessionStore (sessions, reconnect
tokens, grace, ghosts, host grace; host choice is an engine function, no in-place GameState mutation),
PhaseScheduler (reveal/turn timers from phaseDeadlineAt only; delete turnAfkTimeoutMs), MatchRecorder (persistence +
shutdown drain), and the bot runner from Fix 2. Every room mutation goes through commit(room, fn) which does touch,
timers, persistence-on-results, liveness/deletion, per-player broadcast, conditional public-list broadcast.
Clock/timers injectable so tests stop sleeping. Also: one Supabase client shared by verifier + persistence (one
timeout, in the verifier), persistence DTO aligned with SQL (dead record_player_game_stats dropped in a new migration),
config.ts owns defaults (render.yaml/.env.example list only what must be set), single env bootstrap,
rate-limiter.ts pure + http-security.ts (token compare, client IP, express middleware).
Removes: S one-fix 2-5 items.

## Fix 4 — Web state and platform modules (batch W1, parallel with R2)
lib/preferences.ts (one typed storage-key table + load/save for sound, music, reducedMotion, highContrast, guide flag;
one useReducedMotion; dataset writes in one effect), lib/env.ts (SOCKET_URL, SITE_URL, CARD_BASE_URL used by CSP,
robots, sitemap, layout, manifest, server-wake, share footer, playwright), slim game-store (socket + state + commands;
Toaster + MotionConfig + LazyMotion provider in layout; useTableEffects; useServerReachability), pure lib modules
(no 'use client' in pure files; turn predicates separate from the hook; share-results split model/renderer/flow),
LazyMotion + m.* everywhere (one provider), remove dead exports/aliases.
Removes: W one-fix 4-8 items.

## Fix 5 — Web UI kit + room page split by phase (batch W2, after W1)
components/ui/ (Button variants, Field/Input, Modal = portal + useDialogFocus + Escape, BotPill, PlayerChip,
AvatarPicker, RoomCodeBadge) and Tailwind theme colors mapped to globals.css tokens (replace hex literals; high-contrast
works through tokens, remove the override block). Room page → RoomEntryGate, ActiveRoom, RoomHeader, HostSettingsForm,
CluePanel/SubmissionPanel/VotePanel/RoundResultsPanel/GameResultsPanel (each owns its desktop button and its mobile
sticky-bar button), RoomSidebar/MobileDrawer, hooks useRoomActions/useRoundSelection/useLiveRoundTransition.
Typed test ids shared by components and e2e.
Removes: W one-fix 1, 2, 9 items.

## Fix 6 — COMMENTS + TESTS (batch C/T, last)
Remove comments that restate code; keep external-why comments; drop workaround comments whose workaround is gone.
Tests: delete tests that restate implementation or can't fail; rewrite internals-coupled tests (private roomsById,
imported-constant asserts, data-coupled statistical thresholds) to behaviour; replace sleeps with the injected clock.

## Step 5 — re-check loop
After all batches: fresh read-only subagents search again for special cases / hidden links / needless links / surplus,
fix what's worth fixing, repeat until nothing worth fixing remains. Then full verification + live smoke test.
