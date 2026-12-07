# Final Re-Check — Packages, Scripts, Workflows, Root Config & Cross-Cutting Links

- **Mode**: Read-only structural review (post-refactor `docs/refactor/README.md` Loop step)
- **Scope**: `packages/shared/**`, `packages/game-engine/**`, `scripts/**`, `.github/workflows/**`, root config (`package.json`, `pnpm-workspace.yaml`, `tsconfig.base.json`, `render.yaml`, `.env.example`), and cross-cutting links into `apps/server/**` and `apps/web/**`
- **Summary**: **24 concrete findings** (**11** `HIDDEN LINK`, **5** `SURPLUS`, **4** `SPECIAL CASE`, **3** `NEEDLESS LINK`, **1** `TEST`) grouped under **6 ranked fixes**. Package-level dependency direction and package encapsulation (`@trickit/shared < @trickit/game-engine < apps/server`, `@trickit/shared < apps/web`, 0 deep imports into package internals) are **clean**.

---

## 1. Dependency Graphs (Scripted via TypeScript Compiler API)

### 1.1 Package-Level Dependency Graph

```text
@trickit/shared        -> (external: zod)
@trickit/game-engine   -> @trickit/shared (external: node:crypto)
@trickit/server        -> @trickit/shared, @trickit/game-engine
@trickit/web           -> @trickit/shared
@trickit/web-e2e       -> @trickit/shared, @trickit/web (relative ../src/lib/{test-ids,storage}, ../src/components/board/boardMath)
scripts/*              -> (standalone Node ESM; sharp, node:*)
```

- **Dependency direction violations across workspace packages**: **0**
- **Deep imports into `@trickit/shared/*` or `@trickit/game-engine/*`**: **0**
- **Internal cycles inside `packages/shared/src/`**: **2** type-only cycles (`rules.ts <-> types.ts`, `types.ts <-> events.ts`) — see Fix 2.

### 1.2 File-Level Dependency Graph (Packages, Scripts & Cross-Package Edges)

```text
packages/shared/src/
  index.ts   -> ./rules.ts, ./types.ts, ./schemas.ts, ./events.ts
  rules.ts   -> ./types.ts                            [CYCLE 1 with types.ts]
  types.ts   -> ./rules.ts, ./events.ts               [CYCLE 1 & CYCLE 2]
  schemas.ts -> zod, ./rules.ts, ./types.ts
  events.ts  -> ./types.ts, ./schemas.ts              [CYCLE 2 with types.ts]

packages/game-engine/src/
  index.ts       -> ./engine.ts
  engine.ts      -> node:crypto, @trickit/shared
  engine.test.ts -> vitest, ./engine.ts

scripts/
  backup-supabase.mjs          -> node:child_process, node:fs, node:path, node:url
  import-cards.mjs             -> node:crypto, node:fs/promises, node:path, node:url, sharp
  import-deck.mjs              -> node:crypto, node:fs/promises, node:path, node:url, sharp
  upload-cards-to-supabase.mjs -> node:fs/promises, node:path, node:url

apps/server/src/ -> packages (20 prod files, 6 test files):
  app.ts                      -> @trickit/shared
  bots.ts                     -> @trickit/game-engine, @trickit/shared
  bots/brain.ts               -> @trickit/game-engine, @trickit/shared
  bots/heuristics/clue.ts     -> @trickit/game-engine, @trickit/shared
  bots/heuristics/difficulty.ts -> @trickit/shared
  bots/heuristics/grammar.ts  -> @trickit/shared
  bots/heuristics/pick.ts     -> @trickit/game-engine, @trickit/shared
  bots/heuristics/scoring.ts  -> @trickit/shared
  bots/heuristics/text.ts     -> @trickit/shared
  bots/prompts.ts             -> @trickit/game-engine, @trickit/shared
  bots/providers/gemini.ts    -> @trickit/game-engine
  bots/runner.ts              -> @trickit/game-engine, @trickit/shared
  cards.ts                    -> @trickit/shared
  premium.ts                  -> @trickit/shared
  room-manager.ts             -> @trickit/game-engine, @trickit/shared
  rooms/phase-scheduler.ts    -> @trickit/game-engine
  rooms/session-store.ts      -> @trickit/game-engine
  rooms/socket-gateway.ts     -> @trickit/game-engine, @trickit/shared
  rooms/types.ts              -> @trickit/game-engine, @trickit/shared
  supabase.ts                 -> @trickit/shared
  (tests: bot-brain.test.ts, bots/runner.test.ts, server.audit.test.ts,
          server.integration.test.ts, supabase.test.ts, test-helpers.ts)

apps/web/src/ -> packages (50 prod files, 9 test/fixture files, 1 e2e file):
  All 60 files import ONLY @trickit/shared (0 imports of @trickit/game-engine, 0 imports of zod).
  app/{account,layout,manifest,page,premium,rooms,settings} -> @trickit/shared
  components/{AvatarBadge,CardTile,FantasyAtmosphere,FirstGameGuide,GameModeToggles,
              HowToPlayModal,RoomChatPanel,ScoreboardPanel,StorySoFarRecap,VesperCompanion} -> @trickit/shared
  components/board/{BoardLegend,BoardToken,LanternTrailBoard,boardMath} -> @trickit/shared
  components/room/{ActiveRoom,CluePanel,GameResultsPanel,HostSettingsForm,LobbyPanel,
                   MobileDrawer,MobilePlayerStrip,RoomEntryGate,RoomHeader,RoomSidebar,
                   RoundResultsPanel,SubmissionPanel,VotePanel,useLiveRoundTransition,useRoundSelection} -> @trickit/shared
  components/ui/{AvatarPicker,PlayerChip} -> @trickit/shared
  lib/{bot-thinking,cards,game-store,identity,round-history,round-transition,
       share-results-model,socket-ack,table-effects,turn-nudge,turn,vesper} -> @trickit/shared
  (tests/e2e: lib/{bot-thinking,cards,identity,room-terminal,round-history,share-results,turn,vesper}.test.ts,
              lib/test-fixtures.ts, e2e/modes.spec.ts)
```

