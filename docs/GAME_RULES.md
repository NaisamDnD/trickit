# LICK IT — Game Rules & State Machine Specification

**LICK IT** is an online multiplayer storytelling and card-guessing game inspired by classic illustrated-card bluffing mechanics, powered by a **150-card original illustrated deck** and a **server-authoritative state machine** (`@lick-it/game-engine`).

---

## 1. Overview & Objective

Each round, one player is the **Storyteller**. The Storyteller secretly selects one illustrated card from their hand and shares a clue (a word, phrase, sound, quote, or riddle) inspired by that card.

Every other player secretly chooses a decoy card from their own hand that best matches the Storyteller's clue. All submitted cards are shuffled and revealed face-up on the table. Non-storytellers then vote for which card they believe belongs to the Storyteller.

The Storyteller's challenge is balance:
- If the clue is **too obvious** and *everyone* guesses it, the Storyteller scores **0**.
- If the clue is **too obscure** and *nobody* guesses it, the Storyteller also scores **0**.
- If **some, but not all** players guess the Storyteller's card, the Storyteller and the correct guessers are rewarded, and any player whose decoy fooled other players earns bonus points.

The first player to reach the **target score** (default **30 points**, configurable in the lobby) — or the highest-scoring player when the deck is exhausted — wins the match.

---

## 2. Player Counts & Deck Rules

| Parameter | 3-Player Variant | 4–12 Player Standard |
| --- | --- | --- |
| **Starting Hand Size** | **7 cards** per player | **6 cards** per player |
| **Storyteller Submissions** | 1 card | 1 card |
| **Non-Storyteller Submissions** | **2 decoy cards** each | **1 decoy card** each |
| **Total Cards Revealed per Round** | **5 cards** (`1 + 2 × 2`) | **`N` cards** (one per active player) |
| **Voting Restrictions** | Cannot vote for either of your own 2 cards | Cannot vote for your own card |
| **Replenishment per Round** | Storyteller draws 1; non-storytellers draw 2 (back to 7) | Every player draws 1 (back to 6) |

- **Minimum players to start:** `3`
- **Maximum players per room:** `12`
- **Total deck size:** `150` unique illustrated cards (`card_001` – `card_150`).
- **Storyteller rotation:** Advances clockwise in join/seat order every round (`(storytellerIndex + 1) % players.length`), skipping permanently removed players.

---

## 3. 11-Phase State Machine

All game state lives exclusively on the server. Clients never receive other players' hands, card ownership during voting, or in-progress votes; they receive a sanitized projection (`getPlayerView(state, playerId)`).

```
WAITING_FOR_PLAYERS ──► LOBBY ──► ROUND_START ──► STORYTELLER_SELECTION
                                       ▲                     │
                                       │                     ▼
                                       │              CLUE_SUBMISSION
                                       │                     │
                                       │                     ▼
                                       │              CARD_SUBMISSION
                                       │                     │
                                       │                     ▼
                                       │                CARD_REVEAL
                                       │                     │
                                       │                     ▼
                                       │                  VOTING
                                       │                     │
                                       │                     ▼
                                       │             SCORE_CALCULATION
                                       │                     │
                                       │                     ▼
                                       └────────────── ROUND_RESULTS
                                                             │
                                               (win condition met)
                                                             ▼
                                                        GAME_RESULTS
```

### Phase-by-Phase Transitions & Rules

