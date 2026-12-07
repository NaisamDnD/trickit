# Server Area Re-Check (`apps/server/**`, `supabase/migrations/**`, `render.yaml`, `.env.example`)

Read-only structural re-check after R1, W1, C, R2, W2, R3, and T.

## Clean Areas (no worth-fixing findings)

- **`supabase/migrations/**` (0001–0007):** Clean. `0007` dropped the unused `record_player_game_stats` RPC; `persist_completed_game` (`0003`) and `confirm_premium_payment` (`0006`) match the payloads built by `supabase.ts` and `premium.ts`; `SECURITY DEFINER` grants, `search_path`, and RLS initplans are locked down.
- **`render.yaml`:** Clean. Built-in defaults are left to `config.ts`, and `GEMINI_API_KEY` precedence matches code.
- **Core primitives & heuristics:** `clock.ts`, `env.ts`, `index.ts`, `rate-limiter.ts`, `sentry.ts`, `rooms/phase-scheduler.ts`, `bots/prompts.ts`, `bots/providers/types.ts`, `bots/heuristics/{clue,grammar,lexicon,pick,scoring,text}.ts`, `premium.test.ts`, and `server.integration.test.ts` are clean.
- **Comments overall:** Batch C removed almost all restating comments; only a few minor ones remain (listed in Fix 6).

---

## Dependency Graph (`apps/server/src`)

Generated programmatically by parsing all static/dynamic `import` and `export ... from` edges across `apps/server/src/**/*.ts`.

- **Circular dependencies (production):** `(none)`

### Production modules (`file -> [local imports]`)

```text
index.ts                    -> [sentry.ts, app.ts]
app.ts                      -> [bot-brain.ts, cards.ts, clock.ts, config.ts, http-security.ts,
                                premium.ts, rate-limiter.ts, room-manager.ts, sentry.ts, supabase.ts]
room-manager.ts             -> [bot-brain.ts, bots.ts, bots/runner.ts, clock.ts, config.ts,
                                rate-limiter.ts, rooms/match-recorder.ts, rooms/phase-scheduler.ts,
                                rooms/session-store.ts, rooms/socket-gateway.ts, rooms/types.ts,
                                sentry.ts, supabase.ts]

rooms/socket-gateway.ts     -> [http-security.ts, rate-limiter.ts, sentry.ts, rooms/types.ts]
rooms/session-store.ts      -> [clock.ts, rooms/types.ts]
rooms/phase-scheduler.ts    -> [clock.ts]
rooms/match-recorder.ts     -> [supabase.ts, rooms/types.ts]
rooms/types.ts              -> []  (ext: node:crypto, socket.io; ws: @trickit/shared, @trickit/game-engine)

bot-brain.ts                -> [bots/brain.ts, bots/defaults.ts, bots/heuristics/index.ts,
                                bots/prompts.ts, bots/providers/anthropic.ts, bots/providers/types.ts]
bots.ts                     -> [bots/heuristics/text.ts]
bots/runner.ts              -> [bots.ts, clock.ts, bots/brain.ts, bots/defaults.ts, bots/heuristics/index.ts]
bots/brain.ts               -> [cards.ts, clock.ts, bots/defaults.ts, bots/guard.ts,
                                bots/heuristics/index.ts, bots/prompts.ts,
                                bots/providers/anthropic.ts, bots/providers/gemini.ts,
                                bots/providers/types.ts]
bots/guard.ts               -> [clock.ts, bots/defaults.ts, bots/providers/types.ts, bots/providers/utils.ts]
bots/prompts.ts             -> [cards.ts, bots/heuristics/difficulty.ts, bots/heuristics/scoring.ts,
                                bots/providers/types.ts]
bots/providers/anthropic.ts -> [bots/defaults.ts, bots/providers/types.ts, bots/providers/utils.ts]
bots/providers/gemini.ts    -> [bots/defaults.ts, bots/providers/types.ts, bots/providers/utils.ts]
bots/providers/utils.ts     -> [clock.ts]
bots/providers/types.ts     -> []
bots/defaults.ts            -> []

bots/heuristics/index.ts    -> [clue.ts, difficulty.ts, grammar.ts, lexicon.ts, pick.ts,
                                scoring.ts, templates.ts, text.ts]
bots/heuristics/clue.ts     -> [cards.ts, difficulty.ts, grammar.ts, lexicon.ts, scoring.ts,
                                templates.ts, text.ts]
bots/heuristics/pick.ts     -> [cards.ts, difficulty.ts, scoring.ts]
bots/heuristics/scoring.ts  -> [cards.ts, lexicon.ts, text.ts]
bots/heuristics/templates.ts-> [grammar.ts, text.ts]
bots/heuristics/grammar.ts  -> [lexicon.ts]
bots/heuristics/text.ts     -> [lexicon.ts]
bots/heuristics/difficulty.ts -> [bots/defaults.ts]
bots/heuristics/lexicon.ts  -> []

config.ts                   -> [bots/defaults.ts, env.ts]
cards.ts                    -> [config.ts]
supabase.ts                 -> [clock.ts, config.ts]
premium.ts                  -> [clock.ts, config.ts, supabase.ts]
http-security.ts            -> [rate-limiter.ts]
rate-limiter.ts             -> [clock.ts]
sentry.ts                   -> [env.ts]
env.ts                      -> []
clock.ts                    -> []
```