---

## 2. Export Consumer Tables (Every Export in `@trickit/shared` & `@trickit/game-engine`)

Counts represent distinct consumer files outside the defining file: **Prod** = non-test files in other packages/apps; **Test** = `*.test.ts`, `*.spec.ts`, `test-helpers.ts`, `test-fixtures.ts`, `e2e/*`; **Internal** = other non-test files inside the same package (excluding the barrel `index.ts`).

### 2.1 `@trickit/shared` exports (81)

| Export | Kind | Defined | Prod | Test | Internal | Prod Consumers | Notes |
|---|---|---|---:|---:|---:|---|---|
| `SessionJoinResult` | interface | `events.ts:21` | 3 | 2 | 0 | server(2), web(1) |  |
| `ClientToServerEvents` | interface | `events.ts:29` | 3 | 1 | 0 | server(2), web(1) |  |
| `ROOM_GONE_CODES` | const | `events.ts:67` | 0 | 1 | 0 | — | Test-only (`room-terminal.test.ts`); web hardcodes switch |
| `RoomGoneCode` | type | `events.ts:73` | 0 | 0 | 0 | — | Unused; `room-terminal.ts` ignores it |
| `isRoomGoneCode` | function | `events.ts:75` | 0 | 0 | 0 | — | Unused; `room-terminal.ts` ignores it |
| `GameErrorCode` | type | `events.ts:79` | 1 | 0 | 0 | engine(1) |  |
| `RoomErrorCode` | type | `events.ts:109` | 2 | 0 | 1 | server(2) |  |
| `SocketHandshakeAuth` | interface | `events.ts:119` | 3 | 0 | 0 | server(2), web(1) |  |
| `SocketData` | interface | `events.ts:125` | 2 | 0 | 0 | server(2) |  |
| `ServerToClientEvents` | interface | `events.ts:131` | 3 | 1 | 0 | server(2), web(1) |  |
| `MIN_PLAYERS` | const | `rules.ts:3` | 9 | 0 | 1 | web(8), engine(1) |  |
| `MAX_PLAYERS` | const | `rules.ts:4` | 6 | 0 | 1 | web(5), engine(1) |  |
| `FREE_MAX_PLAYERS` | const | `rules.ts:6` | 1 | 0 | 0 | engine(1) |  |
| `PREMIUM_PRICE_LAARI` | const | `rules.ts:8` | 2 | 0 | 0 | server(1), web(1) |  |
| `PREMIUM_CURRENCY` | const | `rules.ts:9` | 2 | 0 | 0 | server(1), web(1) |  |
| `PREMIUM_DAYS` | const | `rules.ts:10` | 2 | 0 | 0 | server(1), web(1) |  |
| `getMaxPlayersCap` | function | `rules.ts:12` | 3 | 0 | 0 | web(2), engine(1) |  |
| `DISPLAY_NAME_MAX_LENGTH` | const | `rules.ts:17` | 5 | 0 | 1 | web(5) |  |
| `ROOM_NAME_MAX_LENGTH` | const | `rules.ts:18` | 2 | 0 | 1 | web(2) |  |
| `CLUE_MAX_LENGTH` | const | `rules.ts:19` | 4 | 1 | 1 | server(3), web(1) |  |
| `CHAT_MAX_LENGTH` | const | `rules.ts:20` | 1 | 0 | 1 | web(1) |  |
| `ROOM_CODE_MAX_LENGTH` | const | `rules.ts:21` | 1 | 0 | 0 | web(1) |  |
| `ROOM_CODE_PATTERN` | const | `rules.ts:22` | 0 | 0 | 1 | — | Internal to `schemas.ts` only |
| `SETTINGS_LIMITS` | const | `rules.ts:24` | 2 | 0 | 1 | web(1), engine(1) |  |
| `BOT_DIFFICULTIES` | const | `rules.ts:30` | 2 | 0 | 1 | web(1), engine(1) |  |
| `BotDifficulty` | type | `rules.ts:31` | 6 | 0 | 1 | server(5), web(1) |  |
| `DEFAULT_AVATAR_ID` | const | `rules.ts:33` | 6 | 2 | 1 | web(6) |  |
| `CARD_DECKS` | const | `rules.ts:35` | 2 | 1 | 0 | web(1), engine(1) |  |
| `DeckId` | type | `rules.ts:40` | 1 | 0 | 1 | web(1) |  |
| `DECK_IDS` | const | `rules.ts:41` | 1 | 0 | 1 | web(1) |  |
| `isCardInDeck` | function | `rules.ts:43` | 1 | 1 | 0 | engine(1) |  |
| `BLITZ_TURN_SECONDS` | const | `rules.ts:47` | 1 | 0 | 0 | web(1) |  |
| `getTurnSeconds` | function | `rules.ts:49` | 3 | 0 | 0 | web(2), engine(1) |  |
| `canFormTeams` | function | `rules.ts:53` | 2 | 0 | 0 | web(1), engine(1) |  |
| `isLobbyPhase` | function | `rules.ts:57` | 9 | 0 | 0 | server(1), web(7), engine(1) |  |
| `isMidRoundPhase` | function | `rules.ts:61` | 2 | 0 | 0 | web(1), engine(1) |  |
| `isResultsPhase` | function | `rules.ts:70` | 2 | 0 | 0 | web(1), engine(1) |  |
| `sanitizeText` | function | `schemas.ts:21` | 7 | 1 | 0 | server(6), web(1) |  |
| `playerNameSchema` | const | `schemas.ts:46` | 0 | 1 | 0 | — | Test-only (`server.audit.test.ts`); internal to `schemas.ts` |
| `avatarSchema` | const | `schemas.ts:48` | 0 | 0 | 0 | — | Unused externally; internal to `schemas.ts` |
| `roomCodeSchema` | const | `schemas.ts:59` | 0 | 0 | 0 | — | Unused externally; internal to `schemas.ts` |
| `createRoomSchema` | const | `schemas.ts:97` | 1 | 0 | 0 | server(1) |  |
| `joinRoomSchema` | const | `schemas.ts:103` | 1 | 0 | 0 | server(1) |  |
| `updateSettingsSchema` | const | `schemas.ts:110` | 1 | 0 | 0 | server(1) |  |
| `readySchema` | const | `schemas.ts:112` | 1 | 0 | 0 | server(1) |  |
| `submitClueSchema` | const | `schemas.ts:116` | 1 | 0 | 0 | server(1) |  |
| `submitCardsSchema` | const | `schemas.ts:121` | 1 | 0 | 0 | server(1) |  |
| `castVoteSchema` | const | `schemas.ts:131` | 1 | 0 | 0 | server(1) |  |
| `kickPlayerSchema` | const | `schemas.ts:135` | 1 | 0 | 0 | server(1) |  |
| `removeBotSchema` | const | `schemas.ts:139` | 1 | 0 | 0 | server(1) |  |
| `chatMessageSchema` | const | `schemas.ts:143` | 1 | 1 | 0 | server(1) |  |
| `updateProfileSchema` | const | `schemas.ts:147` | 1 | 0 | 0 | server(1) |  |
| `CreateRoomPayload` | type | `schemas.ts:156` | 0 | 0 | 1 | — | Used in `ClientToServerEvents` |
| `JoinRoomPayload` | type | `schemas.ts:157` | 0 | 0 | 1 | — | Used in `ClientToServerEvents` |
| `UpdateSettingsPayload` | type | `schemas.ts:158` | 1 | 0 | 1 | web(1) |  |
| `ReadyPayload` | type | `schemas.ts:159` | 0 | 0 | 1 | — | Used in `ClientToServerEvents` |
| `SubmitCluePayload` | type | `schemas.ts:160` | 0 | 0 | 1 | — | Used in `ClientToServerEvents` |
| `SubmitCardsPayload` | type | `schemas.ts:161` | 0 | 0 | 1 | — | Used in `ClientToServerEvents` |
| `CastVotePayload` | type | `schemas.ts:162` | 0 | 0 | 1 | — | Used in `ClientToServerEvents` |
| `KickPlayerPayload` | type | `schemas.ts:163` | 0 | 0 | 1 | — | Used in `ClientToServerEvents` |
| `RemoveBotPayload` | type | `schemas.ts:164` | 0 | 0 | 1 | — | Used in `ClientToServerEvents` |
| `ChatMessagePayload` | type | `schemas.ts:165` | 0 | 0 | 1 | — | Used in `ClientToServerEvents` |
| `UpdateProfilePayload` | type | `schemas.ts:166` | 0 | 0 | 1 | — | Used in `ClientToServerEvents` |
| `GamePhase` | type | `types.ts:4` | 11 | 2 | 1 | server(2), web(8), engine(1) |  |
| `RoomVisibility` | type | `types.ts:14` | 2 | 0 | 0 | web(2) |  |
| `RoomSettings` | interface | `types.ts:16` | 5 | 0 | 0 | server(1), web(3), engine(1) |  |
| `DEFAULT_ROOM_SETTINGS` | const | `types.ts:30` | 4 | 3 | 0 | web(3), engine(1) |  |
| `CardAsset` | interface | `types.ts:44` | 3 | 0 | 0 | server(2), web(1) |  |
| `AvatarPreset` | interface | `types.ts:54` | 1 | 0 | 0 | web(1) |  |
| `AVATAR_PRESETS` | const | `types.ts:62` | 6 | 1 | 1 | server(2), web(4) |  |
| `PlayerPublicState` | interface | `types.ts:77` | 22 | 4 | 0 | web(21), engine(1) |  |
| `RevealedSubmission` | interface | `types.ts:94` | 1 | 0 | 0 | engine(1) |  |
| `Team` | interface | `types.ts:105` | 2 | 0 | 0 | web(1), engine(1) |  |
| `ScoringOutcome` | type | `types.ts:110` | 2 | 1 | 0 | web(1), engine(1) |  |
| `RoundScoreBreakdown` | interface | `types.ts:112` | 1 | 0 | 0 | engine(1) |  |
| `RoundSummary` | interface | `types.ts:121` | 8 | 2 | 0 | server(1), web(6), engine(1) |  |
| `GameEndReason` | type | `types.ts:132` | 1 | 0 | 0 | engine(1) |  |
| `SanitizedGameState` | interface | `types.ts:134` | 20 | 5 | 1 | web(19), engine(1) |  |
| `PublicRoomSummary` | interface | `types.ts:162` | 5 | 2 | 1 | server(2), web(2), engine(1) |  |
| `ChatMessage` | interface | `types.ts:178` | 5 | 0 | 1 | server(1), web(4) |  |
| `AckResponse` | type | `types.ts:189` | 3 | 1 | 1 | server(1), web(2) |  |

