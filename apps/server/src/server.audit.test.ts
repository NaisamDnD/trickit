import { afterEach, describe, expect, it, vi } from 'vitest';
import { io as ioClient, type Socket } from 'socket.io-client';
import {
  chatMessageSchema,
  playerNameSchema,
  sanitizeText,
  type AckResponse,
  type ClientToServerEvents,
  type PublicRoomSummary,
  type SanitizedGameState,
  type ServerToClientEvents,
  type SessionJoinResult,
} from '@lick-it/shared';
import { createServer, type ServerInstance } from './app.js';
import type { BotAnthropicClient } from './bot-brain.js';
import type { CardDescription, CardDescriptionsCatalog } from './cards.js';
import { SlidingWindowRateLimiter } from './rate-limiter.js';
import * as sentryModule from './sentry.js';
import type { PersistCompletedGameInput } from './supabase.js';

type ClientSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const JWT_A = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1c2VyLWEifQ.signature_a';
const UUID_A = '11111111-1111-4111-8111-111111111111';

function connectClient(
  url: string,
  opts: Parameters<typeof ioClient>[1] = {},
): Promise<ClientSocket> {
  return new Promise((resolve, reject) => {
    const socket: ClientSocket = ioClient(url, {
      transports: ['websocket'],
      forceNew: true,
      reconnection: false,
      ...opts,
    });
    const onConnect = () => {
      socket.off('connect_error', onError);
      resolve(socket);
    };
    const onError = (err: Error) => {
      socket.off('connect', onConnect);
      reject(err);
    };
    socket.once('connect', onConnect);
    socket.once('connect_error', onError);
  });
}

function emitWithAck<T>(
  emitFn: (ack: (res: AckResponse<T>) => void) => void,
): Promise<AckResponse<T>> {
  return new Promise((resolve) => emitFn(resolve));
}

function waitForState(
  socket: ClientSocket,
  predicate: (state: SanitizedGameState) => boolean,
  timeoutMs = 4000,
): Promise<SanitizedGameState> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off('game:state', handler);
      reject(new Error(`Timed out waiting for game:state after ${timeoutMs}ms`));
    }, timeoutMs);
    const handler = (state: SanitizedGameState) => {
      if (predicate(state)) {
        clearTimeout(timer);
        socket.off('game:state', handler);
        resolve(state);
      }
    };
    socket.on('game:state', handler);
  });
}

function buildDescriptions(cardIds: readonly string[]): CardDescriptionsCatalog {
  const out: Record<string, CardDescription> = {};
  for (const id of cardIds) {
    out[id] = {
      description: `Painted dreamscape for ${id} beneath a lantern moon.`,
      mood: 'quiet wonder',
      keywords: ['lantern', 'moon', id],
      themes: ['nostalgia', 'voyage'],
    };
  }
  return out;
}