### Test modules (`file -> [local imports]`)

```text
test-helpers.ts             -> [bot-brain.ts, cards.ts, clock.ts, room-manager.ts]
bot-brain.test.ts           -> [bot-brain.ts, bots.ts, bots/providers/gemini.ts, cards.ts, config.ts]
bots/guard.test.ts          -> [bots/guard.ts]
bots/providers.test.ts      -> [bots/prompts.ts, bots/providers/anthropic.ts, bots/providers/gemini.ts]
bots/runner.test.ts         -> [bots.ts, config.ts, bots/brain.ts, bots/runner.ts]
premium.test.ts             -> [premium.ts]
supabase.test.ts            -> [test-helpers.ts, supabase.ts]
server.integration.test.ts  -> [app.ts, cards.ts, supabase.ts, test-helpers.ts]
server.audit.test.ts        -> [app.ts, cards.ts, rate-limiter.ts, sentry.ts, supabase.ts, test-helpers.ts]
```

### Key graph observations

- `bot-brain.ts` is an unused-externally re-export barrel still sitting between `app.ts` / `room-manager.ts` / tests and `bots/brain.ts`.
- `bots.ts` sits at top-level `src/` yet imports into `bots/heuristics/text.ts` while `bots/runner.ts` reaches back out to `../bots.ts`.
- `rooms/session-store.ts` and `rooms/match-recorder.ts` only depend on `rooms/types.ts` because of a single `TypedSocket` param (`socket.id`) and a shared mutable `room.gamePersisted` flag respectively.

---

## Findings (Grouped by Fix, Ranked by Value)

### Fix 1 — Unify bot module boundaries & config wiring

Delete `apps/server/src/bot-brain.ts`, move `apps/server/src/bots.ts` into `apps/server/src/bots/`, pass `config.bots.ai` once into `BotBrain` (or a provider factory) so provider/model resolution happens in one place, remove the legacy `client?: BotAnthropicClient` test escape hatch, and trim dead re-exports/pass-through wrappers.

1. **[SURPLUS] Compatibility barrel `bot-brain.ts` has no external callers.**
   - `apps/server/src/bot-brain.ts:1-25`:
     `export { BotBrain, type BotBrainOptions, ... } from './bots/brain.js';`
   - Nothing outside `apps/server/src` imports it; only `app.ts:15`, `room-manager.ts:32`, `test-helpers.ts:9`, and `bot-brain.test.ts:8-20` still route through it (`bots/runner.ts:14` already imports `./brain.js` directly). Of its 22 re-exports, 11 are unused or test-only.

2. **[HIDDEN LINK] Bot code split across `src/bots.ts` and `src/bots/`.**
   - `apps/server/src/bots.ts:3`: `import { normalizeClueForDedup } from './bots/heuristics/text.js';`
   - `apps/server/src/bots/runner.ts:12`: `import { computeStaggeredBotDelaysMs } from '../bots.js';`
   - `bots.ts` reaches into `bots/` while `bots/runner.ts` reaches back out to `../bots.ts`. Moving `pickBotName`/`pickPreferredBotAvatar`/`computeStaggeredBotDelaysMs` into `apps/server/src/bots/` keeps everything that changes together in one folder.

3. **[SURPLUS] Pass-through re-export in `bots.ts`.**
   - `apps/server/src/bots.ts:5`: `export { normalizeClueForDedup };`
   - Zero production callers; imported only by `bot-brain.test.ts:21` and `bots/runner.test.ts:5`.