### 2.2 `@trickit/game-engine` exports (37)

| Export | Kind | Defined | Prod | Test | Internal | Prod Consumers | Notes |
|---|---|---|---:|---:|---:|---|---|
| `RngFn` | type | `engine.ts:31` | 7 | 1 | 0 | server(7) |  |
| `defaultRng` | const | `engine.ts:33` | 6 | 0 | 0 | server(6) |  |
| `GameError` | class | `engine.ts:35` | 2 | 1 | 0 | server(2) |  |
| `InternalPlayer` | interface | `engine.ts:45` | 0 | 0 | 0 | — | Required for `.d.ts` signatures |
| `InternalRevealedSubmission` | interface | `engine.ts:60` | 0 | 0 | 0 | — | Required for `.d.ts` signatures |
| `GameState` | interface | `engine.ts:67` | 5 | 3 | 0 | server(5) |  |
| `EngineOptions` | interface | `engine.ts:92` | 0 | 0 | 0 | — | Required for `.d.ts` signatures |
| `PlayerViewOptions` | interface | `engine.ts:99` | 0 | 0 | 0 | — | Required for `.d.ts` signatures |
| `CreateGameOptions` | interface | `engine.ts:103` | 0 | 0 | 0 | — | Required for `.d.ts` signatures |
| `VALID_PHASE_TRANSITIONS` | const | `engine.ts:116` | 0 | 0 | 0 | — | Unused externally; internal to `engine.ts` |
| `assertValidTransition` | function | `engine.ts:136` | 0 | 0 | 0 | — | Unused externally; internal to `engine.ts` |
| `shuffleArray` | function | `engine.ts:146` | 4 | 0 | 0 | server(4) |  |
| `pickRandom` | function | `engine.ts:157` | 3 | 0 | 0 | server(3) |  |
| `getHandSize` | function | `engine.ts:162` | 0 | 0 | 0 | — | Unused externally; internal to `engine.ts` |
| `getRequiredSubmissions` | function | `engine.ts:172` | 2 | 0 | 0 | server(2) |  |
| `getActivePlayers` | function | `engine.ts:179` | 1 | 1 | 0 | server(1) |  |
| `createGameState` | function | `engine.ts:313` | 1 | 2 | 0 | server(1) |  |
| `addPlayer` | function | `engine.ts:365` | 1 | 1 | 0 | server(1) |  |
| `removePlayer` | function | `engine.ts:420` | 2 | 1 | 0 | server(2) |  |
| `setPlayerConnected` | function | `engine.ts:537` | 1 | 1 | 0 | server(1) |  |
| `setPlayerReady` | function | `engine.ts:551` | 1 | 0 | 0 | server(1) |  |
| `updatePlayerProfile` | function | `engine.ts:564` | 1 | 0 | 0 | server(1) |  |
| `updateRoomSettings` | function | `engine.ts:583` | 1 | 1 | 0 | server(1) |  |
| `kickPlayer` | function | `engine.ts:618` | 1 | 1 | 0 | server(1) |  |
| `addBot` | function | `engine.ts:634` | 1 | 2 | 0 | server(1) |  |
| `removeBot` | function | `engine.ts:652` | 1 | 1 | 0 | server(1) |  |
| `startGame` | function | `engine.ts:707` | 1 | 2 | 0 | server(1) |  |
| `submitClue` | function | `engine.ts:762` | 2 | 2 | 0 | server(2) |  |
| `beginVoting` | function | `engine.ts:825` | 1 | 1 | 0 | server(1) |  |
| `submitCards` | function | `engine.ts:838` | 2 | 1 | 0 | server(2) |  |
| `castVote` | function | `engine.ts:1039` | 2 | 1 | 0 | server(2) |  |
| `checkGameEndCondition` | function | `engine.ts:1087` | 0 | 1 | 0 | — | Test-only (`engine.test.ts`); internal to `engine.ts` |
| `nextRound` | function | `engine.ts:1157` | 1 | 1 | 0 | server(1) |  |
| `playAgain` | function | `engine.ts:1189` | 1 | 1 | 0 | server(1) |  |
| `handleTimeoutAction` | function | `engine.ts:1236` | 1 | 1 | 0 | server(1) |  |
| `getPlayerView` | function | `engine.ts:1312` | 1 | 1 | 0 | server(1) |  |
| `getPublicRoomSummary` | function | `engine.ts:1407` | 1 | 0 | 0 | server(1) |  |