| # | Phase | Trigger to Enter | Allowed Actions | Visibility / Privacy | Transition Condition |
| --- | --- | --- | --- | --- | --- |
| 1 | `WAITING_FOR_PLAYERS` | Room created (`< 3` players) | Join, leave, host updates settings | Room code, player list, settings | Automatically enters `LOBBY` once `>= 3` players are present (returns to `WAITING_FOR_PLAYERS` if count drops `< 3`). |
| 2 | `LOBBY` | `>= 3` players in room | Join (up to 12), leave, ready toggle, host configures settings & clicks **Start Game** | Player list, ready states, settings | Host starts game with `>= 3` players → deals initial hands → `ROUND_START`. |
| 3 | `ROUND_START` | Game started or previous round advanced | None (brief server transition) | Current round number, active Storyteller | Server increments `roundNumber`, selects next Storyteller, clears round buffers → `STORYTELLER_SELECTION`. |
| 4 | `STORYTELLER_SELECTION` | Entered from `ROUND_START` | Storyteller picks 1 card from their hand (can combine with clue in UI) | Each player sees only their own hand | Storyteller selects card → `CLUE_SUBMISSION` (or directly `CARD_SUBMISSION` when submitted together with clue). |
| 5 | `CLUE_SUBMISSION` | Storyteller card selected | Storyteller submits clue (`1–140` trimmed characters, non-empty) | Storyteller's selected card remains hidden from everyone else | Valid clue accepted → `CARD_SUBMISSION`. |
| 6 | `CARD_SUBMISSION` | Clue broadcast to table | Non-storytellers submit required decoy card(s) (`2` in 3-player mode, `1` in 4–12 player mode) | Clue is public; submitted cards are hidden (only submission count/checkmarks shown) | All active non-storytellers have submitted required cards (or AFK timer auto-submits) → server shuffles table cards → `CARD_REVEAL`. |
| 7 | `CARD_REVEAL` | All cards submitted & shuffled | None (brief dramatic flip/reveal beat) | All submitted cards shown face-up in randomized order; **ownership hidden** | Reveal delay elapses (or immediate transition) → `VOTING`. |
| 8 | `VOTING` | Cards revealed on table | Non-storytellers cast 1 vote for a table card **not owned by themselves** | Submitted cards & clue visible; who voted for what is **hidden** (only who has voted is shown) | All active non-storytellers have voted (or AFK timer auto-votes) → `SCORE_CALCULATION`. |
| 9 | `SCORE_CALCULATION` | All votes locked | None (server computes classic scoring & updates totals) | Server calculates per-player deltas and checks win/deck conditions | Scores applied → `ROUND_RESULTS`. |
| 10 | `ROUND_RESULTS` | Scoring complete | Players inspect reveal (card owners, voter tokens, point breakdown); host or auto-timer advances | Full ownership, all votes, and score deltas revealed | If win condition or deck exhaustion met → `GAME_RESULTS`; otherwise replenish hands → `ROUND_START`. |
| 11 | `GAME_RESULTS` | Target score reached or deck exhausted | View final standings, podium, round history; host can trigger **Play Again** (returns to `LOBBY`) | Final scores, placements, winners | Host resets room → `LOBBY` (or `WAITING_FOR_PLAYERS` if `< 3` remain). |

---

## 4. Classic Scoring Formulas & Worked Examples

Let:
- $N$ = number of players in the round
- $G = N - 1$ = number of non-storyteller guessers
- $C$ = number of non-storytellers who voted for the **Storyteller's card**
- $D_p$ = number of votes received by non-storyteller player $p$'s **decoy card(s)** (in 3-player mode, votes across both of player $p$'s decoys are summed)

### Outcome A: Everyone Guessed Correctly ($C = G$) or Nobody Guessed Correctly ($C = 0$)