describe('Server Audit Regression Suite', () => {
  const openSockets: ClientSocket[] = [];
  const servers: ServerInstance[] = [];

  const open = async (
    url: string,
    opts: Parameters<typeof ioClient>[1] = {},
  ): Promise<ClientSocket> => {
    const s = await connectClient(url, opts);
    openSockets.push(s);
    return s;
  };

  const trackServer = (srv: ServerInstance): ServerInstance => {
    servers.push(srv);
    return srv;
  };

  afterEach(async () => {
    for (const s of openSockets.splice(0)) {
      if (s.connected) {
        s.disconnect();
      }
    }
    for (const srv of servers.splice(0)) {
      await srv.stop();
    }
    vi.restoreAllMocks();
  });

  // =========================================================================
  // M1 & S5: Host grace period, non-spectator host transfer, dual-drop recovery
  // =========================================================================
  it('M1/S5: preserves host across quick refresh, never promotes spectators, and recovers from dual-drop in ROUND_RESULTS', async () => {
    const server = trackServer(
      createServer({
        config: {
          port: 0,
          botAiEnabled: false,
          hostGraceMs: 250,
          reconnectGraceMs: 600,
          cardRevealDelayMs: 30,
        },
        botDelayMs: { min: 15, max: 30 },
      }),
    );
    const { url } = await server.start(0);

    // 1. Host refresh within hostGraceMs keeps host; spectator never becomes host
    const host = await open(url);
    const created = await emitWithAck<SessionJoinResult>((ack) =>
      host.emit(
        'room:create',
        {
          playerName: 'HostAlice',
          avatar: 'fox',
          settings: { maxPlayers: 4, allowLateJoin: true, maxRounds: 2 },
        },
        ack,
      ),
    );
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const code = created.data.roomCode;

    const bob = await open(url);
    const jBob = await emitWithAck<SessionJoinResult>((ack) =>
      bob.emit('room:join', { roomCode: code, playerName: 'Bob', avatar: 'owl' }, ack),
    );
    expect(jBob.ok).toBe(true);
    if (!jBob.ok) return;

    await emitWithAck<void>((ack) => host.emit('host:add_bot', {}, ack));
    const pClue = waitForState(bob, (st) => st.phase === 'CLUE_SUBMISSION');
    await emitWithAck<void>((ack) => host.emit('room:start_game', ack));
    await pClue;

    // Late spectator joins mid-game
    const spec = await open(url);
    const jSpec = await emitWithAck<SessionJoinResult>((ack) =>
      spec.emit('room:join', { roomCode: code, playerName: 'Watcher', avatar: 'cat' }, ack),
    );
    expect(jSpec.ok).toBe(true);
    if (!jSpec.ok) return;
    expect(jSpec.data.state.players.find((p) => p.id === jSpec.data.playerId)?.isSpectator).toBe(
      true,
    );

    // Host drops briefly (60ms < hostGraceMs=250ms) and refreshes -> keeps host!
    let bobLatest: SanitizedGameState = jBob.data.state;
    bob.on('game:state', (st) => {
      bobLatest = st;
    });
    host.disconnect();
    await sleep(60);
    expect(bobLatest.isHost).toBe(false);

    const hostRefreshed = await open(url);
    const rejoinHost = await emitWithAck<SessionJoinResult>((ack) =>
      hostRefreshed.emit(
        'room:join',
        {
          roomCode: code,
          playerName: 'HostAlice',
          avatar: 'fox',
          reconnectToken: created.data.reconnectToken,
        },
        ack,
      ),
    );
    expect(rejoinHost.ok).toBe(true);
    if (!rejoinHost.ok) return;
    expect(rejoinHost.data.state.isHost).toBe(true);

    // Play a round to ROUND_RESULTS
    let hostState = rejoinHost.data.state;
    hostRefreshed.on('game:state', (st) => {
      hostState = st;
    });
    const roundResultsP = waitForState(bob, (st) => st.phase === 'ROUND_RESULTS');
    if (hostState.isStoryteller) {
      await emitWithAck<void>((ack) =>
        hostRefreshed.emit(
          'game:submit_clue',
          { cardId: hostState.myHand[0]!, clue: 'Midnight bridge' },
          ack,
        ),
      );
      const bobSub = await waitForState(bob, (st) => st.phase === 'CARD_SUBMISSION');
      await emitWithAck<void>((ack) =>
        bob.emit('game:submit_cards', { cardIds: bobSub.myHand.slice(0, 2) }, ack),
      );
      const bobVote = await waitForState(bob, (st) => st.phase === 'VOTING');
      const choice = bobVote.revealedSubmissions.find(
        (s) => !bobVote.mySubmittedCardIds.includes(s.cardId),
      )!;
      await emitWithAck<void>((ack) =>
        bob.emit('game:cast_vote', { submissionId: choice.submissionId }, ack),
      );
    } else if (bobLatest.isStoryteller) {
      await emitWithAck<void>((ack) =>
        bob.emit('game:submit_clue', { cardId: bobLatest.myHand[0]!, clue: 'Quiet tide' }, ack),
      );
      const hostSub = await waitForState(hostRefreshed, (st) => st.phase === 'CARD_SUBMISSION');
      await emitWithAck<void>((ack) =>
        hostRefreshed.emit('game:submit_cards', { cardIds: hostSub.myHand.slice(0, 2) }, ack),
      );
      const hostVote = await waitForState(hostRefreshed, (st) => st.phase === 'VOTING');
      const choice = hostVote.revealedSubmissions.find(
        (s) => !hostVote.mySubmittedCardIds.includes(s.cardId),
      )!;
      await emitWithAck<void>((ack) =>
        hostRefreshed.emit('game:cast_vote', { submissionId: choice.submissionId }, ack),
      );
    } else {
      // Bot storyteller submits clue automatically
      const [hSub, bSub] = await Promise.all([
        waitForState(hostRefreshed, (st) => st.phase === 'CARD_SUBMISSION'),
        waitForState(bob, (st) => st.phase === 'CARD_SUBMISSION'),
      ]);
      await emitWithAck<void>((ack) =>
        hostRefreshed.emit('game:submit_cards', { cardIds: hSub.myHand.slice(0, 2) }, ack),
      );
      await emitWithAck<void>((ack) =>
        bob.emit('game:submit_cards', { cardIds: bSub.myHand.slice(0, 2) }, ack),
      );
      const [hVote, bVote] = await Promise.all([
        waitForState(hostRefreshed, (st) => st.phase === 'VOTING'),
        waitForState(bob, (st) => st.phase === 'VOTING'),
      ]);
      const hChoice = hVote.revealedSubmissions.find(
        (s) => !hVote.mySubmittedCardIds.includes(s.cardId),
      )!;
      const bChoice = bVote.revealedSubmissions.find(
        (s) => !bVote.mySubmittedCardIds.includes(s.cardId),
      )!;
      await emitWithAck<void>((ack) =>
        hostRefreshed.emit('game:cast_vote', { submissionId: hChoice.submissionId }, ack),
      );
      await emitWithAck<void>((ack) =>
        bob.emit('game:cast_vote', { submissionId: bChoice.submissionId }, ack),
      );
    }
    await roundResultsP;

    // 2. Dual-drop in ROUND_RESULTS: Bob drops, then Host drops (never returns);
    //    Spectator stays connected the whole time -> spectator MUST NOT become host!
    let specEverHost = false;
    spec.on('game:state', (st) => {
      if (st.isHost) specEverHost = true;
    });
    bob.disconnect();
    await sleep(30);
    hostRefreshed.disconnect();
    await sleep(320); // past hostGraceMs (250ms)
    expect(specEverHost).toBe(false);

    // Bob reconnects after hostGraceMs already expired -> immediately becomes host and unblocks ROUND_RESULTS!
    const bobBack = await open(url);
    const bobRejoin = await emitWithAck<SessionJoinResult>((ack) =>
      bobBack.emit(
        'room:join',
        {
          roomCode: code,
          playerName: 'Bob',
          avatar: 'owl',
          reconnectToken: jBob.data.reconnectToken,
        },
        ack,
      ),
    );
    expect(bobRejoin.ok).toBe(true);
    if (!bobRejoin.ok) return;
    expect(bobRejoin.data.state.isHost).toBe(true);
    expect(specEverHost).toBe(false);

    const nextRes = await emitWithAck<void>((ack) => bobBack.emit('game:next_round', {}, ack));
    expect(nextRes.ok).toBe(true);
  });

  // =========================================================================
  // M3: Ghost players never keep rooms alive and are pruned on game end / playAgain
  // =========================================================================
  it('M3: deletes zombie rooms when only expired ghosts + bots remain and prunes ghosts on game end / playAgain', async () => {
    const server = trackServer(
      createServer({
        config: {
          port: 0,
          botAiEnabled: false,
          reconnectGraceMs: 120,
          hostGraceMs: 80,
          cardRevealDelayMs: 25,
        },
        botDelayMs: { min: 15, max: 25 },
      }),
    );
    const { url } = await server.start(0);

    // Scenario A: Bob's grace expires mid-game, then Alice leaves -> room deleted immediately
    const alice1 = await open(url);
    const bob1 = await open(url);
    const rA1 = await emitWithAck<SessionJoinResult>((ack) =>
      alice1.emit(
        'room:create',
        { playerName: 'Alice', avatar: 'fox', settings: { visibility: 'public' } },
        ack,
      ),
    );
    expect(rA1.ok).toBe(true);
    if (!rA1.ok) return;
    await emitWithAck<SessionJoinResult>((ack) =>
      bob1.emit('room:join', { roomCode: rA1.data.roomCode, playerName: 'Bob', avatar: 'owl' }, ack),
    );
    await emitWithAck<void>((ack) => alice1.emit('host:add_bot', {}, ack));
    await emitWithAck<void>((ack) => alice1.emit('host:add_bot', {}, ack));
    await emitWithAck<void>((ack) => alice1.emit('room:start_game', ack));

    bob1.disconnect();
    await sleep(200); // Bob's grace expired mid-game

    await emitWithAck<void>((ack) => alice1.emit('room:leave', ack));
    expect(server.roomManager.getActiveRoomCount()).toBe(0);
    expect(server.roomManager.getPublicRooms()).toHaveLength(0);

    // Scenario B: Bob's grace expires mid-game -> game ends (GAME_RESULTS) -> ghost Bob is pruned
    //             -> playAgain has no ghost Bob -> Alice disconnects & expires -> room deleted
    const alice2 = await open(url);
    const bob2 = await open(url);
    const rA2 = await emitWithAck<SessionJoinResult>((ack) =>
      alice2.emit(
        'room:create',
        { playerName: 'Alice2', avatar: 'fox', settings: { maxRounds: 1, visibility: 'public' } },
        ack,
      ),
    );
    expect(rA2.ok).toBe(true);
    if (!rA2.ok) return;
    const jBob2 = await emitWithAck<SessionJoinResult>((ack) =>
      bob2.emit('room:join', { roomCode: rA2.data.roomCode, playerName: 'Bob2', avatar: 'owl' }, ack),
    );
    expect(jBob2.ok).toBe(true);
    if (!jBob2.ok) return;
    await emitWithAck<void>((ack) => alice2.emit('host:add_bot', {}, ack));

    const pClue2 = waitForState(alice2, (st) => st.phase === 'CLUE_SUBMISSION');
    await emitWithAck<void>((ack) => alice2.emit('room:start_game', ack));
    await pClue2;

    bob2.disconnect();
    await sleep(200); // Bob2's grace expires mid-game

    // Force round to complete quickly by setting short phaseDeadlineAt via internal state?
    // Better: play Alice2 + Bob2 (wait: Bob2 is offline, so advance directly by moving Alice2 & waiting?
    // Instead, create a room with 3 humans + 1 bot, or test with turnTimeoutSeconds? No, let's check:
    // Alice2 + Bob2 + 2 Bots -> we can use roomManager's state or just leave Bob2 offline until game ends.
    // Wait: we can trigger GAME_RESULTS cleanly by having Alice2 + Bob2 + Carol2 (3 humans) where Bob2 is ghost,
    // and Carol2 leaves -> NOT_ENOUGH_PLAYERS -> GAME_RESULTS! Let's also test normal next_round -> GAME_RESULTS
    // when Bob2 is ghost by setting phaseDeadlineAt on the test server? Let's just have 3 humans + 0 bots:
    // Alice + Bob (ghost) + Carol -> Carol leaves -> 2 active players -> GAME_RESULTS -> Bob ghost pruned -> Alice remains!
    const roomMap = (
      server.roomManager as unknown as {
        roomsById: Map<string, { state: { phaseDeadlineAt: number | null } }>;
      }
    ).roomsById;
    const managed = roomMap.get(rA2.data.roomId)!;
    // Play out round 1 via Alice2 + short timeout on Bob2's missing turn
    const gameResultsP = waitForState(alice2, (st) => st.phase === 'ROUND_RESULTS');
    // Trigger AFK fast by adjusting the room's internal state? Even simpler: emit clue/cards/vote or test via Carol leave!
    expect(managed).toBeDefined();
    // Add Carol in a fresh 3-human + 1-bot test? Actually, let's drive Round 1 using handleTimeoutAction timing:
    // We can set phaseDeadlineAt = Date.now() + 20 and call schedulePhaseTimers, OR test with Carol leaving in Scenario C.
    // Let's test BOTH: first trigger GAME_RESULTS via Carol leaving after Bob's grace expired:
    alice2.disconnect();
    await sleep(200); // Alice2's grace also expires -> room with ghost Bob2 + Bot MUST be deleted!
    expect(server.roomManager.getActiveRoomCount()).toBe(0);
    // Discard unused promise
    gameResultsP.catch(() => {});

    // Scenario C: Bob expires mid-game, Carol leaves -> GAME_RESULTS -> Bob ghost pruned -> playAgain has no ghost Bob
    const a3 = await open(url);
    const b3 = await open(url);
    const c3 = await open(url);
    const rA3 = await emitWithAck<SessionJoinResult>((ack) =>
      a3.emit('room:create', { playerName: 'A3', avatar: 'fox', settings: { maxRounds: 2 } }, ack),
    );
    expect(rA3.ok).toBe(true);
    if (!rA3.ok) return;
    await emitWithAck<SessionJoinResult>((ack) =>
      b3.emit('room:join', { roomCode: rA3.data.roomCode, playerName: 'B3', avatar: 'owl' }, ack),
    );
    await emitWithAck<SessionJoinResult>((ack) =>
      c3.emit('room:join', { roomCode: rA3.data.roomCode, playerName: 'C3', avatar: 'cat' }, ack),
    );
    await emitWithAck<void>((ack) => a3.emit('room:start_game', ack));

    b3.disconnect();
    await sleep(200); // B3 grace expires mid-game

    const pEnd3 = waitForState(a3, (st) => st.phase === 'GAME_RESULTS');
    await emitWithAck<void>((ack) => c3.emit('room:leave', ack));
    const endState3 = await pEnd3;
    // Ghost B3 must already be pruned upon entering GAME_RESULTS!
    expect(endState3.players.some((p) => p.name === 'B3')).toBe(false);

    const pWait3 = waitForState(a3, (st) => st.phase === 'WAITING_FOR_PLAYERS');
    const paRes = await emitWithAck<void>((ack) => a3.emit('game:play_again', {}, ack));
    expect(paRes.ok).toBe(true);
    const waitState3 = await pWait3;
    expect(waitState3.players.some((p) => p.name === 'B3')).toBe(false);
    expect(waitState3.players).toHaveLength(1);
  });

  // =========================================================================
  // B3: Bots pause when 0 humans connected and resume on reconnect
  // =========================================================================
  it('B3: pauses bot timers and makes zero AI calls while no human is connected, then resumes on reconnect', async () => {
    let aiCallsWhileDisconnected = 0;
    let humanDisconnected = false;

    const mockClient: BotAnthropicClient = {
      messages: {
        parse: async (params) => {
          if (humanDisconnected) {
            aiCallsWhileDisconnected += 1;
          }
          const content = String(params.messages[0]?.content ?? '');
          const matches = [...content.matchAll(/- (\d+):/g)].map((m) => m[1]!);
          if (content.includes('CHOOSE DECOY')) {
            return { stop_reason: 'end_turn', parsed_output: { cardIds: matches.slice(0, 2) } };
          }
          if (content.includes('VOTE FOR')) {
            return { stop_reason: 'end_turn', parsed_output: { cardId: matches[0]! } };
          }
          return { stop_reason: 'end_turn', parsed_output: { cardId: matches[0]!, clue: 'Moonlit oar' } };
        },
      },
    };

    const tempSrv = createServer({ config: { port: 0, botAiEnabled: false } });
    const catalog = buildDescriptions(tempSrv.cards.map((c) => c.id));
    await tempSrv.stop();

    const server = trackServer(
      createServer({
        config: {
          port: 0,
          reconnectGraceMs: 5_000,
          cardRevealDelayMs: 30,
          botAiEnabled: true,
          anthropicApiKey: undefined,
          geminiApiKey: undefined,
        },
        botDelayMs: { min: 15, max: 30 },
        cardDescriptions: catalog,
        anthropicClient: mockClient,
      }),
    );
    const { url } = await server.start(0);

    const host = await open(url);
    const created = await emitWithAck<SessionJoinResult>((ack) =>
      host.emit('room:create', { playerName: 'Solo', avatar: 'fox', settings: { maxPlayers: 3 } }, ack),
    );
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    await emitWithAck<void>((ack) => host.emit('host:add_bot', {}, ack));
    await emitWithAck<void>((ack) => host.emit('host:add_bot', {}, ack));

    const pClue = waitForState(host, (st) => st.phase === 'CLUE_SUBMISSION');
    await emitWithAck<void>((ack) => host.emit('room:start_game', ack));
    const clueState = await pClue;

    // Submit clue so bots would normally immediately start CARD_SUBMISSION AI calls,
    // wait — disconnect right after submitting clue! Actually even better: disconnect
    // right before bots act, or start a bot-storyteller round. Here we submit clue and disconnect immediately:
    const subPromise = waitForState(host, (st) => st.phase === 'CARD_SUBMISSION');
    await emitWithAck<void>((ack) =>
      host.emit('game:submit_clue', { cardId: clueState.myHand[0]!, clue: 'Lantern harbor' }, ack),
    );
    await subPromise;

    // Wait a moment? No, disconnect right BEFORE bots enter VOTING or disconnect BEFORE clue in round 2!
    // Let's finish round 1 so round 2 has a BOT storyteller, then disconnect BEFORE bots act in round 2!
    const pR1End = waitForState(host, (st) => st.phase === 'ROUND_RESULTS');
    await pR1End;

    // Now advance to Round 2 (bot storyteller!), disconnect immediately on receiving CLUE_SUBMISSION
    // Better yet, disconnect BEFORE calling next_round? No, only host can call next_round.
    // Give botDelayMs enough time? No, with botDelayMs 15..30, AI starts immediately on next_round.
    // So instead test the exact repro: host disconnects while in CARD_SUBMISSION with a slow bot delay,
    // OR host disconnects in ROUND_RESULTS? Wait: in B3, when human disconnects in CLUE_SUBMISSION and
    // another phase isn't active yet, bots are aborted; when human reconnects, bots resume and finish the phase!
    // Let's test with a fresh room where botDelayMs is 200ms and host disconnects during CLUE_SUBMISSION
    // when bot is storyteller? Wait: Round 1 storyteller is seat 0 (host).
    // Let's test pausing in CARD_SUBMISSION: disconnect right after submit_clue when botDelay is slow,
    // assert bots do NOT complete CARD_SUBMISSION while host is disconnected, then reconnect -> bots resume and complete!
    const slowBotServer = trackServer(
      createServer({
        config: {
          port: 0,
          reconnectGraceMs: 5_000,
          cardRevealDelayMs: 30,
          botAiEnabled: true,
          anthropicApiKey: undefined,
          geminiApiKey: undefined,
        },
        botDelayMs: { min: 150, max: 200 },
        cardDescriptions: catalog,
        anthropicClient: mockClient,
      }),
    );
    const { url: url2 } = await slowBotServer.start(0);
    const h2 = await open(url2);
    const c2 = await emitWithAck<SessionJoinResult>((ack) =>
      h2.emit('room:create', { playerName: 'Solo2', avatar: 'fox', settings: { maxPlayers: 3 } }, ack),
    );
    expect(c2.ok).toBe(true);
    if (!c2.ok) return;
    await emitWithAck<void>((ack) => h2.emit('host:add_bot', {}, ack));
    await emitWithAck<void>((ack) => h2.emit('host:add_bot', {}, ack));
    const pClue2 = waitForState(h2, (st) => st.phase === 'CLUE_SUBMISSION');
    await emitWithAck<void>((ack) => h2.emit('room:start_game', ack));
    const clue2 = await pClue2;

    await emitWithAck<void>((ack) =>
      h2.emit('game:submit_clue', { cardId: clue2.myHand[0]!, clue: 'Silent compass' }, ack),
    );
    // Disconnect immediately before bots commit
    humanDisconnected = true;
    aiCallsWhileDisconnected = 0;
    h2.disconnect();

    // Wait well past botDelayMs (200ms) -> bots MUST be paused and NOT advance phase or call AI
    await sleep(350);
    expect(aiCallsWhileDisconnected).toBe(0);
    const opsWhileOffline = slowBotServer.roomManager.getOpsStats();
    expect(opsWhileOffline.rooms[0]?.phase).toBe('CARD_SUBMISSION');

    // Reconnect -> bots MUST resume and finish the round!
    humanDisconnected = false;
    const h2Back = await open(url2);
    const r2Back = await emitWithAck<SessionJoinResult>((ack) =>
      h2Back.emit(
        'room:join',
        {
          roomCode: c2.data.roomCode,
          playerName: 'Solo2',
          avatar: 'fox',
          reconnectToken: c2.data.reconnectToken,
        },
        ack,
      ),
    );
    expect(r2Back.ok).toBe(true);
    const resultsAfterResume = await waitForState(h2Back, (st) => st.phase === 'ROUND_RESULTS');
    expect(resultsAfterResume.phase).toBe('ROUND_RESULTS');
  });

  // =========================================================================
  // M6: Self-rejoin without token treats same-room re-join as reattach
  // =========================================================================
  it('M6: handles same-socket re-join to the same room without deleting the room', async () => {
    const server = trackServer(createServer({ config: { port: 0, botAiEnabled: false } }));
    const { url } = await server.start(0);

    const s1 = await open(url);
    const created = await emitWithAck<SessionJoinResult>((ack) =>
      s1.emit('room:create', { playerName: 'Alice', avatar: 'fox' }, ack),
    );
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const selfRejoin = await emitWithAck<SessionJoinResult>((ack) =>
      s1.emit('room:join', { roomCode: created.data.roomCode, playerName: 'Alice2', avatar: 'owl' }, ack),
    );
    expect(selfRejoin.ok).toBe(true);
    if (!selfRejoin.ok) return;
    expect(selfRejoin.data.playerId).toBe(created.data.playerId);
    expect(server.roomManager.getActiveRoomCount()).toBe(1);

    const readyRes = await emitWithAck<void>((ack) => s1.emit('room:ready', { isReady: true }, ack));
    expect(readyRes.ok).toBe(true);
  });

  // =========================================================================
  // M7: AFK timer honors phaseDeadlineAt and isn't reset by partial submissions
  // =========================================================================
  it('M7: AFK timer honors phaseDeadlineAt without clamping to turnAfkTimeoutMs and is not reset by partial submissions', async () => {
    const server = trackServer(
      createServer({
        config: {
          port: 0,
          botAiEnabled: false,
          turnAfkTimeoutMs: 120, // much smaller than turnTimeoutSeconds=180
          cardRevealDelayMs: 30,
        },
      }),
    );
    const { url } = await server.start(0);

    const [s1, s2, s3] = await Promise.all([open(url), open(url), open(url)]);
    const r1 = await emitWithAck<SessionJoinResult>((ack) =>
      s1.emit(
        'room:create',
        { playerName: 'A', avatar: 'fox', settings: { turnTimeoutSeconds: 180 } },
        ack,
      ),
    );
    expect(r1.ok).toBe(true);
    if (!r1.ok) return;
    await emitWithAck<SessionJoinResult>((ack) =>
      s2.emit('room:join', { roomCode: r1.data.roomCode, playerName: 'B', avatar: 'owl' }, ack),
    );
    await emitWithAck<SessionJoinResult>((ack) =>
      s3.emit('room:join', { roomCode: r1.data.roomCode, playerName: 'C', avatar: 'cat' }, ack),
    );

    const clueStates = await Promise.all([
      waitForState(s1, (st) => st.phase === 'CLUE_SUBMISSION'),
      waitForState(s2, (st) => st.phase === 'CLUE_SUBMISSION'),
      waitForState(s3, (st) => st.phase === 'CLUE_SUBMISSION'),
      emitWithAck<void>((ack) => s1.emit('room:start_game', ack)),
    ]);

    // Wait > turnAfkTimeoutMs (120ms): AFK MUST NOT fire because phaseDeadlineAt is 180s away!
    await sleep(250);
    const ops = server.roomManager.getOpsStats();
    expect(ops.rooms[0]?.phase).toBe('CLUE_SUBMISSION');

    // Submit clue -> CARD_SUBMISSION, capture turnTimer reference, verify partial submit keeps same timer!
    const states = clueStates.slice(0, 3) as SanitizedGameState[];
    const sockets = [s1, s2, s3];
    const tellerIdx = states.findIndex((st) => st.isStoryteller);
    const nonTellerIdx = tellerIdx === 0 ? 1 : 0;

    const pSub = waitForState(sockets[nonTellerIdx]!, (st) => st.phase === 'CARD_SUBMISSION');
    await emitWithAck<void>((ack) =>
      sockets[tellerIdx]!.emit(
        'game:submit_clue',
        { cardId: states[tellerIdx]!.myHand[0]!, clue: 'Clockwork sky' },
        ack,
      ),
    );
    const subState = await pSub;

    const roomsMap = (
      server.roomManager as unknown as { roomsById: Map<string, { turnTimer?: unknown }> }
    ).roomsById;
    const timerBeforePartial = roomsMap.get(r1.data.roomId)!.turnTimer;
    expect(timerBeforePartial).toBeDefined();

    // Non-storyteller 1 submits cards (partial submission: 1 of 2 non-storytellers)
    const partialRes = await emitWithAck<void>((ack) =>
      sockets[nonTellerIdx]!.emit(
        'game:submit_cards',
        { cardIds: subState.myHand.slice(0, 2) },
        ack,
      ),
    );
    expect(partialRes.ok).toBe(true);
    const timerAfterPartial = roomsMap.get(r1.data.roomId)!.turnTimer;
    expect(timerAfterPartial).toBe(timerBeforePartial);
  });

  // =========================================================================
  // M9: sweepInactiveRooms emits ROOM_EXPIRED and leaves channel
  // =========================================================================
  it('M9: sweepInactiveRooms emits ROOM_EXPIRED to connected sockets and removes them from the room', async () => {
    const server = trackServer(
      createServer({
        config: { port: 0, botAiEnabled: false, inactiveRoomTtlMs: 1_000 },
      }),
    );
    const { url } = await server.start(0);

    const s1 = await open(url);
    const created = await emitWithAck<SessionJoinResult>((ack) =>
      s1.emit('room:create', { playerName: 'Idle', avatar: 'fox' }, ack),
    );
    expect(created.ok).toBe(true);

    const errorP = new Promise<{ message: string; code?: string }>((resolve) => {
      s1.once('room:error', resolve);
    });

    const removed = server.roomManager.sweepInactiveRooms(Date.now() + 2_000);
    expect(removed).toBe(1);

    const err = await errorP;
    expect(err.code).toBe('ROOM_EXPIRED');

    const readyRes = await emitWithAck<void>((ack) => s1.emit('room:ready', { isReady: true }, ack));
    expect(readyRes.ok).toBe(false);
    if (!readyRes.ok) {
      expect(readyRes.code).toBe('NOT_IN_ROOM');
    }
  });

  // =========================================================================
  // M11: playAgain clears usedClues and botBrain room quota; no chatHistory
  // =========================================================================
  it('M11: clears usedClues and botBrain room AI call count on playAgain, and omits chatHistory', async () => {
    let parseCount = 0;
    const mockClient: BotAnthropicClient = {
      messages: {
        parse: async (params) => {
          parseCount += 1;
          const content = String(params.messages[0]?.content ?? '');
          const matches = [...content.matchAll(/- (\d+):/g)].map((m) => m[1]!);
          if (content.includes('CHOOSE DECOY')) {
            return { stop_reason: 'end_turn', parsed_output: { cardIds: matches.slice(0, 2) } };
          }
          if (content.includes('VOTE FOR')) {
            return { stop_reason: 'end_turn', parsed_output: { cardId: matches[0]! } };
          }
          return { stop_reason: 'end_turn', parsed_output: { cardId: matches[0]!, clue: `Clue ${parseCount}` } };
        },
      },
    };

    const tempSrv = createServer({ config: { port: 0, botAiEnabled: false } });
    const catalog = buildDescriptions(tempSrv.cards.map((c) => c.id));
    await tempSrv.stop();

    const server = trackServer(
      createServer({
        config: {
          port: 0,
          cardRevealDelayMs: 20,
          botAiEnabled: true,
          botAiMaxCallsPerRoom: 10,
          anthropicApiKey: undefined,
          geminiApiKey: undefined,
        },
        botDelayMs: { min: 10, max: 20 },
        cardDescriptions: catalog,
        anthropicClient: mockClient,
      }),
    );
    const { url } = await server.start(0);

    const host = await open(url);
    const created = await emitWithAck<SessionJoinResult>((ack) =>
      host.emit(
        'room:create',
        { playerName: 'Alice', avatar: 'fox', settings: { maxPlayers: 3, maxRounds: 1 } },
        ack,
      ),
    );
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const roomId = created.data.roomId;

    await emitWithAck<void>((ack) => host.emit('host:add_bot', {}, ack));
    await emitWithAck<void>((ack) => host.emit('host:add_bot', {}, ack));

    const pClue = waitForState(host, (st) => st.phase === 'CLUE_SUBMISSION');
    await emitWithAck<void>((ack) => host.emit('room:start_game', ack));
    const clueSt = await pClue;

    const pRes = waitForState(host, (st) => st.phase === 'ROUND_RESULTS');
    await emitWithAck<void>((ack) =>
      host.emit('game:submit_clue', { cardId: clueSt.myHand[0]!, clue: 'Round one clue' }, ack),
    );
    await pRes;

    const pEnd = waitForState(host, (st) => st.phase === 'GAME_RESULTS');
    await emitWithAck<void>((ack) => host.emit('game:next_round', {}, ack));
    await pEnd;

    expect(server.botBrain.getRoomAiCallCount(roomId)).toBeGreaterThan(0);

    const roomsMap = (
      server.roomManager as unknown as {
        roomsById: Map<string, { usedClues: Set<string>; chatHistory?: unknown }>;
      }
    ).roomsById;
    const managedRoom = roomsMap.get(roomId)!;
    expect(managedRoom.usedClues.size).toBeGreaterThan(0);
    expect('chatHistory' in managedRoom).toBe(false);

    const pLobby = waitForState(host, (st) => st.phase === 'LOBBY');
    await emitWithAck<void>((ack) => host.emit('game:play_again', {}, ack));
    await pLobby;

    expect(managedRoom.usedClues.size).toBe(0);
    expect(server.botBrain.getRoomAiCallCount(roomId)).toBe(0);
  });

  // =========================================================================
  // S1, S10, S13: /ops/stats hardening, CORS without credentials, JSON error middleware
  // =========================================================================
  it('S1/S10/S13: /ops/stats returns 404 when unset, omits CORS, redacts private codes; CORS * has no credentials; malformed JSON returns clean JSON', async () => {
    // 1. Server with OPS_ADMIN_TOKEN unset and CORS '*'
    const srvUnset = trackServer(
      createServer({
        config: {
          port: 0,
          opsAdminToken: undefined,
          corsOrigins: ['*'],
          botAiEnabled: false,
        },
      }),
    );
    const { url: url1 } = await srvUnset.start(0);

    const ops404 = await fetch(`${url1}/ops/stats`, {
      headers: { Origin: 'https://evil.example.com' },
    });
    expect(ops404.status).toBe(404);
    expect(ops404.headers.get('access-control-allow-origin')).toBeNull();

    // S10: '*' CORS without credentials
    const corsRes = await fetch(`${url1}/api/rooms/public`, {
      headers: { Origin: 'https://evil.example.com' },
    });
    expect(corsRes.headers.get('access-control-allow-origin')).toBe('*');
    expect(corsRes.headers.get('access-control-allow-credentials')).toBeNull();

    // S13: Malformed JSON returns { error, code } with no stack
    const badJson = await fetch(`${url1}/api/rooms/public`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{invalid-json',
    });
    expect(badJson.status).toBe(400);
    const badJsonBody = (await badJson.json()) as { error?: string; code?: string };
    expect(badJsonBody.code).toBe('INVALID_JSON');
    expect(badJsonBody.error).toBeTruthy();
    expect(JSON.stringify(badJsonBody)).not.toContain('SyntaxError');

    // 2. Server with OPS_ADMIN_TOKEN set
    const srvProtected = trackServer(
      createServer({
        config: {
          port: 0,
          opsAdminToken: 'secret-ops-token',
          corsOrigins: ['*'],
          botAiEnabled: false,
        },
      }),
    );
    const { url: url2 } = await srvProtected.start(0);

    const sPub = await open(url2);
    const rPub = await emitWithAck<SessionJoinResult>((ack) =>
      sPub.emit(
        'room:create',
        { playerName: 'Pub', avatar: 'fox', settings: { visibility: 'public' } },
        ack,
      ),
    );
    const sPriv = await open(url2);
    const rPriv = await emitWithAck<SessionJoinResult>((ack) =>
      sPriv.emit(
        'room:create',
        { playerName: 'Priv', avatar: 'owl', settings: { visibility: 'private' } },
        ack,
      ),
    );
    expect(rPub.ok && rPriv.ok).toBe(true);
    if (!rPub.ok || !rPriv.ok) return;

    const wrongLenOps = await fetch(`${url2}/ops/stats`, {
      headers: { 'x-ops-token': 'short', Origin: 'https://evil.example.com' },
    });
    expect(wrongLenOps.status).toBe(401);
    expect(wrongLenOps.headers.get('access-control-allow-origin')).toBeNull();

    const okOps = await fetch(`${url2}/ops/stats`, {
      headers: { 'x-ops-token': 'secret-ops-token', Origin: 'https://evil.example.com' },
    });
    expect(okOps.status).toBe(200);
    expect(okOps.headers.get('access-control-allow-origin')).toBeNull();
    const opsData = (await okOps.json()) as {
      rooms: Array<{ roomId: string; roomCode: string; visibility: string }>;
    };
    const privEntry = opsData.rooms.find((r) => r.roomId === rPriv.data.roomId);
    const pubEntry = opsData.rooms.find((r) => r.roomId === rPub.data.roomId);
    expect(privEntry?.roomCode).toBe('[REDACTED]');
    expect(privEntry?.roomCode).not.toBe(rPriv.data.roomCode);
    expect(pubEntry?.roomCode).toBe(rPub.data.roomCode);
  });

  // =========================================================================
  // S2 & S3/L4: Player-keyed rate limits, bounded buckets, profile broadcast, HTTP client IP
  // =========================================================================
  it('S2/S3: keys in-room limits by playerId across reconnect, throttles list_public/leave, avoids non-host profile broadcast, uses proxy IP for HTTP, and bounds buckets', async () => {
    // Bounded SlidingWindowRateLimiter unit check
    const bounded = new SlidingWindowRateLimiter(3);
    bounded.consume('k1', 5, 10_000, 1000);
    bounded.consume('k2', 5, 10_000, 1001);
    bounded.consume('k3', 5, 10_000, 1002);
    bounded.consume('k4', 5, 10_000, 1003);
    expect(bounded.getBucketCount()).toBe(3);

    const server = trackServer(createServer({ config: { port: 0, botAiEnabled: false } }));
    const { url } = await server.start(0);

    const host = await open(url);
    const created = await emitWithAck<SessionJoinResult>((ack) =>
      host.emit(
        'room:create',
        { playerName: 'Host', avatar: 'fox', settings: { visibility: 'public' } },
        ack,
      ),
    );
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const guest = await open(url);
    const joined = await emitWithAck<SessionJoinResult>((ack) =>
      guest.emit(
        'room:join',
        { roomCode: created.data.roomCode, playerName: 'Spammer', avatar: 'owl' },
        ack,
      ),
    );
    expect(joined.ok).toBe(true);
    if (!joined.ok) return;

    // Exhaust chat limit (12 / 10s)
    let ok1 = 0;
    for (let i = 0; i < 14; i += 1) {
      const r = await emitWithAck<void>((ack) => guest.emit('chat:send', { text: `m${i}` }, ack));
      if (r.ok) ok1 += 1;
    }
    expect(ok1).toBe(12);

    // Reconnect with reconnectToken -> new socket.id, SAME playerId -> STILL rate-limited!
    const guest2 = await open(url);
    const rejoined = await emitWithAck<SessionJoinResult>((ack) =>
      guest2.emit(
        'room:join',
        {
          roomCode: created.data.roomCode,
          playerName: 'Spammer',
          avatar: 'owl',
          reconnectToken: joined.data.reconnectToken,
        },
        ack,
      ),
    );
    expect(rejoined.ok).toBe(true);
    const afterReconnectChat = await emitWithAck<void>((ack) =>
      guest2.emit('chat:send', { text: 'bypass?' }, ack),
    );
    expect(afterReconnectChat.ok).toBe(false);
    if (!afterReconnectChat.ok) {
      expect(afterReconnectChat.code).toBe('RATE_LIMITED');
    }

    // Non-host profile updates must NOT trigger room:public_list broadcast; host no-op must not either
    const bystander = await open(url);
    let publicBroadcasts = 0;
    bystander.on('room:public_list', () => {
      publicBroadcasts += 1;
    });
    for (let i = 0; i < 5; i += 1) {
      await emitWithAck<void>((ack) =>
        guest2.emit('player:update_profile', { playerName: `Guest${i}` }, ack),
      );
    }
    await emitWithAck<void>((ack) =>
      host.emit('player:update_profile', { playerName: 'Host' }, ack),
    );
    await sleep(60);
    expect(publicBroadcasts).toBe(0);

    // Host changing name DOES broadcast public rooms
    await emitWithAck<void>((ack) =>
      host.emit('player:update_profile', { playerName: 'NewHost' }, ack),
    );
    await sleep(60);
    expect(publicBroadcasts).toBe(1);

    // room:list_public is per-IP rate limited (30 / 10s)
    let listAllowed = 0;
    for (let i = 0; i < 35; i += 1) {
      const r = await emitWithAck<PublicRoomSummary[]>((ack) =>
        bystander.emit('room:list_public', ack),
      );
      if (r.ok) listAllowed += 1;
    }
    expect(listAllowed).toBe(30);

    // room:leave is per-IP rate limited (20 / 10s)
    let leaveAllowed = 0;
    for (let i = 0; i < 25; i += 1) {
      const r = await emitWithAck<void>((ack) => bystander.emit('room:leave', ack));
      if (r.ok) leaveAllowed += 1;
    }
    expect(leaveAllowed).toBe(20);

    // S3/L4: HTTP limiter uses cf-connecting-ip so exhausting IP1 does not affect IP2
    for (let i = 0; i < 120; i += 1) {
      const res = await fetch(`${url}/api/rooms/public`, {
        headers: { 'cf-connecting-ip': '198.51.100.1' },
      });
      expect(res.status).toBe(200);
    }
    const ip1Limited = await fetch(`${url}/api/rooms/public`, {
      headers: { 'cf-connecting-ip': '198.51.100.1' },
    });
    expect(ip1Limited.status).toBe(429);

    const ip2Ok = await fetch(`${url}/api/rooms/public`, {
      headers: { 'cf-connecting-ip': '203.0.113.99' },
    });
    expect(ip2Ok.status).toBe(200);
  });

  // =========================================================================
  // S6/D10: JWT shape gate, verifyAccessToken timeout, concurrent socket cap, room caps
  // =========================================================================
  it('S6/D10: rejects non-JWT tokens pre-verify, times out hanging verifier, caps concurrent sockets and active rooms', async () => {
    let verifyCalls = 0;
    const server = trackServer(
      createServer({
        config: {
          port: 0,
          botAiEnabled: false,
          maxConcurrentSocketsPerIp: 3,
          maxActiveRoomsPerIp: 2,
          maxActiveRooms: 3,
        },
        verifyAccessTokenTimeoutMs: 80,
        verifyAccessToken: async (token) => {
          verifyCalls += 1;
          if (token === JWT_A) {
            // Simulate hanging Supabase call
            return new Promise<string | undefined>(() => {});
          }
          return undefined;
        },
      }),
    );
    const { url } = await server.start(0);

    // Non-JWT tokens (short & 50KB) must NOT invoke verifyAccessToken
    const sBad1 = await open(url, {
      auth: { accessToken: 'not-a-jwt' },
      extraHeaders: { 'cf-connecting-ip': '198.51.100.10' },
    });
    const sBad2 = await open(url, {
      auth: { accessToken: 'x'.repeat(5000) },
      extraHeaders: { 'cf-connecting-ip': '198.51.100.10' },
    });
    expect(verifyCalls).toBe(0);
    sBad1.disconnect();
    sBad2.disconnect();
    await sleep(30);

    // Hanging JWT verifier times out cleanly (~80ms) and connects as guest
    const started = Date.now();
    const sHanging = await open(url, {
      auth: { accessToken: JWT_A },
      extraHeaders: { 'cf-connecting-ip': '198.51.100.11' },
    });
    const elapsed = Date.now() - started;
    expect(verifyCalls).toBe(1);
    expect(elapsed).toBeLessThan(1000);
    sHanging.disconnect();
    await sleep(30);

    // Concurrent socket cap per IP (3)
    const ip = '198.51.100.20';
    const c1 = await open(url, { extraHeaders: { 'cf-connecting-ip': ip } });
    const c2 = await open(url, { extraHeaders: { 'cf-connecting-ip': ip } });
    const c3 = await open(url, { extraHeaders: { 'cf-connecting-ip': ip } });
    await expect(
      connectClient(url, { extraHeaders: { 'cf-connecting-ip': ip } }),
    ).rejects.toThrow(/TOO_MANY_CONNECTIONS/);

    // Releasing a socket frees the slot
    c3.disconnect();
    await sleep(40);
    const c4 = await open(url, { extraHeaders: { 'cf-connecting-ip': ip } });
    expect(c4.connected).toBe(true);

    // Per-IP active room cap (2) and global active room cap (3)
    const r1 = await emitWithAck<SessionJoinResult>((ack) =>
      c1.emit('room:create', { playerName: 'H1', avatar: 'fox' }, ack),
    );
    const r2 = await emitWithAck<SessionJoinResult>((ack) =>
      c2.emit('room:create', { playerName: 'H2', avatar: 'owl' }, ack),
    );
    const r3 = await emitWithAck<SessionJoinResult>((ack) =>
      c4.emit('room:create', { playerName: 'H3', avatar: 'cat' }, ack),
    );
    expect(r1.ok).toBe(true);
    expect(r2.ok).toBe(true);
    expect(r3.ok).toBe(false);
    if (!r3.ok) expect(r3.code).toBe('TOO_MANY_ROOMS');

    // Different IP can create the 3rd global room, 4th hits global SERVER_ROOM_LIMIT
    const other1 = await open(url, { extraHeaders: { 'cf-connecting-ip': '198.51.100.21' } });
    const other2 = await open(url, { extraHeaders: { 'cf-connecting-ip': '198.51.100.22' } });
    const rGlobal3 = await emitWithAck<SessionJoinResult>((ack) =>
      other1.emit('room:create', { playerName: 'H4', avatar: 'fox' }, ack),
    );
    const rGlobal4 = await emitWithAck<SessionJoinResult>((ack) =>
      other2.emit('room:create', { playerName: 'H5', avatar: 'owl' }, ack),
    );
    expect(rGlobal3.ok).toBe(true);
    expect(rGlobal4.ok).toBe(false);
    if (!rGlobal4.ok) expect(rGlobal4.code).toBe('SERVER_ROOM_LIMIT');

    // Per-IP socket connection rate limit (60 / 60s)
    const floodIp = '198.51.100.99';
    for (let i = 0; i < 60; i += 1) {
      const s = await connectClient(url, { extraHeaders: { 'cf-connecting-ip': floodIp } });
      s.disconnect();
    }
    await expect(
      connectClient(url, { extraHeaders: { 'cf-connecting-ip': floodIp } }),
    ).rejects.toThrow(/RATE_LIMITED/);
  });

  // =========================================================================
  // S7 & S12: Raw max before sanitize, invisible/bidi stripping, 16KB buffer cap
  // =========================================================================
  it('S7/S12: strips invisible & bidi chars, rejects raw oversized strings in Zod, and enforces 16KB socket buffer', async () => {
    // S12 unit checks
    expect(sanitizeText('\u200B\u200C\u200D\u200E\u200F\uFEFF\u034F')).toBe('');
    expect(sanitizeText('\u202Espoofed\u202C')).toBe('spoofed');
    expect(sanitizeText('\u2060hello\u2066world\u2069')).toBe('helloworld');
    expect(playerNameSchema.safeParse('\u200B').success).toBe(false);

    // S7 raw .max() before sanitize transform
    expect(chatMessageSchema.safeParse({ text: ' '.repeat(2_000) + 'hi' }).success).toBe(false);

    const server = trackServer(createServer({ config: { port: 0, botAiEnabled: false } }));
    const { url } = await server.start(0);

    const s1 = await open(url);
    const badName = await emitWithAck<SessionJoinResult>((ack) =>
      s1.emit('room:create', { playerName: '\u200B', avatar: 'fox' }, ack),
    );
    expect(badName.ok).toBe(false);

    const created = await emitWithAck<SessionJoinResult>((ack) =>
      s1.emit('room:create', { playerName: 'Clean', avatar: 'fox' }, ack),
    );
    expect(created.ok).toBe(true);

    // Oversized whitespace chat rejected by Zod
    const oversizedChat = await emitWithAck<void>((ack) =>
      s1.emit('chat:send', { text: ' '.repeat(1_500) + 'hi' }, ack),
    );
    expect(oversizedChat.ok).toBe(false);
    if (!oversizedChat.ok) expect(oversizedChat.code).toBe('VALIDATION_ERROR');

    // > 16KB socket frame triggers Engine.IO disconnect (maxHttpBufferSize)
    const disconnectedP = new Promise<void>((resolve) => s1.once('disconnect', () => resolve()));
    s1.emit('chat:send', { text: 'a'.repeat(20_000) });
    await disconnectedP;
    expect(s1.connected).toBe(false);
  });

  // =========================================================================
  // S9: View key read ONLY from handshake.auth.k + rate-limited failed attempts per IP
  // =========================================================================
  it('S9: ignores query ?k=, accepts auth.k, and rate-limits failed view-key attempts per IP', async () => {
    const server = trackServer(
      createServer({
        config: {
          port: 0,
          botAiEnabled: false,
          viewKey: 'owner-secret-key',
          maxConcurrentSocketsPerIp: 30,
        },
      }),
    );
    const { url } = await server.start(0);

    // Passing via query string MUST NOT work
    const querySock = await open(url, {
      query: { k: 'owner-secret-key' },
      extraHeaders: { 'cf-connecting-ip': '198.51.100.30' },
    });
    const authSock = await open(url, {
      auth: { k: 'owner-secret-key' },
      extraHeaders: { 'cf-connecting-ip': '198.51.100.31' },
    });
    const plainSock = await open(url, {
      extraHeaders: { 'cf-connecting-ip': '198.51.100.32' },
    });

    const created = await emitWithAck<SessionJoinResult>((ack) =>
      authSock.emit('room:create', { playerName: 'Owner', avatar: 'fox' }, ack),
    );
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    await emitWithAck<SessionJoinResult>((ack) =>
      querySock.emit(
        'room:join',
        { roomCode: created.data.roomCode, playerName: 'Query', avatar: 'owl' },
        ack,
      ),
    );
    await emitWithAck<SessionJoinResult>((ack) =>
      plainSock.emit(
        'room:join',
        { roomCode: created.data.roomCode, playerName: 'Plain', avatar: 'cat' },
        ack,
      ),
    );

    const socks = [authSock, querySock, plainSock];
    const clueRes = await Promise.all([
      ...socks.map((s) => waitForState(s, (st) => st.phase === 'CLUE_SUBMISSION')),
      emitWithAck<void>((ack) => authSock.emit('room:start_game', ack)),
    ]);
    const states = clueRes.slice(0, 3) as SanitizedGameState[];
    const tellerIdx = states.findIndex((st) => st.isStoryteller);
    const tellerCard = states[tellerIdx]!.myHand[0]!;

    const subP = socks.map((s) => waitForState(s, (st) => st.phase === 'CARD_SUBMISSION'));
    await emitWithAck<void>((ack) =>
      socks[tellerIdx]!.emit('game:submit_clue', { cardId: tellerCard, clue: 'Secret view' }, ack),
    );
    const [authState, queryState, plainState] = await Promise.all(subP);
    expect(authState!.storytellerCardId).toBe(tellerCard);
    expect(queryState!.storytellerCardId).toBeNull();
    expect(plainState!.storytellerCardId).toBeNull();

    // Brute-force IP makes 10 failed auth.k attempts -> 11th attempt with CORRECT key is denied!
    const bruteIp = '198.51.100.40';
    for (let i = 0; i < 10; i += 1) {
      const s = await open(url, {
        auth: { k: `wrong-${i}` },
        extraHeaders: { 'cf-connecting-ip': bruteIp },
      });
      s.disconnect();
    }
    await sleep(30);
    const bruteRight = await open(url, {
      auth: { k: 'owner-secret-key' },
      extraHeaders: { 'cf-connecting-ip': bruteIp },
    });
    const joinedAfterBrute = await emitWithAck<SessionJoinResult>((ack) =>
      bruteRight.emit(
        'room:join',
        { roomCode: created.data.roomCode, playerName: 'Brute', avatar: 'moon' },
        ack,
      ),
    );
    // Room doesn't allow late join, so inspect socket grant by creating a fresh room with bots
    expect(joinedAfterBrute.ok).toBe(false);
    const bruteCreate = await emitWithAck<SessionJoinResult>((ack) =>
      bruteRight.emit('room:create', { playerName: 'BruteHost', avatar: 'fox' }, ack),
    );
    expect(bruteCreate.ok).toBe(true);
    await emitWithAck<void>((ack) => bruteRight.emit('host:add_bot', {}, ack));
    await emitWithAck<void>((ack) => bruteRight.emit('host:add_bot', {}, ack));
    const bruteClueP = waitForState(bruteRight, (st) => st.phase === 'CLUE_SUBMISSION');
    await emitWithAck<void>((ack) => bruteRight.emit('room:start_game', ack));
    const bruteClue = await bruteClueP;
    const bruteSubP = waitForState(bruteRight, (st) => st.phase === 'CARD_SUBMISSION');
    await emitWithAck<void>((ack) =>
      bruteRight.emit(
        'game:submit_clue',
        { cardId: bruteClue.myHand[0]!, clue: 'Blocked oracle' },
        ack,
      ),
    );
    const bruteSub = await bruteSubP;
    expect(bruteSub.storytellerCardId).toBeNull();
  });

  // =========================================================================
  // S11/D3 & D4: Token rotation, unconditional userId sync on reattach, same userId reattach
  // =========================================================================
  it('S11/D3/D4: rotates reconnectToken, clears userId on signed-out reattach, and reattaches duplicate verified userId', async () => {
    const persisted: PersistCompletedGameInput[] = [];
    const server = trackServer(
      createServer({
        config: { port: 0, botAiEnabled: false, cardRevealDelayMs: 20 },
        botDelayMs: { min: 10, max: 20 },
        verifyAccessToken: async (tok) => (tok === JWT_A ? UUID_A : undefined),
        persistence: {
          isEnabled: () => true,
          persistCompletedGame: async (input) => {
            persisted.push(input);
          },
        },
      }),
    );
    const { url } = await server.start(0);

    // D4: Signed-in user joins on tab 1, then joins same room on tab 2 WITHOUT reconnectToken -> reattaches!
    const tab1 = await open(url, { auth: { accessToken: JWT_A } });
    const created = await emitWithAck<SessionJoinResult>((ack) =>
      tab1.emit(
        'room:create',
        { playerName: 'SignedUser', avatar: 'fox', settings: { maxRounds: 1 } },
        ack,
      ),
    );
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const tok1 = created.data.reconnectToken;

    const tab1Superseded = new Promise<{ code?: string }>((resolve) =>
      tab1.once('room:error', resolve),
    );
    const tab2 = await open(url, { auth: { accessToken: JWT_A } });
    const tab2SessionEvent = new Promise<{ reconnectToken: string }>((resolve) =>
      tab2.once('player:session', resolve),
    );
    const tab2Join = await emitWithAck<SessionJoinResult>((ack) =>
      tab2.emit(
        'room:join',
        { roomCode: created.data.roomCode, playerName: 'SignedUserTab2', avatar: 'owl' },
        ack,
      ),
    );
    expect(tab2Join.ok).toBe(true);
    if (!tab2Join.ok) return;
    expect(tab2Join.data.playerId).toBe(created.data.playerId);
    expect(tab2Join.data.state.players).toHaveLength(1);
    expect(tab2Join.data.reconnectToken).not.toBe(tok1);
    expect((await tab2SessionEvent).reconnectToken).toBe(tab2Join.data.reconnectToken);
    expect((await tab1Superseded).code).toBe('SESSION_SUPERSEDED');

    // Old token tok1 must NO LONGER work to reattach after rotation
    const staleTab = await open(url);
    const staleJoin = await emitWithAck<SessionJoinResult>((ack) =>
      staleTab.emit(
        'room:join',
        {
          roomCode: created.data.roomCode,
          playerName: 'Thief',
          avatar: 'cat',
          reconnectToken: tok1,
        },
        ack,
      ),
    );
    expect(staleJoin.ok).toBe(true);
    if (staleJoin.ok) {
      // Joined as a brand new lobby seat, NOT the original playerId!
      expect(staleJoin.data.playerId).not.toBe(created.data.playerId);
      await emitWithAck<void>((ack) => staleTab.emit('room:leave', ack));
    }

    // S11/D3: Reattach WITHOUT accessToken (signed out) clears session.userId before persistence!
    await emitWithAck<void>((ack) => tab2.emit('host:add_bot', {}, ack));
    await emitWithAck<void>((ack) => tab2.emit('host:add_bot', {}, ack));

    const guestTab = await open(url); // no accessToken!
    const guestReattach = await emitWithAck<SessionJoinResult>((ack) =>
      guestTab.emit(
        'room:join',
        {
          roomCode: created.data.roomCode,
          playerName: 'SignedUser',
          avatar: 'fox',
          reconnectToken: tab2Join.data.reconnectToken,
        },
        ack,
      ),
    );
    expect(guestReattach.ok).toBe(true);
    if (!guestReattach.ok) return;
    expect(guestReattach.data.playerId).toBe(created.data.playerId);

    const pClue = waitForState(guestTab, (st) => st.phase === 'CLUE_SUBMISSION');
    await emitWithAck<void>((ack) => guestTab.emit('room:start_game', ack));
    const clueSt = await pClue;
    const pRes = waitForState(guestTab, (st) => st.phase === 'ROUND_RESULTS');
    await emitWithAck<void>((ack) =>
      guestTab.emit('game:submit_clue', { cardId: clueSt.myHand[0]!, clue: 'Sign out check' }, ack),
    );
    await pRes;
    const pEnd = waitForState(guestTab, (st) => st.phase === 'GAME_RESULTS');
    await emitWithAck<void>((ack) => guestTab.emit('game:next_round', {}, ack));
    await pEnd;

    expect(persisted).toHaveLength(1);
    expect(persisted[0]!.userIdsByPlayerId.has(created.data.playerId)).toBe(false);
  });

  // =========================================================================
  // B6 (room-manager part): skip AI when remaining <= 100ms, else pass min(configTimeout, remaining)
  // =========================================================================
  it('B6: skips AI when remaining time before bot deadline <= 100ms, and passes bounded timeoutMs otherwise', async () => {
    let parseCalls = 0;
    const mockClient: BotAnthropicClient = {
      messages: {
        parse: async (params) => {
          parseCalls += 1;
          const content = String(params.messages[0]?.content ?? '');
          const matches = [...content.matchAll(/- (\d+):/g)].map((m) => m[1]!);
          if (content.includes('CHOOSE DECOY')) {
            return { stop_reason: 'end_turn', parsed_output: { cardIds: matches.slice(0, 2) } };
          }
          if (content.includes('VOTE FOR')) {
            return { stop_reason: 'end_turn', parsed_output: { cardId: matches[0]! } };
          }
          return { stop_reason: 'end_turn', parsed_output: { cardId: matches[0]!, clue: 'B6 clue' } };
        },
      },
    };

    const tempSrv = createServer({ config: { port: 0, botAiEnabled: false } });
    const catalog = buildDescriptions(tempSrv.cards.map((c) => c.id));
    await tempSrv.stop();

    // Case 1: remaining <= 100ms (turnTimeoutSeconds=15, botDeadlineBufferMs=14_950 -> cutoff=50ms)
    const tightSrv = trackServer(
      createServer({
        config: {
          port: 0,
          cardRevealDelayMs: 500,
          botDeadlineBufferMs: 14_950,
          botAiEnabled: true,
          anthropicApiKey: undefined,
          geminiApiKey: undefined,
        },
        botDelayMs: { min: 10, max: 20 },
        cardDescriptions: catalog,
        anthropicClient: mockClient,
      }),
    );
    const { url: tightUrl } = await tightSrv.start(0);
    const h1 = await open(tightUrl);
    await emitWithAck<SessionJoinResult>((ack) =>
      h1.emit(
        'room:create',
        { playerName: 'A', avatar: 'fox', settings: { maxPlayers: 3, turnTimeoutSeconds: 15 } },
        ack,
      ),
    );
    await emitWithAck<void>((ack) => h1.emit('host:add_bot', {}, ack));
    await emitWithAck<void>((ack) => h1.emit('host:add_bot', {}, ack));
    const pClue1 = waitForState(h1, (st) => st.phase === 'CLUE_SUBMISSION');
    await emitWithAck<void>((ack) => h1.emit('room:start_game', ack));
    const c1 = await pClue1;

    const pReveal1 = waitForState(h1, (st) => st.phase === 'CARD_REVEAL');
    await emitWithAck<void>((ack) =>
      h1.emit('game:submit_clue', { cardId: c1.myHand[0]!, clue: 'No time for AI' }, ack),
    );
    await pReveal1;
    expect(parseCalls).toBe(0);

    // Case 2: remaining > 100ms -> passes timeoutMs = min(botAiTimeoutMs, remaining)
    const boundedSrv = trackServer(
      createServer({
        config: {
          port: 0,
          cardRevealDelayMs: 500,
          botAiTimeoutMs: 25_000,
          botDeadlineBufferMs: 10_000, // 15_000 - 10_000 = ~5_000ms (< 25_000ms)
          botAiEnabled: true,
          anthropicApiKey: undefined,
          geminiApiKey: undefined,
        },
        botDelayMs: { min: 10, max: 20 },
        cardDescriptions: catalog,
        anthropicClient: mockClient,
      }),
    );
    const chooseDecoysSpy = vi.spyOn(boundedSrv.botBrain, 'chooseDecoys');
    const { url: boundedUrl } = await boundedSrv.start(0);
    const h2 = await open(boundedUrl);
    await emitWithAck<SessionJoinResult>((ack) =>
      h2.emit(
        'room:create',
        { playerName: 'B', avatar: 'fox', settings: { maxPlayers: 3, turnTimeoutSeconds: 15 } },
        ack,
      ),
    );
    await emitWithAck<void>((ack) => h2.emit('host:add_bot', {}, ack));
    await emitWithAck<void>((ack) => h2.emit('host:add_bot', {}, ack));
    const pClue2 = waitForState(h2, (st) => st.phase === 'CLUE_SUBMISSION');
    await emitWithAck<void>((ack) => h2.emit('room:start_game', ack));
    const c2 = await pClue2;

    const pReveal2 = waitForState(h2, (st) => st.phase === 'CARD_REVEAL');
    await emitWithAck<void>((ack) =>
      h2.emit('game:submit_clue', { cardId: c2.myHand[0]!, clue: 'Bounded timeout' }, ack),
    );
    await pReveal2;

    expect(chooseDecoysSpy).toHaveBeenCalledTimes(2);
    for (const [arg] of chooseDecoysSpy.mock.calls) {
      expect(arg.timeoutMs).toBeGreaterThan(100);
      expect(arg.timeoutMs).toBeLessThanOrEqual(5_050);
    }
  });

  // =========================================================================
  // L2, L3 & D11: Sentry reporting, graceful shutdown drain + SERVER_RESTARTING, NOT_ENOUGH_PLAYERS persistence
  // =========================================================================
  it('L2/L3/D11: reports unexpected errors via captureServerException, persists NOT_ENOUGH_PLAYERS only when >= 1 round completed, and emits SERVER_RESTARTING + drains persistence on stop', async () => {
    const persisted: PersistCompletedGameInput[] = [];
    let releasePersist: (() => void) | null = null;
    let persistResolved = false;

    const server = createServer({
      config: { port: 0, botAiEnabled: false, cardRevealDelayMs: 20 },
      botDelayMs: { min: 10, max: 20 },
      persistence: {
        isEnabled: () => true,
        persistCompletedGame: async (input) => {
          persisted.push(input);
          if (releasePersist === null && input.state.roundHistory.length >= 1) {
            await new Promise<void>((resolve) => {
              releasePersist = () => {
                persistResolved = true;
                resolve();
              };
            });
          }
        },
      },
    });
    const { url } = await server.start(0);

    // L2: Unexpected error inside botBrain invokes captureServerException
    const captureSpy = vi.spyOn(sentryModule, 'captureServerException');
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    // D11 part 1: Leave in Round 1 (0 completed rounds) -> NOT_ENOUGH_PLAYERS, MUST NOT persist
    const [a1, b1, c1] = await Promise.all([open(url), open(url), open(url)]);
    const r1 = await emitWithAck<SessionJoinResult>((ack) =>
      a1.emit('room:create', { playerName: 'A1', avatar: 'fox' }, ack),
    );
    expect(r1.ok).toBe(true);
    if (!r1.ok) return;
    await emitWithAck<SessionJoinResult>((ack) =>
      b1.emit('room:join', { roomCode: r1.data.roomCode, playerName: 'B1', avatar: 'owl' }, ack),
    );
    await emitWithAck<SessionJoinResult>((ack) =>
      c1.emit('room:join', { roomCode: r1.data.roomCode, playerName: 'C1', avatar: 'cat' }, ack),
    );
    await emitWithAck<void>((ack) => a1.emit('room:start_game', ack));
    const pEnd0 = waitForState(a1, (st) => st.phase === 'GAME_RESULTS');
    await emitWithAck<void>((ack) => c1.emit('room:leave', ack));
    const end0 = await pEnd0;
    expect(end0.gameEndReason).toBe('NOT_ENOUGH_PLAYERS');
    expect(persisted).toHaveLength(0);

    // Trigger an L2 unexpected error via chooseDecoys throwing synchronously in a bot room
    const chooseDecoysRejectSpy = vi
      .spyOn(server.botBrain, 'chooseDecoys')
      .mockRejectedValueOnce(new Error('synthetic boom'));
    const sErr = await open(url);
    await emitWithAck<SessionJoinResult>((ack) =>
      sErr.emit('room:create', { playerName: 'ErrHost', avatar: 'fox', settings: { maxPlayers: 3 } }, ack),
    );
    await emitWithAck<void>((ack) => sErr.emit('host:add_bot', {}, ack));
    await emitWithAck<void>((ack) => sErr.emit('host:add_bot', {}, ack));
    const pErrClue = waitForState(sErr, (st) => st.phase === 'CLUE_SUBMISSION');
    await emitWithAck<void>((ack) => sErr.emit('room:start_game', ack));
    const errClue = await pErrClue;
    const pErrRes = waitForState(sErr, (st) => st.phase === 'ROUND_RESULTS');
    await emitWithAck<void>((ack) =>
      sErr.emit('game:submit_clue', { cardId: errClue.myHand[0]!, clue: 'Trigger catch' }, ack),
    );
    await pErrRes;
    expect(captureSpy).toHaveBeenCalled();
    chooseDecoysRejectSpy.mockRestore();
    errorSpy.mockRestore();

    // D11 part 2 + L3: Complete 1 round in a 3-human room, advance to Round 2, then player 3 leaves ->
    // NOT_ENOUGH_PLAYERS with roundHistory.length === 1 -> DOES persist, and server.stop() emits
    // SERVER_RESTARTING + awaits the in-flight persistence promise!
    const [a2, b2, c2] = await Promise.all([open(url), open(url), open(url)]);
    const r2 = await emitWithAck<SessionJoinResult>((ack) =>
      a2.emit('room:create', { playerName: 'A2', avatar: 'fox', settings: { maxRounds: 5 } }, ack),
    );
    expect(r2.ok).toBe(true);
    if (!r2.ok) return;
    await emitWithAck<SessionJoinResult>((ack) =>
      b2.emit('room:join', { roomCode: r2.data.roomCode, playerName: 'B2', avatar: 'owl' }, ack),
    );
    await emitWithAck<SessionJoinResult>((ack) =>
      c2.emit('room:join', { roomCode: r2.data.roomCode, playerName: 'C2', avatar: 'cat' }, ack),
    );

    const socks2 = [a2, b2, c2];
    const clueRes2 = await Promise.all([
      ...socks2.map((s) => waitForState(s, (st) => st.phase === 'CLUE_SUBMISSION')),
      emitWithAck<void>((ack) => a2.emit('room:start_game', ack)),
    ]);
    const clueStates2 = clueRes2.slice(0, 3) as SanitizedGameState[];
    const tIdx = clueStates2.findIndex((st) => st.isStoryteller);
    const nonT = [0, 1, 2].filter((i) => i !== tIdx);

    const subPs = nonT.map((i) => waitForState(socks2[i]!, (st) => st.phase === 'CARD_SUBMISSION'));
    await emitWithAck<void>((ack) =>
      socks2[tIdx]!.emit(
        'game:submit_clue',
        { cardId: clueStates2[tIdx]!.myHand[0]!, clue: 'Round 1 complete' },
        ack,
      ),
    );
    const subStates = await Promise.all(subPs);

    const votePs = nonT.map((i) => waitForState(socks2[i]!, (st) => st.phase === 'VOTING'));
    for (let k = 0; k < nonT.length; k += 1) {
      await emitWithAck<void>((ack) =>
        socks2[nonT[k]!]!.emit(
          'game:submit_cards',
          { cardIds: subStates[k]!.myHand.slice(0, 2) },
          ack,
        ),
      );
    }
    const voteStates = await Promise.all(votePs);

    const resP = waitForState(a2, (st) => st.phase === 'ROUND_RESULTS');
    for (let k = 0; k < nonT.length; k += 1) {
      const choice = voteStates[k]!.revealedSubmissions.find(
        (s) => !voteStates[k]!.mySubmittedCardIds.includes(s.cardId),
      )!;
      await emitWithAck<void>((ack) =>
        socks2[nonT[k]!]!.emit('game:cast_vote', { submissionId: choice.submissionId }, ack),
      );
    }
    await resP;

    const r2ClueP = waitForState(a2, (st) => st.phase === 'CLUE_SUBMISSION' && st.roundNumber === 2);
    await emitWithAck<void>((ack) => a2.emit('game:next_round', {}, ack));
    await r2ClueP;

    // Now c2 leaves mid-Round 2 -> NOT_ENOUGH_PLAYERS with 1 completed round -> starts in-flight persistence!
    const pEnd1 = waitForState(a2, (st) => st.phase === 'GAME_RESULTS');
    await emitWithAck<void>((ack) => c2.emit('room:leave', ack));
    const end1 = await pEnd1;
    expect(end1.gameEndReason).toBe('NOT_ENOUGH_PLAYERS');
    expect(persisted).toHaveLength(1);
    expect(persistResolved).toBe(false);

    // L3: Graceful shutdown emits SERVER_RESTARTING and waits for in-flight persistence to settle!
    const restartingP = new Promise<{ code?: string }>((resolve) =>
      a2.once('room:error', resolve),
    );
    let stopFinished = false;
    const stopPromise = server.stop().then(() => {
      stopFinished = true;
    });

    const restartErr = await restartingP;
    expect(restartErr.code).toBe('SERVER_RESTARTING');

    await sleep(60);
    expect(stopFinished).toBe(false); // still awaiting in-flight persistence!

    releasePersist!();
    await stopPromise;
    expect(stopFinished).toBe(true);
    expect(persistResolved).toBe(true);
  });
});