---

## 3. Findings Grouped by Fix (Decision-Log Style, Ranked by Value)

### Fix 1 — Own host transfer & kick-phase rules inside `@trickit/game-engine`

**One fix**: Export a single `transferHost(state: GameState, targetPlayerId?: string): GameState` (or `ensureConnectedHost(state: GameState): { state: GameState; changed: boolean }`) from `@trickit/game-engine` built on one `selectHostCandidate(players)` helper shared with `removePlayer`, and move the lobby/post-game kick phase check into `kickPlayer`. `SessionStore` then owns only the host-grace timer and never constructs `GameState` clones directly.

**Problems removed (2)**:

1. **[HIDDEN LINK]** Host selection and host transfer are reimplemented in `SessionStore` with a different fallback rule and a shallow `GameState` copy outside the engine.
   - `apps/server/src/rooms/session-store.ts:36-49`: `function transferHostImmutable(state: GameState, nextHostId: string): GameState { return { ...state, players: state.players.map(...) }; }`
   - `apps/server/src/rooms/session-store.ts:338-346`: `const nextHost = state.players.find((p) => !p.isBot && !p.isSpectator && p.isConnected); ... return { state: transferHostImmutable(state, nextHost.id), changed: true };`
   - `packages/game-engine/src/engine.ts:440-450`: `const candidate = humanPlayers.find((p) => p.isConnected && !p.isSpectator) ?? humanPlayers.find((p) => p.isConnected) ?? humanPlayers[0];`
   - Also redundant invocation: `apps/server/src/room-manager.ts:685` and `:716` call `this.sessions.ensureConnectedHost(...)` inside `commit(...)`, which calls it a second time at `apps/server/src/room-manager.ts:316`.