4. **[HIDDEN LINK] Provider/model selection and clamping duplicated between `config.ts` and `bots/brain.ts` (and subtly divergent).**
   - `apps/server/src/config.ts:259-260`:
     `const provider = resolveBotAiProvider({ enabled, geminiApiKey, anthropicApiKey });`
     `const model = provider === 'gemini' ? geminiModel : anthropicModel;`
   - `apps/server/src/app.ts:118-131` ignores `config.bots.ai.provider` and `config.bots.ai.model` (which have zero production readers) and unpacks 10 raw fields into `new BotBrain({ apiKey, model, geminiApiKey, geminiModel, ... })`.
   - `apps/server/src/bots/brain.ts:125-164` re-runs `resolveBotAiProvider`, re-clamps `timeoutMs`, and diverges when `enabled === false` with `geminiApiKey` set (`config.ts:260` resolves `anthropicModel`, while `bots/brain.ts:133-134` resolves `geminiModel`).

5. **[SPECIAL CASE] Legacy `client?: BotAnthropicClient` escape hatch on `BotBrain`.**
   - `apps/server/src/bots/brain.ts:93, 144-148`:
     `if (options.client) { this.provider = createAnthropicProvider({ client: options.client, model: anthropicModel }); ... }`
   - Never passed in production (`app.ts:118-131` uses `provider: options.botProvider`); exists solely for `bot-brain.test.ts`, coupling `BotBrain` construction to Anthropic SDK internals even though `BotAiProvider` already abstracts providers.

6. **[SURPLUS] Dead pass-through methods & never-varied options on `BotBrain` and `BotAiGuard`.**
   - `apps/server/src/bots/brain.ts:179-185`: `getGlobalHourlyAiCallCount()` and `isCircuitOpen()` have zero callers anywhere (production or test).
   - `apps/server/src/bots/brain.ts:94`: `BotBrainOptions.guard?: BotAiGuard` is never passed anywhere.
   - `apps/server/src/bots/brain.ts:217-250`: `public fallback(...)` has no external callers and duplicates the heuristic closures in `chooseClue`/`chooseDecoys`/`chooseVote` (`brain.ts:438-439, 471-472, 499-500`).
   - `apps/server/src/bots/guard.ts:69-72`: `globalWindowMs` and `maxRetryAfterMs` are never passed anywhere; `rateLimitBackoffMs` and `authCooldownMs` are only passed in `bots/guard.test.ts:59-60` with the exact built-in defaults.

7. **[SURPLUS] Unused barrel/constant re-exports across `config.ts`, `bots/heuristics/index.ts`, and `bots/heuristics/difficulty.ts`.**
   - `apps/server/src/config.ts:25-43`: re-exports 17 `DEFAULT_BOT_*` constants/types with zero production importers (imported only by tests for constant-equality asserts).
   - `apps/server/src/bots/heuristics/difficulty.ts:82-98`: `VOTE_JITTER_BY_DIFFICULTY` is completely dead (`0` callers); `DECOY_JITTER_BY_DIFFICULTY` and `VOTE_MISREAD_CHANCE_BY_DIFFICULTY` have zero production callers.
   - `apps/server/src/bots/heuristics/index.ts:1-29`: re-exports 28 symbols when production (`bots/brain.ts`, `bots/runner.ts`) imports only 7.

---

### Fix 2 — Complete Batch-T server test cleanup

Remove imported-constant tautologies, production-data statistical assertions, duplicate provider wire tests, internal counter probes, and wall-clock sleeps from the server test suite, and add the missing stale-phase test in `bots/runner.test.ts`.

1. **[TEST] Imported-constant tautologies and env-sensitive config asserts.**
   - `apps/server/src/bot-brain.test.ts:723-741` and `apps/server/src/bots/runner.test.ts:160-192`:
     `expect(cfg.bots.ai.maxCallsPerRoom).toBe(DEFAULT_BOT_AI_MAX_CALLS_PER_ROOM);`
     `expect(cfg.bots.delays.clue.min).toBe(DEFAULT_BOT_CLUE_DELAY_MIN_MS);` (repeated across 11 `DEFAULT_BOT_*` constants). Restates the implementation and reads live `process.env` without isolating `BOT_DELAY_*` / `BOT_AI_MAX_*`.
   - `apps/server/src/bot-brain.test.ts:221`: `expect(HEURISTIC_CLUE_TEMPLATE_COUNT).toBeGreaterThanOrEqual(150);` (sole consumer of `HEURISTIC_CLUE_TEMPLATE_COUNT`).
   - `apps/server/src/bot-brain.test.ts:265-269, 305-306`: asserts internal constants `VOTE_MISREAD_CHANCE_BY_DIFFICULTY` and `DECOY_JITTER_BY_DIFFICULTY` (which have no production callers).

