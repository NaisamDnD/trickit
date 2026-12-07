# Final Re-Check: `apps/web/**`

Read-only post-refactor audit of `apps/web/**` (`src/app`, `src/components`, `src/lib`, `e2e`, `globals.css`, `next.config.ts`).

## Summary Counts

| Category | Count |
|---|---:|
| `HIDDEN LINK` | 17 |
| `SURPLUS` | 6 |
| `NEEDLESS LINK` | 3 |
| `COMMENT` | 3 |
| `SPECIAL CASE` | 2 |
| `TEST` | 1 |
| **Total** | **32** |

## Clean Areas (No Findings Worth Fixing)

- **Layering & import cycles (`apps/web/src`):** 0 `lib/ -> components/|app/` violations, 0 `components/ui/ -> components/room/|app/` violations, 0 circular dependencies, 0 dead/unimported source files.
- **Unit tests (`apps/web/src/lib/*.test.ts`):** All 15 unit test files test behaviour cleanly with zero skipped tests, zero `.only`, zero sleeps, and no coupling to component internals.
- **Static metadata & SEO routes (`src/app/ads.txt/route.ts`, `manifest.ts`, `robots.ts`, `sitemap.ts`, `room/[code]/page.tsx`, `providers.tsx`):** Clean and properly sourced from `@trickit/shared`, `lib/env.ts`, and `lib/deck.ts`.
- **Framer Motion setup (`lib/app-providers.tsx`, `components/**`):** Single `<LazyMotion features={domAnimation} strict>` + `<MotionConfig>` root, consistent `m.*` usage throughout.

---

## Fixes (Ranked by Value, Decision-Log Style)

### Fix 1 — Drive room mid-round actionability & mobile sticky-bar visibility from `lib/turn.ts`

**Why:** One predicate in `lib/turn.ts` (`isMyTurnToAct`) already encodes who can act in each phase, including spectator exclusion and `mySubmittedCardIds` / `myVotedSubmissionId` fallback checks. Room components re-implement fragments of that predicate in four places and have already drifted on spectators.

**Problems solved:**
1. **`[HIDDEN LINK]` Mid-round actionability logic duplicated and drifted on spectators.**
   - `apps/web/src/components/room/ActiveRoom.tsx:120-123`:
     ```ts
     const hasMobileStickyBar =
       (phase === 'CLUE_SUBMISSION' && gameState.isStoryteller) ||
       (phase === 'CARD_SUBMISSION' && !gameState.isStoryteller && !myPlayer?.hasSubmitted) ||
       (phase === 'VOTING' && !gameState.isStoryteller && !myPlayer?.hasVoted);
     ```
   - `apps/web/src/components/room/SubmissionPanel.tsx:41`: `const isPicking = !gameState.isStoryteller && !myPlayer?.hasSubmitted;`
   - `apps/web/src/components/room/VotePanel.tsx:37`: `const canAct = phase === 'VOTING' && !gameState.isStoryteller && !myPlayer?.hasVoted;`
   - Unlike `apps/web/src/lib/turn.ts:13-53` (`isMyTurnToAct`), none of those three checks exclude `myPlayer?.isSpectator` or check `gameState.mySubmittedCardIds.length > 0` / `gameState.myVotedSubmissionId !== null`, so late-joining spectators see interactive submission/vote panels and the mobile action bar.
2. **`[HIDDEN LINK]` `ActiveRoom` mirrors each phase panel's `MobileActionBar` condition to set bottom padding.**
   - `apps/web/src/components/room/ActiveRoom.tsx:120-123,274` duplicates the exact mount conditions of `CluePanel.tsx:143`, `SubmissionPanel.tsx:141`, and `VotePanel.tsx:129` just to apply `pb-32 md:pb-5`. Deriving a single helper (e.g. `canActMidRound(gameState)` in `lib/turn.ts`) and using it in both `ActiveRoom` and the three panels keeps layout padding and button visibility in lockstep.

---

### Fix 2 — Consolidate `game-store.tsx` socket action/session helpers & drop duplicate identity writes

**Why:** Twelve gameplay actions and both room-entry methods repeat identical socket/toast/session boilerplate, and callers redundantly persist identity twice before joining/creating.

**Problems solved:**
3. **`[HIDDEN LINK]` Twelve near-identical `emitWithAck` + toast wrappers with inconsistent offline error handling.**
   - `apps/web/src/lib/game-store.tsx:489-643` repeats `ensureSocket()` -> `if (!socket) return { ok: false, error: CONNECTION_LOST_ERROR }` -> `emitWithAck` -> `if (!res.ok) pushToast(res.error, 'error')` across `setReady`, `updateSettings`, `startGame`, `submitClue`, `submitCards`, `castVote`, `nextRound`, `playAgain`, `kickPlayer`, `addBot`, `removeBot`, and `sendChat`.
   - Note that `emitWithAck` (`apps/web/src/lib/socket-ack.ts:26-28`) already handles `!socket || !socket.connected`, and the early `if (!socket)` branch in `game-store.tsx` silently skips `pushToast` while a mid-flight disconnect *does* toast `CONNECTION_LOST_ERROR`. One `runRoomEmit(event, payload, { sound, successToast })` helper removes ~110 lines and makes offline feedback consistent.