2. **[HIDDEN LINK]** Kick-phase validation is split across two layers with contradictory rules.
   - `packages/game-engine/src/engine.ts:618-632`: `kickPlayer` performs no phase check at all (and `engine.test.ts:828-838` tests mid-round kicking).
   - `apps/server/src/room-manager.ts:584-588`: `const isKickablePhase = isLobbyPhase(room.state.phase) || room.state.phase === 'GAME_RESULTS'; if (!isKickablePhase) { throw new GameError('INVALID_PHASE', 'Players can only be kicked while in the lobby.'); }`

---

### Fix 2 — Finish wiring `@trickit/shared` contracts through web/server & make `packages/shared/src/` a strict DAG

**One fix**: (a) Move `GamePhase` into `rules.ts` and `AckResponse` into `events.ts` so `packages/shared/src/` has zero import cycles (`rules -> types -> schemas -> events`); (b) add `isBetweenGamesPhase` (or `isGameInProgress`), `isTimedActionPhase`, and `canStartGame(activePlayerCount, settings)` to `rules.ts`; (c) wire `RoomGoneCode` / `isRoomGoneCode` into `room-terminal.ts` with exhaustive typing; (d) trim unused `emoji`/`color`/`bgColor` from `AVATAR_PRESETS`, export `AvatarId`, and align `avatarSchema` with web; (e) drop the stale placeholder-credential blacklist duplicated across server/web `supabase.ts`.

**Problems removed (7)**:

3. **[HIDDEN LINK]** `ROOM_GONE_CODES`, `RoomGoneCode`, and `isRoomGoneCode` in `@trickit/shared` have **0 production consumers** because `room-terminal.ts` still switches on untyped string literals.
   - `packages/shared/src/events.ts:67-77`: `export const ROOM_GONE_CODES = [...] as const; export type RoomGoneCode = ...; export function isRoomGoneCode(...)`
   - `apps/web/src/lib/room-terminal.ts:24-32`: `export function resolveRoomGoneFromError(code: string | undefined, ...) { ... switch (code) { case 'ROOM_NOT_FOUND': ...` (no import from `@trickit/shared`, no compile-time exhaustiveness check).

4. **[HIDDEN LINK]** Start-game eligibility is duplicated across engine, `LobbyPanel`, and `turn.ts`, and `turn.ts` is already out of sync with Teams mode.
   - `apps/web/src/lib/turn.ts:23-27`: `case 'LOBBY': { if (!gameState.isHost) return false; const activePlayerCount = gameState.players.filter((p) => !p.isSpectator).length; return activePlayerCount >= MIN_PLAYERS; }` — misses `gameState.settings.teams && !canFormTeams(activePlayerCount)` enforced in `packages/game-engine/src/engine.ts:737` and `apps/web/src/components/room/LobbyPanel.tsx:48-49`.

5. **[HIDDEN LINK]** Two phase-group predicates are still copy-pasted across all 3 layers instead of living beside `isLobbyPhase` / `isMidRoundPhase` / `isResultsPhase` in `@trickit/shared`.
   - Between-games (`isLobbyPhase(p) || p === 'GAME_RESULTS'` or negation) in **8 sites**: `packages/game-engine/src/engine.ts:376`, `:594`, `:1409`; `apps/server/src/room-manager.ts:585`, `:713`; `apps/web/src/components/room/ActiveRoom.tsx:268`, `:295`; `apps/web/src/components/room/RoomHeader.tsx:76`; `apps/web/src/lib/vesper.ts:193`.
   - Timed action phases (`CLUE_SUBMISSION | CARD_SUBMISSION | VOTING`) in **4 sites**: `apps/server/src/rooms/phase-scheduler.ts:57-59`, `apps/server/src/bots/runner.ts:27`, `apps/web/src/lib/bot-thinking.ts:28-36`, `packages/game-engine/src/engine.ts:1242,1254,1277`.