- **Storyteller:** `+0` points
- **Every non-storyteller:** `+2` points
- **Decoy bonus:** Every non-storyteller *still* earns **`+1` point per vote** their decoy card(s) received (only possible when $C = 0$, since when $C = G$ all votes went to the Storyteller's card).

$$\Delta_{\text{storyteller}} = 0, \qquad \Delta_{p} = 2 + D_p$$

### Outcome B: Some, But Not All, Guessed Correctly ($0 < C < G$)

- **Storyteller:** **`+3`** points
- **Each non-storyteller who voted for the Storyteller's card:** **`+3`** points
- **Each non-storyteller who voted for a decoy:** **`+0`** base points
- **Decoy bonus (all non-storytellers):** **`+1` point per vote** their decoy card(s) received

$$\Delta_{\text{storyteller}} = 3, \qquad \Delta_{p} = \begin{cases} 3 + D_p & \text{if } p \text{ guessed correctly} \\ D_p & \text{otherwise} \end{cases}$$

---

### Worked Examples

#### Example 1 — 5 Players, Partial Guess (Standard Case)
- Players: **Ada** (Storyteller), **Ben**, **Cara**, **Dev**, **Eli** ($G = 4$).
- Votes:
  - **Ben** and **Cara** vote for Ada's card ($C = 2$, so $0 < 2 < 4$).
  - **Dev** votes for **Ben's** decoy ($D_{\text{Ben}} = 1$).
  - **Eli** votes for **Cara's** decoy ($D_{\text{Cara}} = 1$).
- **Scores:**
  - **Ada (Storyteller):** `+3`
  - **Ben:** `+3` (correct) `+ 1` (fooled Dev) = **`+4`**
  - **Cara:** `+3` (correct) `+ 1` (fooled Eli) = **`+4`**
  - **Dev:** `+0` (wrong) `+ 0` (no decoy votes) = **`+0`**
  - **Eli:** `+0` (wrong) `+ 0` (no decoy votes) = **`+0`**

#### Example 2 — 5 Players, Everyone Guesses (Too Obvious)
- **Ada** gives an obvious clue; **Ben**, **Cara**, **Dev**, **Eli** all vote for Ada's card ($C = 4 = G$).
- **Scores:**
  - **Ada (Storyteller):** **`+0`**
  - **Ben, Cara, Dev, Eli:** **`+2`** each

#### Example 3 — 5 Players, Nobody Guesses (Too Obscure)
- **Ada** gives an overly obscure clue; nobody votes for Ada's card ($C = 0$).
- **Ben** and **Cara** vote for **Dev's** decoy ($D_{\text{Dev}} = 2$); **Dev** votes for **Eli's** decoy ($D_{\text{Eli}} = 1$); **Eli** votes for **Ben's** decoy ($D_{\text{Ben}} = 1$).
- **Scores:**
  - **Ada (Storyteller):** **`+0`**
  - **Ben:** `+2` (base) `+ 1` (decoy) = **`+3`**
  - **Cara:** `+2` (base) `+ 0` (decoy) = **`+2`**
  - **Dev:** `+2` (base) `+ 2` (decoys) = **`+4`**
  - **Eli:** `+2` (base) `+ 1` (decoy) = **`+3`**

#### Example 4 — 3-Player Variant
- Players: **Ada** (Storyteller), **Ben**, **Cara** ($G = 2$).
- **Ben** submits 2 decoys (`B1`, `B2`); **Cara** submits 2 decoys (`C1`, `C2`); **Ada** submits 1 card (`A`). Five cards are revealed.
- **Ben** votes for `A` (correct); **Cara** votes for `B2` (Ben's decoy).
- Here $C = 1$ ($0 < 1 < 2$) and $D_{\text{Ben}} = 1$, $D_{\text{Cara}} = 0$.
- **Scores:**
  - **Ada (Storyteller):** **`+3`**
  - **Ben:** `+3` (correct) `+ 1` (decoy `B2` fooled Cara) = **`+4`**
  - **Cara:** **`+0`**

---

## 5. Win Conditions, Tie Handling & Deck Exhaustion

### Win Conditions
After `SCORE_CALCULATION`, the game ends (transitioning from `ROUND_RESULTS` to `GAME_RESULTS`) if **either** of the following is true:
1. **Target Score Reached:** One or more players have `score >= settings.targetScore` (default `30`; configurable e.g. `20`, `30`, `40`, `50`).
2. **Deck Exhaustion:** There are not enough cards remaining in the draw pile to replenish every player's hand for the next round (i.e., `drawPile.length < cardsNeededForNextRound`, where `cardsNeededForNextRound` is `5` in 3-player mode or `N` in 4–12 player mode).

### Tie Handling
- **Multiple players reach or exceed `targetScore` in the same round:** The player with the **highest total score** wins (`placement = 1`).
- **Exact score tie for 1st place (or any placement):** Standard competition ranking is used (`1, 1, 3, ...`) and **all tied top-scoring players share the victory** (every tied 1st-place player is listed in `winners` and credited with a win in `player_statistics`).

### Deck Exhaustion Details
- Cards played in a round are moved to the **discard pile** after `ROUND_RESULTS` (never re-dealt during the same match in standard mode).
- With **150 cards**, a 6-player match starts with 36 cards dealt and uses 6 per round — enough for **20 full rounds** (well above the ~8–12 rounds needed to reach 30 points).
- If a high-player-count or high-target-score match exhausts the draw pile, the match concludes cleanly at the end of the current round and ranks all players by current score.

---

## 6. Reconnection, Host Transfer & AFK Timeout Policies

LICK IT is engineered so a single disconnected or idle player can **never deadlock a room**:

1. **Persistent Player Token (`playerToken`):**
   - Each player receives a UUID token stored in browser storage.
   - Refreshing the page or briefly losing Wi-Fi automatically reattaches the player to their exact seat, hand, and score without losing progress.
   - Opening a second tab with the same `playerToken` cleanly supersedes the older socket.

2. **Reconnection Grace Period (`RECONNECT_GRACE_MS`, default `90,000 ms` / 90s):**
   - When a socket disconnects, the player is marked `connected: false` and shown as "Reconnecting..." to the table.
   - Their seat, hand, and score are preserved for the full grace window.
   - If the player reconnects before the grace timer expires, they seamlessly resume.

3. **Turn / Phase AFK Timeout (`TURN_AFK_TIMEOUT_MS`, default `120,000 ms` / 120s):**
   - Active phases (`STORYTELLER_SELECTION`, `CLUE_SUBMISSION`, `CARD_SUBMISSION`, `VOTING`) are protected by server-side timers.
   - If the **Storyteller** times out during selection/clue submission, the server auto-selects a valid card from their hand and submits a fallback clue (e.g., `"A mystery awaits..."`) so the round continues.
   - If a **non-storyteller** times out during `CARD_SUBMISSION`, the server auto-submits the required random card(s) from their hand.
   - If a **non-storyteller** times out during `VOTING`, the server auto-casts a valid vote for a random table card not owned by that player.

4. **Automatic Host Transfer:**
   - If the room host leaves voluntarily or remains disconnected past the reconnection grace period, host privileges automatically transfer to the next connected player in seat order, and the room is notified immediately.

5. **Inactive Room Sweeping (`INACTIVE_ROOM_TTL_MS`, default `1,800,000 ms` / 30 min):**
   - Rooms with zero connected players or no activity beyond `INACTIVE_ROOM_TTL_MS` are automatically cleaned up from server memory to prevent resource leaks.