4. **`[HIDDEN LINK]` `createRoom` and `joinRoom` duplicate session activation.**
   - `apps/web/src/lib/game-store.tsx:355-389` and `apps/web/src/lib/game-store.tsx:391-429` repeat the same playerName/avatar resolution, `saveLocalIdentity`, `setIdentity`, `saveRoomReconnectToken`, `activeRoomCodeRef.current = ...`, `setChatMessages([])`, `setRoomTerminalState(null)`, `setGameState(res.data.state)`, and `playSound('playerJoin')`.
5. **`[SURPLUS]` Callers invoke `await updateIdentity(...)` right before `createRoom` / `joinRoom` with identical overrides.**
   - `apps/web/src/app/page.tsx:207-208` & `247-248`: `await updateIdentity({ displayName: trimmedName, avatarId }); const res = await createRoom(..., { playerName: trimmedName, avatar: avatarId });`
   - `apps/web/src/components/room/RoomEntryGate.tsx:126-127`: `await updateIdentity(...); const res = await joinRoom(routeCode, ...);`
   - `apps/web/src/app/rooms/page.tsx:133-134`: `await updateIdentity(...); const res = await joinRoom(...);`
   - When not already in a room, `updateIdentity` only calls `saveLocalIdentity` + `setIdentity` — the exact two operations `createRoom` and `joinRoom` run again immediately (`lib/game-store.tsx:369-370,406-407`).

---

### Fix 3 — Close remaining `@trickit/shared` and `lib/*` single-source-of-truth leaks

**Why:** Several validation rules, env reads, asset paths, and audio playback paths still bypass the canonical module built for them in R1/W1.

**Problems solved:**
6. **`[HIDDEN LINK]` `lib/room-terminal.ts` hardcodes room-gone error codes without using `RoomGoneCode` from `@trickit/shared`.**
   - `apps/web/src/lib/room-terminal.ts:24-92`: `resolveRoomGoneFromError(code: string | undefined, ...)` switches on four raw string literals (`'ROOM_NOT_FOUND'`, `'ROOM_EXPIRED'`, `'SERVER_RESTARTING'`, `'SESSION_SUPERSEDED'`) instead of narrowing via `isRoomGoneCode(code)` and an exhaustive `Record<RoomGoneCode, ...>`. A new shared `RoomGoneCode` would compile silently without a web handler.
7. **`[HIDDEN LINK]` Home page duplicates shared room-code validation and player-count literals.**
   - `apps/web/src/app/page.tsx:236-237`: `if (code.length < 4) { setFormError('Enter a valid 6-character invitation code.'); }` duplicates `ROOM_CODE_PATTERN` (`@trickit/shared`) and disagrees with `ROOM_CODE_MAX_LENGTH = 8` on line 765.
   - `apps/web/src/app/page.tsx:567`: `Plays with 3 players (2-decoy mode) or 4–12 companions` hardcodes `3` and `12` even though `MIN_PLAYERS` and `MAX_PLAYERS` are already imported on lines 24–25.
8. **`[HIDDEN LINK]` `AudioControls` hardcodes a Vesper voice path and bypasses `playVesperVoice`.**
   - `apps/web/src/components/AudioControls.tsx:258`: `if (vesperVoice) new Audio('/audio/vesper/player-joined-2.mp3').play().catch(() => {});`
   - Duplicates the path convention owned by `vesperVoiceSrc('player-joined', 1)` (`apps/web/src/lib/vesper.ts:168-170`) and bypasses `playVesperVoice` (`apps/web/src/lib/sound.ts:144-151`), so the preview plays at volume `1.0` even when sound effects are muted or turned down and can overlap a playing Vesper clip.
9. **`[HIDDEN LINK]` Card base path and `cardId` sanitizer are duplicated between `lib/cards.ts` and `lib/card-fallback.ts`.**
   - `apps/web/src/lib/cards.ts:22,130`: `const LOCAL_CARD_BASE_PATH = '/cards';` and `const safeId = cardId.replace(/[^a-zA-Z0-9_-]/g, '');`
   - `apps/web/src/lib/card-fallback.ts:3,5-7`: `const LOCAL_CARD_BASE_PATH = '/cards';` and `export function sanitizeCardId(cardId: string) { return cardId.replace(/[^a-zA-Z0-9_-]/g, ''); }` (never imported elsewhere; `cards.ts` should own and export both, or `card-fallback.ts` should fold into `cards.ts`).