6. **[NEEDLESS LINK]** Two type-import cycles exist inside `packages/shared/src/`.
   - `packages/shared/src/rules.ts:1` (`import type { GamePhase } from './types.js'`) <-> `packages/shared/src/types.ts:1` (`import type { BotDifficulty, DeckId } from './rules.js'`).
   - `packages/shared/src/types.ts:2` (`import type { RoomErrorCode } from './events.js'`) <-> `packages/shared/src/events.ts:1-6` (`import type { AckResponse, ... } from './types.js'`).

7. **[SURPLUS]** `AVATAR_PRESETS` carries `emoji`, `color`, and `bgColor` UI fields that have **0 readers** anywhere in the repo (web renders bespoke SVG art).
   - `packages/shared/src/types.ts:54-75`: `export interface AvatarPreset { id: string; name: string; emoji: string; color: string; bgColor: string; }`
   - `apps/web/src/components/AvatarBadge.tsx:9-15`: fabricates dummy `emoji`/`color`/`bgColor` solely to satisfy the return type, while every caller reads only `preset.id` and `preset.name`.

8. **[SPECIAL CASE]** `avatarSchema` accepts arbitrary 1–4 character strings as "emoji" even though web rejects anything outside `AVATAR_PRESETS`.
   - `packages/shared/src/schemas.ts:55`: `.refine((val) => VALID_AVATAR_IDS.has(val) || [...val].length <= 4, { message: 'Avatar must be a recognized preset id or emoji.' })` — accepts `"abcd"` over the wire, while `apps/web/src/lib/identity.ts:66,124` rejects non-preset IDs and `AvatarBadge.tsx:38-253` falls back to the generic crest (also lacking a typed `AvatarId` exhaustiveness check in `AvatarBadge.tsx` and `BoardToken.tsx`).

9. **[SPECIAL CASE]** Stale `.env.example` placeholder blacklist is duplicated between server and web even after `.env.example` switched to commented `<project-ref>` placeholders.
   - `apps/server/src/supabase.ts:129,144`: `if (url.includes('your-project-id.supabase.co')) return false;` and `key !== 'your-supabase-service-role-key'`.
   - `apps/web/src/lib/supabase.ts:6-17`: `PLACEHOLDER_ANON_KEYS = new Set(['your-supabase-anon-key', 'your-supabase-service-role-key'])` and `url.includes('your-project-id.supabase.co')` (while `.env.example:47-59` uses `# SUPABASE_URL=https://<project-ref>.supabase.co`).

---

### Fix 3 — Trim unused package exports, unreachable states/knobs, and mislocated tests

**One fix**: Unexport internal helpers from `@trickit/game-engine` and `@trickit/shared`, remove the phantom `GAME_RESULTS -> CLUE_SUBMISSION` transition and unreachable `'MANUAL'` end reason, simplify `EngineOptions` / `nextRound` to match production usage (or document/use `reshuffleDiscards`), add a tiny `packages/shared` unit test suite for `sanitizeText` / schemas, and drop the redundant internal `checkGameEndCondition` test.

**Problems removed (5)**:

10. **[SURPLUS]** Four internal helpers are exported from `@trickit/game-engine` with **0 production consumers**, and `VALID_PHASE_TRANSITIONS` advertises a phantom transition.
    - `packages/game-engine/src/engine.ts:116-126` (`VALID_PHASE_TRANSITIONS`, 0 prod / 0 test): line 125 lists `GAME_RESULTS: ['LOBBY', 'WAITING_FOR_PLAYERS', 'CLUE_SUBMISSION']`, even though nothing transitions `GAME_RESULTS -> CLUE_SUBMISSION` (echoed as a dead check in `apps/web/src/lib/vesper.ts:193`).
    - `packages/game-engine/src/engine.ts:136` (`assertValidTransition`, 0 prod / 0 test), `:162` (`getHandSize`, 0 prod / 0 test), `:1087` (`checkGameEndCondition`, 0 prod / 1 test).

11. **[SURPLUS]** `GameEndReason = 'MANUAL'` is unreachable dead state.
    - `packages/shared/src/types.ts:132`: `export type GameEndReason = 'WINNING_SCORE' | 'MAX_ROUNDS' | 'DECK_EXHAUSTED' | 'MANUAL' | 'NOT_ENOUGH_PLAYERS' | null;`
    - `packages/game-engine/src/engine.ts:1092-1094`: `if (activePlayers.length === 0) { return 'MANUAL'; }` — no manual end-game command exists, and departing below `MIN_PLAYERS` already terminates with `'NOT_ENOUGH_PLAYERS'`.