2. **[TEST] Statistical threshold tests coupled to live production card descriptions (`assets/cards/descriptions.json`).**
   - `apps/server/src/bot-brain.test.ts:223-262`: loads `../../../assets/cards/descriptions.json` with hardcoded LCG seed `1337` and asserts `expect(foundByVoter).toBeGreaterThanOrEqual(25)`.
   - `apps/server/src/bot-brain.test.ts:308-339`: loads `assets/cards/descriptions.json` with hardcoded seed `9001` and asserts `measureKeywordLeak('easy') > 0.25`, `normal < 0.1`, `hard < 0.02`. Content edits to production card descriptions can break unit tests; test difficulty rules deterministically against the fixture catalog instead.

3. **[TEST] Unverified behaviour claim in `bots/runner.test.ts`.**
   - `apps/server/src/bots/runner.test.ts:72-127`: named `'schedules bots, respects thinking delay, pauses when no human is connected, and guards against stale phases'`, but never advances or mutates the phase while a bot task is in flight — deleting `if (state.roundNumber !== expectedRound || state.phase !== expectedPhase)` at `apps/server/src/bots/runner.ts:331` leaves this test green.

4. **[TEST] Duplicate Anthropic SDK wire assertions through `BotBrain`.**
   - `apps/server/src/bot-brain.test.ts:356-440` asserts `max_tokens: 1024`, `output_config.effort`, `output_config.format.type`, `cache_control`, and `maxRetries: 0` via the legacy `client` option, duplicating `apps/server/src/bots/providers.test.ts:121-160`. Testing `BotBrain` against a fake `BotAiProvider` removes the duplication and unblocks deleting `BotBrainOptions.client`.

5. **[TEST] Internal call-counter assertion in `server.audit.test.ts`.**
   - `apps/server/src/server.audit.test.ts:674, 681`:
     `expect(server.botBrain.getRoomAiCallCount(roomId)).toBeGreaterThan(0);`
     `expect(server.botBrain.getRoomAiCallCount(roomId)).toBe(0);`
   - Sole caller of `getRoomAiCallCount` in the repository; verifying that a tight `maxCallsPerRoom` cap is exhausted in match 1 and allows AI calls again after `playAgain` tests the actual behaviour instead of internal state.

6. **[TEST] Wall-clock `setTimeout` sleep in `server.audit.test.ts`.**
   - `apps/server/src/server.audit.test.ts:1544`:
     `await new Promise<void>((resolve) => setTimeout(resolve, 40));`
   - Forced by `app.ts:431`'s uninjected 25ms `setTimeout` in `stop()`.

---

### Fix 3 — Complete `ServerClock` injection & remove duplicate timeout/retry special cases