10. **`[HIDDEN LINK]` Remaining `NEXT_PUBLIC_*` reads bypass `lib/env.ts` and duplicate Sentry server/edge configs.**
    - `apps/web/src/lib/env.ts:1-11` only exports 5 env vars, while `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `NEXT_PUBLIC_SENTRY_DSN`, and `NEXT_PUBLIC_SENTRY_ENVIRONMENT` are read directly from `process.env` in `apps/web/next.config.ts:35,45,54,180`, `apps/web/src/lib/supabase.ts:42-43,48-49`, `apps/web/src/instrumentation.ts:4,18`, `apps/web/src/instrumentation-client.ts:1,15`, and identical 11-line copies `apps/web/sentry.server.config.ts:1-11` and `apps/web/sentry.edge.config.ts:1-11`.

---

### Fix 4 — Complete the `components/ui` kit cleanup and replace bypassed raw controls

**Why:** W2 introduced `components/ui`, but two primitives are misplaced or over-merged (`PlayerChip`, `SwitchToggle`), several pages still hand-roll `Button`/`Input`, and two small controls (visibility picker, 3-dot pulse) remain copy-pasted.

**Problems solved:**
11. **`[NEEDLESS LINK]` `PlayerChip` merges three unrelated single-caller variants behind one component.**
    - `apps/web/src/components/ui/PlayerChip.tsx:11-112` has three completely separate JSX returns (`variant === 'vote'`, `variant === 'submission'`, and default `'strip'`), props `isStoryteller` and `doneTitle` used only by `'strip'`, and literally one caller per variant (`VotePanel.tsx:88`, `SubmissionPanel.tsx:46`, `MobilePlayerStrip.tsx:32`). Either inline each chip into its sole caller or share real structure.
12. **`[NEEDLESS LINK]` `SwitchToggle` lives in `AudioControls.tsx` instead of `components/ui/`.**
    - `apps/web/src/components/AudioControls.tsx:26-65` defines and exports `SwitchToggle`, forcing `apps/web/src/app/settings/page.tsx:9` (`import { AudioControls, SwitchToggle } from '@/components/AudioControls'`) to couple Accessibility settings (Reduced Motion, High Contrast) to the audio feature component. Move `SwitchToggle` to `components/ui/`.
13. **`[HIDDEN LINK]` Raw `<button>`, `<Link>`, and `<input>` markup bypasses `components/ui` (`Button`, `buttonClasses`, `Input`).**
    - `apps/web/src/components/room/RoomHeader.tsx:91-122` uses three raw `<button className="realm-pill-btn ...">` instead of `<Button variant="pill">`.
    - `apps/web/src/app/page.tsx:260-262,743-757,778-792` hand-builds `submitButtonClass` with `royal-play-btn` instead of `<Button variant="royal">`.
    - `apps/web/src/app/rooms/page.tsx:316-334` hand-builds a `wax-seal-btn` `<button>` instead of `<Button variant="wax">`, and `apps/web/src/app/rooms/page.tsx:200-207` hand-builds a raw `<input type="search">` instead of `<Input>`.
    - `apps/web/src/app/premium/page.tsx:97-111` and `apps/web/src/app/privacy/page.tsx:137-143` hand-style pill `<Link>`/`<button>` controls instead of `Button`/`buttonClasses`.
14. **`[HIDDEN LINK]` Public/Private visibility toggle duplicated between Home create form and Host settings.**
    - `apps/web/src/app/page.tsx:642-673` and `apps/web/src/components/room/HostSettingsForm.tsx:126-156` duplicate the same 2-column `Globe`/`Lock` visibility segmented buttons right next to shared `DeckPicker` and `GameModeToggles`. Extract a small `VisibilityToggle` next to `GameModeToggles` (or into `components/ui`).
15. **`[HIDDEN LINK]` Three-dot `animate-bot-thinking-dot` animation duplicated across three components.**
    - Identical `[0, 1, 2].map` with `animate-bot-thinking-dot` and `animationDelay: \`${idx * 180}ms\`` appears in `apps/web/src/components/BotThinkingBadge.tsx:37-47`, `apps/web/src/components/board/BoardToken.tsx:556-564`, and `apps/web/src/components/WakingRealmNotice.tsx:28-40`.

---

### Fix 5 — Finish migrating UI hex literals and prune dead rules in `globals.css`

**Why:** W2 mapped theme tokens so high-contrast mode works through CSS variables, but ~35 arbitrary hex classes in non-illustration UI markup still bypass those variables, while `globals.css` carries unused tokens/classes and duplicate font rules.

**Problems solved:**
16. **`[HIDDEN LINK]` Non-illustration UI components still hardcode hex literals duplicating or missing theme tokens.**
    - Repeated status tints missing a semantic token (stay low-contrast under `data-high-contrast="true"`): `bg-[#EDF8F6]` in `apps/web/src/lib/app-providers.tsx:106`, `apps/web/src/components/ui/PlayerChip.tsx:36`, `apps/web/src/components/StorySoFarRecap.tsx:124`; `bg-[#FFF2EF]` in `apps/web/src/lib/app-providers.tsx:104`; `text-[#6CC9A3]` / `bg-[#6CC9A3]` in `apps/web/src/app/rooms/page.tsx:265`, `apps/web/src/components/room/SubmissionPanel.tsx:94`, `apps/web/src/components/room/VotePanel.tsx:72`; plus `text-[#F3A59E]` (`RoomHeader.tsx:79`), `bg-[#4E9F7E]` (`AvatarBadge.tsx:304`), `text-[#87DBC4]` (`app/account/page.tsx:871`), `text-[#2E7D6B]` (`PlayerChip.tsx:43`), `text-[#1E7255]` (`BoardLegend.tsx:144`).
    - Near-exact duplicates of existing tokens (`--midnight-deep`, `--gold-glow`, `--parchment-light`, `--paper`, `--cream`, `--forest-deep`, `--aged-paper`, `--ink-muted`): `CardTile.tsx:113,116,117` (`ring-offset-[#131B2E]`), `BoardToken.tsx:515,543,554,559,600,631,642` (`bg-[#18233E]`, `bg-[#162038]`, `bg-[#151E34]`, `text-[#FFE699]`, `border-[#FFE39C]`), `LanternTrailBoard.tsx:376,433,633,664,671,807` (`bg-[#121D29]`, `bg-[#16213A]`, `bg-[#141D32]`, `bg-[#162038]`, `border-[#FFE39C]`), `BoardLegend.tsx:80,82,93,124,126` (`bg-[#FFFDF7]`, `bg-[#E9DBBF]`, `text-[#4E3D2E]`, `text-[#5E4518]`), `LobbyPanel.tsx:165` (`hover:bg-[#F7EFE0]`), `AvatarBadge.tsx:274,294` (`border-[#E9C46A]`, `border-[#F7EFE0]/70`), `BadgeList.tsx:20` (`text-[#8A7A66]`), `ScoreboardPanel.tsx:103` (`bg-[#FFF3E0]`), `app/layout.tsx:101` (`bg-[#0A1513]/92`), `app/rooms/page.tsx:323` (`bg-[#E5D5B8] text-[#3B2E23]`), `GameResultsPanel.tsx:79` & `StorybookOrnaments.tsx:148,154-155` (`from-[#944D5A]`, `via-[#CFAF6B] to-[#9B7E43]`), and `globals.css:124,135,263-264` (`#FFFFFF`, `#FFF2B2`, `#FFF8E8`, `#EBD191`).
    - *(Note: SVG illustration fills in `AvatarBadge.tsx`, `BoardToken.tsx`, `LanternTrailBoard.tsx`, `seatColors.ts`, `share-results-image.ts` Canvas 2D, and `global-error.tsx` inline fallback are intentionally excluded.)*