12. **[SURPLUS]** Four schema building blocks are exported from `@trickit/shared` with **0 production consumers** outside `packages/shared`.
    - `packages/shared/src/rules.ts:22` (`ROOM_CODE_PATTERN`, 0 prod / 0 test)
    - `packages/shared/src/schemas.ts:46` (`playerNameSchema`, 0 prod / 1 test), `:48` (`avatarSchema`, 0 prod / 0 test), `:59` (`roomCodeSchema`, 0 prod / 0 test).

13. **[SURPLUS]** Three engine options/signature branches never vary in production.
    - `packages/game-engine/src/engine.ts:96,505,1165`: `reshuffleDiscards` is never passed as `true` by any production caller.
    - `packages/game-engine/src/engine.ts:95,847`: `autoAdvanceReveal` defaults to `true`, yet every production caller (`apps/server/src/room-manager.ts:222,762`, `apps/server/src/bots/runner.ts:357`) passes `autoAdvanceReveal: false`.
    - `packages/game-engine/src/engine.ts:1159,1171`: `nextRound(state, requesterId?)` makes `requesterId` optional, yet every production caller (`room-manager.ts:236`) and every test supplies `requesterId`.

14. **[TEST]** Internal helper test duplicates already-tested `removePlayer` finalization, and `@trickit/shared` schema tests live inside a server integration test.
    - `packages/game-engine/src/engine.test.ts:944-954`: `removePlayer(state, 'p3')` already moves `state` to `GAME_RESULTS` with `gameEndReason === 'NOT_ENOUGH_PLAYERS'`; asserting `expect(checkGameEndCondition(state)).toBe('NOT_ENOUGH_PLAYERS')` afterward tests a private helper on a terminal state rather than reachable behavior.
    - `apps/server/src/server.audit.test.ts:1023-1027`: tests `@trickit/shared`'s `sanitizeText`, `playerNameSchema`, and `chatMessageSchema` inside a Socket.IO integration test because `packages/shared` has no unit test suite.

---

### Fix 4 — Unify card-deck asset scripts & share the `CardManifest` contract

**One fix**: Merge `scripts/import-cards.mjs` and `scripts/import-deck.mjs` into one deck-aware script reading `CARD_DECKS` from `@trickit/shared` (requiring `--source` with no developer-path default, preserving other decks in `manifest.json`, writing one shared timestamp), expose `CardManifest` + canonical card dimensions (`800x1200`, `320x480`) from `@trickit/shared`, and update `upload-cards-to-supabase.mjs`'s stale host note.

**Problems removed (4)**:

15. **[SPECIAL CASE]** Developer-specific Windows path hardcoded as default in `scripts/import-cards.mjs`.
    - `scripts/import-cards.mjs:26`: `const DEFAULT_SOURCE_DIR = "D:\\Claude Projects\\Dixit\\pile_40";` (even though `.env.example` already removed it).

16. **[HIDDEN LINK]** Two competing card-import scripts duplicate image pipeline/paths and **running `pnpm run import-cards` wipes out the 84 Claydreams cards**.
    - `scripts/import-cards.mjs:28,74,265-276`: hardcodes `EXPECTED_CARD_COUNT = 250` (also hardcoded in `apps/web/src/lib/deck.ts:2`) and `` `card_${...}` `` (defined in `packages/shared/src/rules.ts:36`) and overwrites both `manifest.json` files with only `card_*` entries.
    - `scripts/import-deck.mjs:11-12,24-54`: duplicates targets/dimensions (`800x1200 q85`, `320x480 q80`) and manifest writing, has no `package.json` script entry, and computes `new Date().toISOString()` inside the `for (const target of TARGETS)` loop (`line 52`), causing the two tracked manifests (`assets/cards/manifest.json` vs `apps/web/public/cards/manifest.json`) to differ (`2026-12-06T14:06:15.207Z` vs `14:06:15.209Z`).

17. **[HIDDEN LINK]** `CardManifest` JSON shape and card dimensions (`800x1200`, `320x480`) are independently defined in 4 places.
    - `apps/server/src/cards.ts:16-31` (`cardManifestSchema`), `apps/web/src/lib/cards.ts:4-9,19-20,134-135` (`CardManifest`, `CARD_THUMBNAIL_WIDTH = 320`, `CARD_THUMBNAIL_HEIGHT = 480`, fallback `width: 800, height: 1200`), `scripts/import-cards.mjs:31-36,265-270`, and `scripts/import-deck.mjs:12,35-44`.

18. **[HIDDEN LINK]** Card Cache-Control TTLs (`max-age=31536000` / `max-age=3600`) are duplicated across 3 files, and `upload-cards-to-supabase.mjs` references the superseded host.
    - `scripts/upload-cards-to-supabase.mjs:44-45`: `IMAGE_CACHE_CONTROL = "max-age=31536000"`, `MANIFEST_CACHE_CONTROL = "max-age=3600"` — mirrors `apps/web/next.config.ts:119,128,138` and `apps/web/public/_headers:3,5,7,10`.
    - `scripts/upload-cards-to-supabase.mjs:339`: `console.log("Set this env var on Vercel (apps/web) to serve cards from Supabase Storage:");` (web now deploys to Cloudflare Workers via `.github/workflows/deploy-cloudflare.yml`).

---

### Fix 5 — Fix workspace build/test hygiene & deduplicate CI/deploy config