Keep a single timeout path in `createAccessTokenVerifier` (drop `app.ts`'s duplicate wrapper), drive persistence retries and `MatchRecorder.drain` through `ServerClock`, and remove Gemini's unclocked duplicate timeout timer and ad-hoc 503 retry sleep.

1. **[HIDDEN LINK] Duplicated JWT verifier timeout wrapper in `app.ts` for one test.**
   - `apps/server/src/app.ts:54, 80-104, 145-157` (`wrapVerifierWithTimeout` + `CreateServerOptions.verifyAccessTokenTimeoutMs`) duplicates the exact `Promise.race` + `clock.setTimeout` logic already in `apps/server/src/supabase.ts:383-419`.
   - `verifyAccessTokenTimeoutMs` is never set in production and exists only for `server.audit.test.ts:936`. Injecting a `createAccessTokenVerifier` with a fake client (or passing a fake `supabaseClient`) tests the real verifier timeout without maintaining two copies.

2. **[SPECIAL CASE] Test-only `sleep` injection alongside `ServerClock` in `supabase.ts`.**
   - `apps/server/src/supabase.ts:91, 94, 436`:
     `clock?: ServerClock;` / `sleep?: (ms: number) => Promise<void>;` / `const sleep = options.sleep ?? createClockSleep(clock);`
   - `sleep` is only used by `supabase.test.ts:314, 343, 376`, which already imports `ManualClock` (`supabase.test.ts:4`).

3. **[SPECIAL CASE] Unclocked duplicate timeout signal + one-provider 503 retry/sleep in `gemini.ts` and `providers/utils.ts`.**
   - `apps/server/src/bots/providers/gemini.ts:77-78`:
     `const timeout = createTimeoutAbortSignal(completeOptions.timeoutMs);`
     Creates a second timeout timer on `systemClock` even though `BotAiGuard.run` (`bots/guard.ts:207-210`) already created a `clock`-backed timeout `AbortSignal` and passed it in `completeOptions.signal`.
   - `apps/server/src/bots/providers/gemini.ts:102-109`:
     `if (res.status === 503) { ... await sleepWithSignal(backoffMs, combinedSignal); res = await fetchImpl(GEMINI_CHAT_URL, init); }`
     Hardcoded single-status-code retry + sleep inside one provider (while `anthropic.ts:143, 172` uses `maxRetries: 0` and falls back fast to heuristics), and `bots/providers/utils.ts:17, 46` uses raw `Date.now()` / `setTimeout` instead of `ServerClock`.

4. **[SPECIAL CASE] Uninjected `setTimeout` in `MatchRecorder.drain` and `app.ts` `stop()`.**
   - `apps/server/src/rooms/match-recorder.ts:67`: `timer = setTimeout(resolve, timeoutMs);` (ignores `ServerClock` used by every other `rooms/*` module).
   - `apps/server/src/app.ts:431`: `await new Promise<void>((resolve) => setTimeout(resolve, 25));` (hardcoded 25ms wall-clock sleep in `stop()`).

---

### Fix 4 — Tighten `RoomManager` / `rooms/*` boundaries and engine rule ownership

Move host-transfer mutation and `kickPlayer`'s phase check into `@trickit/game-engine`, let `MatchRecorder` own its persisted-room set via `clearRoom(roomId)`, pass `socketId: string` to `SessionStore.findReattachTarget`, and remove single-caller/dead code in `RoomManager`, `BotRunner`, and `SocketGateway`.

1. **[HIDDEN LINK] Game-state mutations and phase rules split between `@trickit/game-engine` and `apps/server`.**
   - `apps/server/src/rooms/session-store.ts:36-49, 312-347`: `transferHostImmutable` reconstructs `GameState.players` (`isHost: true, isReady: true`) inside the server's session store, duplicating host-selection/mutation rules from `packages/game-engine/src/engine.ts:440-450`.
   - `apps/server/src/room-manager.ts:584-588`:
     `const isKickablePhase = isLobbyPhase(room.state.phase) || room.state.phase === 'GAME_RESULTS';`
     Enforces a game rule in `RoomManager` that `packages/game-engine/src/engine.ts:618-632` (`kickPlayer`) omits, whereas `addBot`/`removeBot` enforce their phase checks in `game-engine`.

2. **[HIDDEN LINK] Shared mutable `room.gamePersisted` flag across `RoomManager` and `MatchRecorder`.**
   - `apps/server/src/rooms/match-recorder.ts:21, 32`: reads and mutates `room.gamePersisted = true;` on `RoomRecord`.
   - `apps/server/src/room-manager.ts:191, 302, 416`: resets `gamePersisted = false` in three separate places (`startGame`, `commit(resetRoom)`, `createRoom`).
   - Letting `MatchRecorder` own `private readonly persistedRoomIds = new Set<string>()` with `clearRoom(roomId)` (matching `PhaseScheduler`, `SessionStore`, `BotRunner`, `BotBrain`) removes `gamePersisted` from `RoomRecord` and drops `MatchRecorder`'s import of `rooms/types.ts`.

3. **[NEEDLESS LINK] `SessionStore.findReattachTarget` takes `TypedSocket` solely for `socket.id`.**
   - `apps/server/src/rooms/session-store.ts:4, 108, 138`:
     `import type { TypedSocket } from './types.js';` ... `const current = this.socketToMembership.get(socket.id);`
   - Every other `SessionStore` method takes `socketId: string`; changing `findReattachTarget` to take `socketId: string` eliminates `SessionStore`'s dependency on `rooms/types.ts` and Socket.IO types.

4. **[NEEDLESS LINK] Unused `expectedPhase` parameter on `BotRunnerRoomAdapter.applyState`.**
   - `apps/server/src/bots/runner.ts:49, 371`: `applyState(roomId: string, nextState: GameState, expectedPhase: BotActionPhase): void;`
   - `apps/server/src/room-manager.ts:149`: `applyState: (roomId, nextState) => {` ignores `expectedPhase`; it exists only so `bots/runner.test.ts:99-101` can record `appliedPhases`.

5. **[SPECIAL CASE] Single-caller `CommitOptions.isNewRoom` flag.**
   - `apps/server/src/room-manager.ts:77, 286, 431`:
     `const prevPublicKey = options.isNewRoom ? null : publicSummaryKey(room.state);`
     Passed only by `createRoom` (`this.commit(room, () => true, { isNewRoom: true })`) with a dummy no-op mutator.

6. **[SURPLUS] Dead branch in `handleKickPlayer` and unused `removedAny` return field.**
   - `apps/server/src/room-manager.ts:590-591, 609-611`: `targetWasHost` can never be true after `kickPlayer(r.state, playerId, targetPlayerId)` succeeds (caller must be host and cannot kick self, and a room has at most one host).
   - `apps/server/src/rooms/session-store.ts:261, 283`: `pruneExpiredGhosts` returns `{ state, removedAny }`, but both callers (`room-manager.ts:244, 298`) ignore `removedAny`.

7. **[SPECIAL CASE] Inconsistent legacy `findAck` shim on 3 of 6 ack-only events.**
   - `apps/server/src/rooms/socket-gateway.ts:32-35, 205, 241, 247`: `findAck(args)` scans variadic args on `host:add_bot`, `game:next_round`, and `game:play_again` for older clients sending an ignored leading payload, while `room:leave`, `room:list_public`, and `room:start_game` (`lines 152, 169, 193`) take `(ack)` directly. `@trickit/shared` and `apps/web` already send `(ack)` on all 6 events.

---

### Fix 5 — Stop silently swallowing payment/auth/bot errors & replace module-global client IP `WeakMap` with `socket.data`

Log/report errors in the payment webhook, auth middleware, `isPremium`, and `BotRunner.startTask`, and store `clientIp` on `socket.data` instead of a module-level `WeakMap` in `http-security.ts`.

1. **[SPECIAL CASE] Swallowed exceptions on `/api/premium/webhook`.**
   - `apps/server/src/app.ts:329-331`:
     `await premium.confirmTransaction(transactionId).catch(() => undefined);`
     `res.json({ ok: true });`
   - Swallows BML/Supabase failures with no logging or Sentry capture and returns HTTP 200 so the payment gateway will not retry failed confirmations.

2. **[SPECIAL CASE] Swallowed exceptions in Socket.IO auth middleware and `premium.isPremium`.**
   - `apps/server/src/app.ts:256-263`:
     `.catch(() => { socket.data.userId = undefined; })` — swallows unexpected errors without logging, and if `premium.isPremium(userId)` throws, wipes an already-verified `socket.data.userId`.
   - `apps/server/src/premium.ts:112`:
     `const until = await getPremiumUntil(userId).catch(() => null);` — silently treats Supabase errors as non-premium with no logging.

3. **[SPECIAL CASE] Unhandled promise rejection path in `BotRunner.startTask`.**
   - `apps/server/src/bots/runner.ts:306-314`:
     `void runDecision().then((decision) => { ... });`
   - Unlike `applyDecision` (`runner.ts:372-377`), `runDecision()` has no `.catch(...)` forwarding unexpected rejections to `this.onError`.

4. **[HIDDEN LINK] Module-global `socketClientIps` `WeakMap` instead of `socket.data`.**
   - `apps/server/src/http-security.ts:62-80`: `const socketClientIps = new WeakMap<object, string>();`
   - `apps/server/src/app.ts:212` writes `setSocketClientIp(socket, ip)` into that module global, and `apps/server/src/rooms/socket-gateway.ts:119, 136, 154, 171, 293, 344` reads it back via `getSocketClientIp(socket)`. `@trickit/shared`'s `SocketData` (`socket.data`) already holds per-socket connection state (`userId`, `isPremium`, `hasViewKey`); storing `clientIp` there removes the hidden cross-module global.

---

### Fix 6 — Trim stale config/placeholder duplication and minor restating comments

Remove duplicated default values from `.env.example`, drop obsolete `.env.example` placeholder checks in `supabase.ts`, share one path resolver between `config.ts` and `cards.ts`, and trim the few remaining restating comments.

1. **[HIDDEN LINK] `.env.example` still duplicates 20 default values owned by `config.ts` / `bots/defaults.ts`.**
   - `.env.example:18-27` (`RECONNECT_GRACE_MS=90000`, `HOST_GRACE_MS=15000`, `MAX_ACTIVE_ROOMS=200`, etc.), `.env.example:35-42` (`GEMINI_MODEL=gemini-3.8-flash`, `BOT_AI_MODEL=claude-haiku-5-5`, `BOT_AI_MAX_CALLS_PER_ROOM=300`, etc.), and `.env.example:65-66` (`BML_MODE=sandbox`, `SITE_URL=...`) duplicate defaults from `config.ts` and `bots/defaults.ts` even though the file header says built-in defaults live in `config.ts`.

2. **[SPECIAL CASE] Stale `.env.example` placeholder string checks and unused exports in `supabase.ts`.**
   - `apps/server/src/supabase.ts:129, 144`:
     `if (url.includes('your-project-id.supabase.co')) { return false; }`
     `return key !== 'your-supabase-service-role-key' && key.length >= 16;`
   - Those placeholder strings no longer match `.env.example:47-49` (`https://<project-ref>.supabase.co`, blank key). Both `isConfiguredSupabaseUrl` and `isConfiguredServiceKey` are exported with zero external callers, and `supabase.test.ts:269-275` tests the stale strings.

3. **[HIDDEN LINK] Duplicated relative-path resolution and `isAbsolute` guards between `config.ts` and `cards.ts`.**
   - `apps/server/src/config.ts:135-185`: `resolveCardManifestPath` and `resolveCardDescriptionsPath` duplicate the `[cwd, SERVER_ROOT, REPO_ROOT]` `existsSync` loop.
   - `apps/server/src/cards.ts:47-50, 91-94`: repeats `manifestPath && isAbsolute(manifestPath)` / `descriptionsPath && isAbsolute(descriptionsPath)` before calling `config.ts`'s resolvers, which already check `isAbsolute`.

4. **[COMMENT] Remaining comments that restate adjacent code.**
   - `apps/server/src/bots/defaults.ts:15, 50` and `apps/server/src/bots/brain.ts:84`: restate Gemini-over-Anthropic precedence three times right next to the 6-line `resolveBotAiProvider` function.
   - `apps/server/src/rooms/session-store.ts:119, 128, 137`: `// 1. Reconnection via persistent reconnectToken`, `// 2. Same verified signed-in account...`, `// 3. Same socket re-joining...` restate the `if` conditions directly below them.

---

## Summary

### Findings per category

| Category | Count |
|---|---:|
| SPECIAL CASE | 10 |
| HIDDEN LINK | 8 |
| TEST | 6 |
| SURPLUS | 5 |
| NEEDLESS LINK | 2 |
| COMMENT | 1 |
| **Total** | **32** |

### Top 5 fixes

1. **Unify bot module boundaries & config wiring** — delete `bot-brain.ts`, move `bots.ts` into `bots/`, pass `config.bots.ai` once into `BotBrain`, drop the legacy `client` escape hatch and dead wrappers/barrels.
2. **Complete Batch-T server test cleanup** — remove imported-constant tautologies, live `descriptions.json` statistical thresholds, duplicate Anthropic wire tests, internal call-count probes, and wall-clock sleeps; add the missing stale-phase test in `bots/runner.test.ts`.
3. **Complete `ServerClock` injection & drop duplicate timeout/retry paths** — remove `wrapVerifierWithTimeout`, `GamePersistenceOptions.sleep`, Gemini's duplicate unclocked timeout + 503 sleep/retry, and raw `setTimeout` calls in `MatchRecorder.drain` and `app.ts:stop()`.
4. **Tighten `RoomManager` / `rooms/*` & engine boundaries** — move host-transfer mutation and `kickPlayer` phase rules to `@trickit/game-engine`, move `gamePersisted` ownership into `MatchRecorder`, pass `socketId` to `SessionStore.findReattachTarget`, and remove `applyState`'s unused `expectedPhase`, `isNewRoom`, `targetWasHost`, `removedAny`, and the inconsistent `findAck` shim.
5. **Fix swallowed errors & replace the module-global client IP `WeakMap`** — log/handle failures on `/api/premium/webhook`, Socket.IO auth middleware, `premium.isPremium`, and `BotRunner.startTask`, and store `clientIp` on `socket.data`.