17. **`[HIDDEN LINK]` Two pages inline `min-h-[calc(100dvh-4rem)]` instead of `.min-h-viewport-main`.**
    - `apps/web/src/app/rooms/page.tsx:151` and `apps/web/src/app/account/page.tsx:485` bypass `.min-h-viewport-main` (`apps/web/src/app/globals.css:162-165`), losing the `100vh` fallback used by `page.tsx:281`, `settings/page.tsx:24`, `leaderboard/page.tsx:61`, `premium/page.tsx:62`, and `privacy/page.tsx:15`.
18. **`[SURPLUS]` Dead CSS variables, dead utility classes, and redundant font classes in `globals.css`.**
    - Unused `--color-forest-light` / `--forest-light` (`apps/web/src/app/globals.css:7,44` — also omitted from `html[data-high-contrast="true"]`).
    - Unused `--radius-sm`, `--radius-md`, `--radius-lg`, `--radius-card`, `--radius-pill` (`apps/web/src/app/globals.css:71-75`, 0 references).
    - Unused `.storybook-frame` (`apps/web/src/app/globals.css:208-215`, 0 references) and `.px-safe` (`apps/web/src/app/globals.css:499-502`, 0 references).
    - Redundant `.font-fantasy`, `.font-display`, `.font-sans` (`apps/web/src/app/globals.css:329-339`) duplicating `@theme inline` (`apps/web/src/app/globals.css:34-36`).

---

### Fix 6 — Unify room hooks, fix busy-lock reset race, and slim `ScoreboardPanel` / chat prop plumbing

**Why:** `useRoundSelection` and `useRoomActions` are coupled by a single-caller callback that can race across phase changes, and `ScoreboardPanel` repeats 23 JSX props across two branches and across four callers.

**Problems solved:**
19. **`[NEEDLESS LINK]` `useRoundSelection` takes `onPhaseReset` solely to reset `useRoomActions`, creating an unlock race.**
    - `apps/web/src/components/room/useRoundSelection.ts:10,21` accepts `onPhaseReset?: () => void` only so `ActiveRoom.tsx:89` can pass `resetActionBusy`.
    - In `apps/web/src/components/room/useRoomActions.ts:11-21,35-38`, if an action triggers a phase change before its ack settles, `resetActionBusy()` clears `actionBusyRef.current = false`, a second action starts (`true`), and then the first action's `finally` clears `actionBusyRef.current = false` while the second action is still in flight. Fix with a generation counter inside `useRoomActions` (keyed off `phase`/`roundNumber`) and remove `onPhaseReset` from `useRoundSelection`.
20. **`[HIDDEN LINK]` `useRoomActions.ts` duplicates the same ref+state async lock twice.**
    - `apps/web/src/components/room/useRoomActions.ts:5-33` writes identical `actionBusy`/`actionBusyRef`/`runAction` and `seatBusy`/`seatBusyRef`/`runSeatAction` implementations. Extract one small `useBusyLock()` helper.
21. **`[HIDDEN LINK]` `ScoreboardPanel` duplicates its own children across variants and forces 4 callers to unpack the same 9 `gameState` fields.**
    - `apps/web/src/components/ScoreboardPanel.tsx:114-184` renders `<LanternTrailBoard ... />` (13 props) and `<BoardLegend ... />` (10 props) twice verbatim inside `isFeatured ? (...) : (...)`, differing only in wrapper grid classes and `size="featured" | "sidebar"`.
    - `RoomSidebar.tsx:38-51`, `MobileDrawer.tsx:64-76`, `RoundResultsPanel.tsx:103-116`, and `GameResultsPanel.tsx:124-137` all unpack the exact same 9 fields from `gameState` (`players`, `myPlayerId`, `storytellerId`, `winningScore`, `lastRoundSummary`, `roundHistory`, `phase`, `winnerIds`, `teams`). Passing `gameState` (plus `players` or deriving `activePlayers` inside) removes ~40 lines of repeated prop plumbing.