**One fix**: Add `packages/game-engine/tsconfig.build.json` excluding `*.test.ts` (matching `apps/server/tsconfig.build.json`), add a `"test"` script to `apps/web/package.json` so root `pnpm test` delegates uniformly, switch Cloudflare deploy to `pnpm exec opennextjs-cloudflare`, reuse `package.json` scripts in `render.yaml` / `ci.yml` (and `corepack enable` instead of pinning `pnpm@12.25.1` twice), and add package watch builds (or `conditions`/source-first dev resolution) so `pnpm dev` never serves stale `dist/`.

**Problems removed (3)**:

19. **[NEEDLESS LINK]** `@trickit/game-engine` compiles `src/engine.test.ts` into production `dist/`, coupling production build to `vitest`.
    - `packages/game-engine/tsconfig.json:7`: `"include": ["src/**/*"]` with no `tsconfig.build.json` (verified on disk: `packages/game-engine/dist/` contains `engine.test.js`, `engine.test.js.map`, `engine.test.d.ts`, `engine.test.d.ts.map`; `apps/server/tsconfig.build.json:3` already fixed this for server).

20. **[HIDDEN LINK]** Toolchain versions, build/start commands, and production URLs are duplicated across root config, Render blueprint, and GitHub workflows.
    - `render.yaml:16-22` duplicates `pnpm@12.25.1` (`package.json:6`), the 3-package build chain (`package.json:14`), and `apps/server/package.json:10`'s start command (`node --enable-source-maps --import @sentry/node/import dist/index.js`).
    - `package.json:15` hardcodes `vitest run apps/web/src` because `apps/web/package.json` defines no `"test"` script, while `vitest` is declared in 3 `package.json` files (`package.json:27`, `packages/game-engine/package.json:24`, `apps/server/package.json:33`).
    - `.github/workflows/deploy-cloudflare.yml:42,45` runs `npx opennextjs-cloudflare` instead of `pnpm exec opennextjs-cloudflare`, and hardcodes `NEXT_PUBLIC_SITE_URL: https://trickit.nrgnaisam.workers.dev` (repeated in `apps/web/src/lib/env.ts:7`, `apps/server/src/config.ts:327`, and `.env.example:66`).

21. **[HIDDEN LINK]** Workspace packages resolve `"import"` to `./dist/index.js` before `"default": "./src/index.ts"` while root `dev` never watches/rebuilds them.
    - `packages/shared/package.json:8-14` & `packages/game-engine/package.json:8-14`: `"import": "./dist/index.js"` precedes `"default": "./src/index.ts"`.
    - `package.json:11`: `"dev": "pnpm --parallel --filter @trickit/server --filter @trickit/web dev"` — edits to `shared` or `game-engine` are silently ignored until a manual build.

---

### Fix 6 — Decouple `game-engine` from English copy, pre-decrement index math & bot connection special-casing

**One fix**: Share scoring constants (`SCORING = { sweetSpot: 3, allOrNone: 2, decoyBonus: 1 }`) from `@trickit/shared`, format `RoundScoreBreakdown.reason` in web from structured fields (`outcome`, `basePoints`, `bonusPoints`, `isStoryteller`) or pass fallback clues from server, replace pre-decrement math in `settleRoundAfterDeparture` with an explicit `beginRound(state, now, { advanceRound, advanceStoryteller })` helper, and reject/avoid `setPlayerConnected(state, botId, false)` at the boundary.

**Problems removed (3)**:

22. **[NEEDLESS LINK]** Pure rules engine embeds English UI copy while web & bot prompts independently duplicate the scoring/hand-size numbers.
    - `packages/game-engine/src/engine.ts:128-134` (`FALLBACK_CLUES`) and `:960-990` (`reason = 'Storyteller: some players found your card (+3)'`, `', +${bonusPoints} decoy bonus'`).
    - Duplicated rule numbers: `apps/web/src/components/room/RoundResultsPanel.tsx:50-54` (`+2`, `+3`), `apps/web/src/components/HowToPlayModal.tsx:91,137-167` (`6`, `7`, `2`, `+3`, `+2`, `+1`), `apps/web/src/components/room/ActiveRoom.tsx:126` (`gameState.myHand.length === 7`), `apps/server/src/bots/prompts.ts:24-26` (`2`, `3`, `+1`).

23. **[HIDDEN LINK]** `settleRoundAfterDeparture` relies on pre-decrementing state counters strictly to cancel out `beginNextRoundInternal`'s increments.
    - `packages/game-engine/src/engine.ts:517-521`: `if (removed.id !== storytellerIdBefore) { state.storytellerIndex -= 1; } state.roundNumber -= 1; beginNextRoundInternal(state, options.now ?? Date.now());`
    - Coupled to `packages/game-engine/src/engine.ts:697,700`: `state.roundNumber += 1;` and `state.storytellerIndex = (state.storytellerIndex + 1) % activePlayers.length;`.

24. **[SPECIAL CASE]** `setPlayerConnected` silently ignores `false` for bot players instead of keeping socket-connection state out of bots.
    - `packages/game-engine/src/engine.ts:547`: `player.isConnected = player.isBot ? true : isConnected;`

---

## 4. Category Counts

| Category | Count |
|---|---:|
| `HIDDEN LINK` | 11 |
| `SURPLUS` | 5 |
| `SPECIAL CASE` | 4 |
| `NEEDLESS LINK` | 3 |
| `TEST` | 1 |
| **Total** | **24** |