22. **`[SURPLUS]` Pass-through wrappers in room & board wiring.**
    - `apps/web/src/components/room/ActiveRoom.tsx:167-172`: `handleSendChat = useCallback(async (txt: string) => { await sendChat(txt); }, [sendChat])` only discards `sendChat`'s return value to match `onSend: (text: string) => Promise<void>` (`RoomChatPanel.tsx:13` can accept `Promise<unknown>`).
    - `apps/web/src/components/board/LanternTrailBoard.tsx:30`: `export type { LiveRoundTransition } from '@/lib/round-transition';` is a pass-through re-export used only by `ScoreboardPanel.tsx:9` (every other file imports from `@/lib/round-transition`).

---

### Fix 7 — Clean up ad-hoc `setTimeout` UX hacks, swallowed storage catches, and duplicate card fallback handlers

**Why:** Two pages use uncleaned `setTimeout` calls for visual state, `lib/identity.ts` repeats corrupt-JSON-swallowing storage code three times, and `app/page.tsx` duplicates the card thumbnail fallback `onError` handler twice.

**Problems solved:**
23. **`[SPECIAL CASE]` Uncleaned/artificial `setTimeout` state toggles in `/rooms` and `/account`.**
    - `apps/web/src/app/rooms/page.tsx:101`: `setTimeout(() => setRefreshing(false), 350)` adds a hardcoded 350ms sleep after `refreshPublicRooms()` with no unmount cleanup.
    - `apps/web/src/app/account/page.tsx:261-265,272-276`: duplicates the 5-line post-save sequence (`updateIdentity`, `setDisplayName`, `setSavedNotice(true)`, `pushToast`, `setTimeout(() => setSavedNotice(false), 2200)`) in both cloud and guest branches without storing/clearing the timer ref on re-save or unmount.
24. **`[SPECIAL CASE]` Swallowed JSON-parse failures and 3x duplicated reconnect-token map code in `lib/identity.ts`.**
    - `apps/web/src/lib/identity.ts:147-182`: `saveRoomReconnectToken`, `getRoomReconnectToken`, and `clearRoomReconnectToken` repeat the same `safeLocalStorageGet` + `JSON.parse` + empty `catch {}`. If the stored JSON string is ever corrupted, `saveRoomReconnectToken` silently aborts instead of resetting the map and saving the new token. Extract a `readReconnectTokenMap()` helper that falls back to `{}` on parse error.
25. **`[HIDDEN LINK]` Inline card-thumbnail fallback `onError` duplicated twice in `app/page.tsx`.**
    - `apps/web/src/app/page.tsx:438-445` and `apps/web/src/app/page.tsx:902-909` duplicate the exact `img.dataset.fallbackApplied = '1'; img.src = localFallbackSrc;` fallback logic alongside `getCardThumbnailUrl` + `getLocalCardFallbackUrl`, separate from `CardTile`'s `getCardImageSources`. Extract a small helper or shared `<CardThumbnailImg>` component.

---

### Fix 8 — Prune unused / never-varying component props, unreachable firefly data, and unused value exports

**Why:** Removing dead options and unreachable pool entries clarifies the real API surface and stops callers from passing values that are silently ignored.

**Problems solved:**
26. **`[SURPLUS]` Dead props and unreachable data in `components/FantasyAtmosphere.tsx`.**
    - `RealmBackdrop` (`FantasyAtmosphere.tsx:64-69`): `@deprecated breathe?: boolean` is never passed and ignored in the body; `overlayClassName` and `className` are never passed.
    - `AmbientFireflies` (`FantasyAtmosphere.tsx:125-158`): `MAX_FIREFLIES = 8` silently slices off entries 9–14 of `FIREFLY_POOL` (`:134-139`), while callers pass `count={10}` (`RoomEntryGate.tsx:258`), `count={12}` (`app/rooms/page.tsx:153`), and `count={isLobby ? 10 : 14}` (`ActiveRoom.tsx:269`).
    - `VesperGuide` (`FantasyAtmosphere.tsx:223-237`): defines 5 option props (`pose`, `message`, `interactiveWhispers`, `size`, `className`) for a single call site (`app/page.tsx:381`: `<VesperGuide pose="hero" interactiveWhispers size="lg" />`).
27. **`[SURPLUS]` Unused or never-varying props across components and hooks.**
    - `CardTile` `badgeText` (`apps/web/src/components/CardTile.tsx:27,49,186-190`) — never passed.
    - `EmptyState` `icon` (`apps/web/src/components/EmptyState.tsx:10,17-20`) — never passed (single caller `app/rooms/page.tsx:232`).
    - `LoadingScreen` `compact` (`apps/web/src/components/LoadingScreen.tsx:12,18,25,28`) — never passed (single caller `RoomEntryGate.tsx:247`).
    - `ChapterDivider` `serif` and `ornament` (`apps/web/src/components/StorybookOrnaments.tsx:62-63,70-71`) — always default `true`, never passed.
    - `useDialogFocus` `trapFocus` and `restoreFocus` (`apps/web/src/lib/use-dialog-focus.ts:19-20,28-29`) — always default `true`, never passed.
    - `WakingRealmNotice.tsx:51`: `{!reducedMotion && <AmbientFireflies count={8} />}` duplicates `AmbientFireflies`'s own `if (prefersReducedMotion) return null` (`FantasyAtmosphere.tsx:156`).
28. **`[SURPLUS]` Unused non-type exports.**
    - `FieldLabel` (`apps/web/src/components/ui/Field.tsx:16`, re-exported by `components/ui/index.ts:3`), `PawnCreatureArt` (`apps/web/src/components/board/BoardToken.tsx:11`), `SEAT_COLORS` (`apps/web/src/components/board/seatColors.ts:15`), `formatRoundOutcomeLabel` (`apps/web/src/lib/round-history.ts:33`).

---

### Fix 9 — Remove leftover `MODES_SHOTS` screenshot hooks from E2E tests

**Why:** E2E specs should stay deterministic test assertions without ad-hoc manual screenshot branches gated on an undocumented environment variable.

**Problems solved:**
29. **`[TEST]` Undocumented `process.env.MODES_SHOTS` screenshot branches in Playwright specs.**
    - `apps/web/e2e/modes.spec.ts:16-18,23-25,33-35,59-61` and `apps/web/e2e/vesper.spec.ts:21-23`: five `if (process.env.MODES_SHOTS) { await page.screenshot(...); }` hooks left over from manual visual checks.

---

### Fix 10 — Fix misplaced JSDoc, drop stale audit markers, and trim code-restating comments

**Why:** Keeps comments focused on non-obvious invariants rather than stale ticket IDs or restating clear code.

**Problems solved:**
30. **`[COMMENT]` Misplaced JSDoc on `BoardTokenProps`.**
    - `apps/web/src/components/board/BoardToken.tsx:406-409`:
      ```ts
      /** Compact size for narrow sidebar vs larger featured size */
      /** Optional scale multiplier when a space is very crowded (5+ pawns) */
      crowdScale?: number;
      size: 'sidebar' | 'featured';
      ```
      The `size` doc comment sits above `crowdScale`.
31. **`[COMMENT]` Stale audit labels `(L8)` / `(L11)`.**
    - `apps/web/next.config.ts:133` (`(L11)`), `apps/web/src/lib/card-fallback.ts:11` (`(L8)`), `apps/web/src/lib/cards.ts:91` (`(L8)`).
32. **`[COMMENT]` Comments that only restate the code immediately below.**
    - `apps/web/src/lib/bot-thinking.ts:8-15` (lists the 3 `switch` cases right above a 15-line `switch`), `apps/web/src/lib/share-results-model.ts:42-47` (paraphrases the 12-line `pickBestClue`), `apps/web/src/lib/turn-nudge.ts:45,95-96` (`// Ignore browser notification close errors` and `// Trigger nudge only on false -> true transition...`), `apps/web/src/lib/identity.ts:155,180` (`// ignore storage errors`, `// ignore`).

---

## Scripted Import Graph (`apps/web/src` & `apps/web/e2e`)

Generated by scanning all static `import`/`export ... from` and dynamic `import(...)` statements across `apps/web/src/**` and `apps/web/e2e/**`.

- **`lib/` -> `components/` or `app/` violations:** `[]` (none)
- **`components/ui/` -> `components/room/` or `app/` violations:** `[]` (none)
- **`components/board/` -> `components/room/` or `app/` violations:** `[]` (none)
- **Circular dependencies:** `[]` (none)
- **Unimported source files (excl. Next `app/` entrypoints, `instrumentation*`, `*.test.ts`):** none

```text
app/account/page.tsx -> components/AvatarBadge.tsx, components/BadgeList.tsx, components/FantasyAtmosphere.tsx, components/StorybookOrnaments.tsx, components/ui/index.ts, lib/app-providers.tsx, lib/badges.ts, lib/game-store.tsx, lib/identity.ts, lib/supabase.ts
app/ads.txt/route.ts -> lib/env.ts
app/global-error.tsx -> (none)
app/layout.tsx -> app/providers.tsx, components/Navbar.tsx, lib/deck.ts, lib/env.ts
app/leaderboard/page.tsx -> components/AvatarBadge.tsx, components/BadgeList.tsx, components/FantasyAtmosphere.tsx, components/StorybookOrnaments.tsx, lib/badges.ts, lib/game-store.tsx, lib/supabase.ts
app/manifest.ts -> lib/deck.ts
app/page.tsx -> components/AdSlot.tsx, components/AvatarBadge.tsx, components/FantasyAtmosphere.tsx, components/GameModeToggles.tsx, components/HowToPlayModal.tsx, components/StorybookOrnaments.tsx, components/WakingRealmNotice.tsx, components/ui/index.ts, lib/app-providers.tsx, lib/card-fallback.ts, lib/cards.ts, lib/deck.ts, lib/game-store.tsx, lib/premium.ts, lib/server-reachability.tsx
app/premium/page.tsx -> components/FantasyAtmosphere.tsx, components/StorybookOrnaments.tsx, lib/premium.ts
app/privacy/page.tsx -> components/FantasyAtmosphere.tsx, components/StorybookOrnaments.tsx
app/providers.tsx -> lib/app-providers.tsx, lib/game-store.tsx, lib/server-reachability.tsx, lib/table-effects.ts
app/robots.ts -> lib/env.ts
app/room/[code]/page.tsx -> components/room/RoomEntryGate.tsx
app/rooms/page.tsx -> components/AdSlot.tsx, components/AvatarBadge.tsx, components/EmptyState.tsx, components/FantasyAtmosphere.tsx, components/GameModeToggles.tsx, components/StorybookOrnaments.tsx, components/WakingRealmNotice.tsx, components/ui/index.ts, lib/game-store.tsx, lib/server-reachability.tsx
app/settings/page.tsx -> components/AudioControls.tsx, components/AvatarBadge.tsx, components/FantasyAtmosphere.tsx, components/StorybookOrnaments.tsx, components/ui/index.ts, lib/app-providers.tsx, lib/game-store.tsx
app/sitemap.ts -> lib/env.ts

components/AdSlot.tsx -> lib/env.ts, lib/premium.ts
components/AudioControls.tsx -> components/StorybookOrnaments.tsx, lib/app-providers.tsx, lib/music.ts, lib/sound.ts
components/AvatarBadge.tsx -> (none)
components/BadgeList.tsx -> lib/badges.ts
components/BotThinkingBadge.tsx -> lib/app-providers.tsx, lib/test-ids.ts
components/CardTile.tsx -> components/AvatarBadge.tsx, components/ui/index.ts, lib/card-fallback.ts, lib/test-ids.ts
components/EmptyState.tsx -> components/StorybookOrnaments.tsx
components/FantasyAtmosphere.tsx -> lib/app-providers.tsx, lib/deck.ts
components/FirstGameGuide.tsx -> components/StorybookOrnaments.tsx, components/ui/index.ts, lib/app-providers.tsx, lib/preferences.ts
components/GameModeToggles.tsx -> (none)
components/HowToPlayModal.tsx -> components/StorybookOrnaments.tsx, components/ui/index.ts, lib/deck.ts
components/LoadingScreen.tsx -> components/FantasyAtmosphere.tsx, components/StorybookOrnaments.tsx, lib/app-providers.tsx
components/Navbar.tsx -> components/AudioControls.tsx, components/HowToPlayModal.tsx, lib/app-providers.tsx, lib/game-store.tsx, lib/use-dialog-focus.ts
components/RoomChatPanel.tsx -> components/AvatarBadge.tsx, components/StorybookOrnaments.tsx, components/ui/index.ts
components/ScoreboardPanel.tsx -> components/StorybookOrnaments.tsx, components/board/BoardLegend.tsx, components/board/LanternTrailBoard.tsx, components/board/boardMath.ts
components/StorySoFarRecap.tsx -> components/AvatarBadge.tsx, components/CardTile.tsx, components/StorybookOrnaments.tsx, components/ui/index.ts, lib/round-history.ts, lib/test-ids.ts
components/StorybookOrnaments.tsx -> (none)
components/VesperCompanion.tsx -> lib/app-providers.tsx, lib/sound.ts, lib/vesper.ts
components/WakingRealmNotice.tsx -> components/FantasyAtmosphere.tsx, components/StorybookOrnaments.tsx, lib/app-providers.tsx, lib/test-ids.ts

components/board/BoardLegend.tsx -> components/BotThinkingBadge.tsx, components/board/BoardToken.tsx, components/board/boardMath.ts, components/board/seatColors.ts, components/ui/index.ts, lib/bot-thinking.ts, lib/round-history.ts
components/board/BoardToken.tsx -> components/AvatarBadge.tsx, components/board/seatColors.ts, lib/test-ids.ts
components/board/LanternTrailBoard.tsx -> components/BotThinkingBadge.tsx, components/board/BoardToken.tsx, components/board/boardMath.ts, components/board/boardPath.ts, components/board/seatColors.ts, lib/app-providers.tsx, lib/bot-thinking.ts, lib/round-transition.ts, lib/sound.ts, lib/test-ids.ts
components/board/boardMath.ts -> (none)
components/board/boardPath.ts -> (none)
components/board/seatColors.ts -> (none)

components/room/ActiveRoom.tsx -> components/FantasyAtmosphere.tsx, components/FirstGameGuide.tsx, components/VesperCompanion.tsx, components/WakingRealmNotice.tsx, components/room/CluePanel.tsx, components/room/GameResultsPanel.tsx, components/room/LobbyPanel.tsx, components/room/MobileDrawer.tsx, components/room/MobilePlayerStrip.tsx, components/room/RoomHeader.tsx, components/room/RoomSidebar.tsx, components/room/RoundResultsPanel.tsx, components/room/SubmissionPanel.tsx, components/room/VotePanel.tsx, components/room/useLiveRoundTransition.ts, components/room/useRoomActions.ts, components/room/useRoundSelection.ts, lib/app-providers.tsx, lib/game-store.tsx, lib/server-reachability.tsx, lib/turn-nudge.ts
components/room/CluePanel.tsx -> components/AvatarBadge.tsx, components/BotThinkingBadge.tsx, components/CardTile.tsx, components/StorybookOrnaments.tsx, components/room/MobileActionBar.tsx, components/ui/index.ts, lib/bot-thinking.ts
components/room/GameResultsPanel.tsx -> components/AvatarBadge.tsx, components/ScoreboardPanel.tsx, components/StorySoFarRecap.tsx, components/StorybookOrnaments.tsx, components/ui/index.ts, lib/app-providers.tsx, lib/round-transition.ts, lib/share-results.ts, lib/test-ids.ts
components/room/HostSettingsForm.tsx -> components/GameModeToggles.tsx, components/ui/index.ts, lib/app-providers.tsx
components/room/LobbyPanel.tsx -> components/AvatarBadge.tsx, components/GameModeToggles.tsx, components/StorybookOrnaments.tsx, components/room/HostSettingsForm.tsx, components/ui/index.ts
components/room/MobileActionBar.tsx -> lib/test-ids.ts
components/room/MobileDrawer.tsx -> components/RoomChatPanel.tsx, components/ScoreboardPanel.tsx, components/ui/index.ts
components/room/MobilePlayerStrip.tsx -> components/ui/index.ts, lib/bot-thinking.ts
components/room/RoomEntryGate.tsx -> components/FantasyAtmosphere.tsx, components/LoadingScreen.tsx, components/StorybookOrnaments.tsx, components/WakingRealmNotice.tsx, components/room/ActiveRoom.tsx, components/ui/index.ts, lib/game-store.tsx, lib/room-terminal.ts, lib/server-reachability.tsx
components/room/RoomHeader.tsx -> components/ui/index.ts
components/room/RoomSidebar.tsx -> components/RoomChatPanel.tsx, components/ScoreboardPanel.tsx, lib/round-transition.ts
components/room/RoundResultsPanel.tsx -> components/AvatarBadge.tsx, components/CardTile.tsx, components/ScoreboardPanel.tsx, components/StorybookOrnaments.tsx, components/ui/index.ts, lib/round-transition.ts
components/room/SubmissionPanel.tsx -> components/CardTile.tsx, components/StorybookOrnaments.tsx, components/room/MobileActionBar.tsx, components/ui/index.ts, lib/bot-thinking.ts
components/room/VotePanel.tsx -> components/CardTile.tsx, components/StorybookOrnaments.tsx, components/room/MobileActionBar.tsx, components/ui/index.ts, lib/bot-thinking.ts
components/room/useLiveRoundTransition.ts -> lib/round-transition.ts
components/room/useRoomActions.ts -> (none)
components/room/useRoundSelection.ts -> lib/sound.ts

components/ui/AvatarPicker.tsx -> components/AvatarBadge.tsx, components/ui/cn.ts, lib/sound.ts
components/ui/BotPill.tsx -> components/ui/cn.ts
components/ui/Button.tsx -> components/ui/cn.ts
components/ui/Field.tsx -> components/ui/cn.ts
components/ui/Modal.tsx -> components/ui/cn.ts, lib/use-dialog-focus.ts
components/ui/PlayerChip.tsx -> components/AvatarBadge.tsx, components/BotThinkingBadge.tsx, components/ui/BotPill.tsx, components/ui/cn.ts
components/ui/RoomCodeBadge.tsx -> components/ui/cn.ts
components/ui/cn.ts -> (none)
components/ui/index.ts -> components/ui/AvatarPicker.tsx, components/ui/BotPill.tsx, components/ui/Button.tsx, components/ui/Field.tsx, components/ui/Modal.tsx, components/ui/PlayerChip.tsx, components/ui/RoomCodeBadge.tsx, components/ui/cn.ts

instrumentation-client.ts -> (none)
instrumentation.ts -> ../sentry.edge.config.ts, ../sentry.server.config.ts

lib/app-providers.tsx -> lib/music.ts, lib/preferences.ts
lib/badges.ts -> (none)
lib/bot-thinking.ts -> (none)
lib/card-fallback.ts -> lib/cards.ts
lib/cards.ts -> lib/env.ts
lib/deck.ts -> (none)
lib/env.ts -> (none)
lib/game-store.tsx -> lib/app-providers.tsx, lib/env.ts, lib/identity.ts, lib/room-terminal.ts, lib/socket-ack.ts, lib/sound.ts, lib/supabase.ts
lib/identity.ts -> lib/storage.ts, lib/supabase.ts
lib/music.ts -> lib/preferences.ts
lib/preferences.ts -> lib/storage.ts
lib/premium.ts -> lib/env.ts, lib/game-store.tsx, lib/supabase.ts
lib/room-terminal.ts -> (none)
lib/round-history.ts -> (none)
lib/round-transition.ts -> (none)
lib/server-reachability.tsx -> lib/env.ts, lib/game-store.tsx
lib/share-results-image.ts -> lib/cards.ts, lib/env.ts, lib/share-results-model.ts
lib/share-results-model.ts -> (none)
lib/share-results.ts -> lib/env.ts, lib/share-results-image.ts, lib/share-results-model.ts
lib/socket-ack.ts -> (none)
lib/sound.ts -> lib/preferences.ts
lib/storage.ts -> (none)
lib/supabase.ts -> (none)
lib/table-effects.ts -> lib/cards.ts, lib/sound.ts
lib/test-fixtures.ts -> (none)
lib/test-ids.ts -> (none)
lib/turn-nudge.ts -> lib/sound.ts, lib/turn.ts
lib/turn.ts -> (none)
lib/use-dialog-focus.ts -> (none)
lib/vesper.ts -> lib/turn.ts

e2e/game.spec.ts -> ../e2e/helpers.ts, components/board/boardMath.ts, lib/test-ids.ts
e2e/helpers.ts -> lib/storage.ts, lib/test-ids.ts
e2e/modes.spec.ts -> ../e2e/helpers.ts, lib/test-ids.ts
e2e/vesper.spec.ts -> ../e2e/helpers.ts, lib/storage.ts
```
