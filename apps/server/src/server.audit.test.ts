import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  chatMessageSchema,
  playerNameSchema,
  sanitizeText,
  type PublicRoomSummary,
  type SanitizedGameState,
  type SessionJoinResult,
} from '@trickit/shared';
import { createServer, type ServerInstance } from './app.js';
import { loadCardDeck } from './cards.js';
import { SlidingWindowRateLimiter } from './rate-limiter.js';
import * as sentryModule from './sentry.js';
import type { PersistCompletedGameInput } from './supabase.js';
import {
  ManualClock,
  buildSyntheticDescriptions,
  connectClient,
  createMockBotProvider,
  disconnectAndWait,
  emitWithAck,
  waitForState,
  type ClientSocket,
} from './test-helpers.js';

const JWT_A = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1c2VyLWEifQ.signature_a';
const UUID_A = '11111111-1111-4111-8111-111111111111';

describe('Server Audit Regression Suite', () => {
  const openSockets: ClientSocket[] = [];
  const servers: ServerInstance[] = [];
  const catalog = buildSyntheticDescriptions(loadCardDeck().map((c) => c.id));

  const open = async (
    url: string,
    opts: Parameters<typeof connectClient>[1] = {},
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

  it('M1/S5: preserves host across quick refresh, never promotes spectators, and recovers from dual-drop in ROUND_RESULTS', async () => {
    const clock = new ManualClock();
    const server = trackServer(
      createServer({
        clock,
        config: {
          port: 0,
          hostGraceMs: 250,
          reconnectGraceMs: 600,
          cardRevealDelayMs: 30,
          bots: {
            delays: { min: 15, max: 30 },
            ai: { enabled: false, anthropicApiKey: undefined, geminiApiKey: undefined },
          },
        },
      }),
    );
    const { url } = await server.start(0);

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

    await emitWithAck<void>((ack) => host.emit('host:add_bot', ack));
    const pClue = waitForState(bob, (st) => st.phase === 'CLUE_SUBMISSION');
    await emitWithAck<void>((ack) => host.emit('room:start_game', ack));
    await pClue;

    const spec = await open(url);
    const jSpec = await emitWithAck<SessionJoinResult>((ack) =>
      spec.emit('room:join', { roomCode: code, playerName: 'Watcher', avatar: 'cat' }, ack),
    );
    expect(jSpec.ok).toBe(true);
    if (!jSpec.ok) return;
    expect(jSpec.data.state.players.find((p) => p.id === jSpec.data.playerId)?.isSpectator).toBe(
      true,
    );

    // Host drops briefly (60ms < hostGraceMs=250ms) and refreshes -> keeps host.
    let bobLatest: SanitizedGameState = jBob.data.state;
    bob.on('game:state', (st) => {
      bobLatest = st;
    });
    const bobSeesHostOffline = waitForState(
      bob,
      (st) => st.players.find((p) => p.id === created.data.playerId)?.isConnected === false,
    );
    await disconnectAndWait(host, server.io);
    await bobSeesHostOffline;
    await clock.advance(60);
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

    let hostState = rejoinHost.data.state;
    hostRefreshed.on('game:state', (st) => {
      hostState = st;
    });
    const roundResultsP = waitForState(bob, (st) => st.phase === 'ROUND_RESULTS');
    if (hostState.isStoryteller) {
      const bobSubP = waitForState(bob, (st) => st.phase === 'CARD_SUBMISSION');
      await emitWithAck<void>((ack) =>
        hostRefreshed.emit(
          'game:submit_clue',
          { cardId: hostState.myHand[0]!, clue: 'Midnight bridge' },
          ack,
        ),
      );
      const bobSub = await bobSubP;
      const bobVoteP = waitForState(bob, (st) => st.phase === 'VOTING');
      await emitWithAck<void>((ack) =>
        bob.emit('game:submit_cards', { cardIds: bobSub.myHand.slice(0, 2) }, ack),
      );
      await clock.advance(40);
      await clock.advance(40);
      const bobVote = await bobVoteP;
      const choice = bobVote.revealedSubmissions.find(
        (s) => !bobVote.mySubmittedCardIds.includes(s.cardId),
      )!;
      await emitWithAck<void>((ack) =>
        bob.emit('game:cast_vote', { submissionId: choice.submissionId }, ack),
      );
      await clock.advance(40);
    } else if (bobLatest.isStoryteller) {
      const hostSubP = waitForState(hostRefreshed, (st) => st.phase === 'CARD_SUBMISSION');
      await emitWithAck<void>((ack) =>
        bob.emit('game:submit_clue', { cardId: bobLatest.myHand[0]!, clue: 'Quiet tide' }, ack),
      );
      const hostSub = await hostSubP;
      const hostVoteP = waitForState(hostRefreshed, (st) => st.phase === 'VOTING');
      await emitWithAck<void>((ack) =>
        hostRefreshed.emit('game:submit_cards', { cardIds: hostSub.myHand.slice(0, 2) }, ack),
      );
      await clock.advance(40);
      await clock.advance(40);
      const hostVote = await hostVoteP;
      const choice = hostVote.revealedSubmissions.find(
        (s) => !hostVote.mySubmittedCardIds.includes(s.cardId),
      )!;
      await emitWithAck<void>((ack) =>
        hostRefreshed.emit('game:cast_vote', { submissionId: choice.submissionId }, ack),
      );
      await clock.advance(40);
    } else {
      const subPs = Promise.all([
        waitForState(hostRefreshed, (st) => st.phase === 'CARD_SUBMISSION'),
        waitForState(bob, (st) => st.phase === 'CARD_SUBMISSION'),
      ]);
      await clock.advance(40);
      const [hSub, bSub] = await subPs;
      const votePs = Promise.all([
        waitForState(hostRefreshed, (st) => st.phase === 'VOTING'),
        waitForState(bob, (st) => st.phase === 'VOTING'),
      ]);
      await emitWithAck<void>((ack) =>
        hostRefreshed.emit('game:submit_cards', { cardIds: hSub.myHand.slice(0, 2) }, ack),
      );
      await emitWithAck<void>((ack) =>
        bob.emit('game:submit_cards', { cardIds: bSub.myHand.slice(0, 2) }, ack),
      );
      await clock.advance(40);
      const [hVote, bVote] = await votePs;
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

    // Dual-drop in ROUND_RESULTS: spectator stays connected -> spectator MUST NOT become host.
    let specEverHost = false;
    spec.on('game:state', (st) => {
      if (st.isHost) specEverHost = true;
    });
    await disconnectAndWait(bob, server.io);
    await clock.advance(30);
    await disconnectAndWait(hostRefreshed, server.io);
    await clock.advance(320); // past hostGraceMs (250ms)
    expect(specEverHost).toBe(false);

    // Bob reconnects after hostGraceMs already expired -> immediately becomes host and unblocks ROUND_RESULTS.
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

    const nextRes = await emitWithAck<void>((ack) => bobBack.emit('game:next_round', ack));
    expect(nextRes.ok).toBe(true);
  });

  it('M3: deletes zombie rooms when only expired ghosts + bots remain and prunes ghosts on game end / playAgain', async () => {
    const clock = new ManualClock();
    const server = trackServer(
      createServer({
        clock,
        config: {
          port: 0,
          reconnectGraceMs: 120,
          hostGraceMs: 80,
          cardRevealDelayMs: 25,
          bots: {
            delays: { min: 15, max: 25 },
            ai: { enabled: false, anthropicApiKey: undefined, geminiApiKey: undefined },
          },
        },
      }),
    );
    const { url } = await server.start(0);

    // Scenario A: Bob's grace expires mid-game, then Alice leaves -> room deleted immediately.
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
    await emitWithAck<void>((ack) => alice1.emit('host:add_bot', ack));
    await emitWithAck<void>((ack) => alice1.emit('host:add_bot', ack));
    await emitWithAck<void>((ack) => alice1.emit('room:start_game', ack));

    await disconnectAndWait(bob1, server.io);
    await clock.advance(150);

    await emitWithAck<void>((ack) => alice1.emit('room:leave', ack));
    expect(server.roomManager.getActiveRoomCount()).toBe(0);
    expect(server.roomManager.getPublicRooms()).toHaveLength(0);

    // Scenario B: Bob2 expires mid-game, then Alice2 disconnects & expires -> zombie room deleted.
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
    await emitWithAck<void>((ack) => alice2.emit('host:add_bot', ack));

    const pClue2 = waitForState(alice2, (st) => st.phase === 'CLUE_SUBMISSION');
    await emitWithAck<void>((ack) => alice2.emit('room:start_game', ack));
    await pClue2;

    await disconnectAndWait(bob2, server.io);
    await clock.advance(150);
    expect(server.roomManager.getActiveRoomCount()).toBe(1);

    await disconnectAndWait(alice2, server.io);
    await clock.advance(150);
    expect(server.roomManager.getActiveRoomCount()).toBe(0);

    // Scenario C: Bob3 expires mid-game, Carol3 leaves -> GAME_RESULTS -> ghost pruned -> playAgain clean.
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

    await disconnectAndWait(b3, server.io);
    await clock.advance(150);

    const pEnd3 = waitForState(a3, (st) => st.phase === 'GAME_RESULTS');
    await emitWithAck<void>((ack) => c3.emit('room:leave', ack));
    const endState3 = await pEnd3;
    expect(endState3.players.some((p) => p.name === 'B3')).toBe(false);

    const pWait3 = waitForState(a3, (st) => st.phase === 'WAITING_FOR_PLAYERS');
    const paRes = await emitWithAck<void>((ack) => a3.emit('game:play_again', ack));
    expect(paRes.ok).toBe(true);
    const waitState3 = await pWait3;
    expect(waitState3.players.some((p) => p.name === 'B3')).toBe(false);
    expect(waitState3.players).toHaveLength(1);
  });

  it('B3: pauses bot timers and makes zero AI calls while no human is connected, then resumes on reconnect', async () => {
    const clock = new ManualClock();
    let aiCallsWhileDisconnected = 0;
    let humanDisconnected = false;

    const { provider } = createMockBotProvider({
      onCall: () => {
        if (humanDisconnected) {
          aiCallsWhileDisconnected += 1;
        }
      },
    });

    const slowBotServer = trackServer(
      createServer({
        clock,
        config: {
          port: 0,
          reconnectGraceMs: 5_000,
          cardRevealDelayMs: 30,
          bots: {
            delays: { min: 150, max: 200 },
            ai: { enabled: true, anthropicApiKey: undefined, geminiApiKey: undefined },
          },
        },
        cardDescriptions: catalog,
        botProvider: provider,
      }),
    );
    const { url } = await slowBotServer.start(0);
    const h2 = await open(url);
    const c2 = await emitWithAck<SessionJoinResult>((ack) =>
      h2.emit('room:create', { playerName: 'Solo2', avatar: 'fox', settings: { maxPlayers: 3 } }, ack),
    );
    expect(c2.ok).toBe(true);
    if (!c2.ok) return;
    await emitWithAck<void>((ack) => h2.emit('host:add_bot', ack));
    await emitWithAck<void>((ack) => h2.emit('host:add_bot', ack));
    const pClue2 = waitForState(h2, (st) => st.phase === 'CLUE_SUBMISSION');
    await emitWithAck<void>((ack) => h2.emit('room:start_game', ack));
    const clue2 = await pClue2;

    await emitWithAck<void>((ack) =>
      h2.emit('game:submit_clue', { cardId: clue2.myHand[0]!, clue: 'Silent compass' }, ack),
    );
    humanDisconnected = true;
    aiCallsWhileDisconnected = 0;
    await disconnectAndWait(h2, slowBotServer.io);

    // Advance well past bot delays (200ms) -> bots MUST remain paused with zero AI calls.
    await clock.advance(1_000);
    expect(aiCallsWhileDisconnected).toBe(0);
    expect(slowBotServer.roomManager.getOpsStats().rooms[0]?.phase).toBe('CARD_SUBMISSION');

    humanDisconnected = false;
    const h2Back = await open(url);
    const resultsAfterResumeP = waitForState(h2Back, (st) => st.phase === 'ROUND_RESULTS');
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

    await clock.advance(250); // decoys submitted -> CARD_REVEAL
    await clock.advance(50);  // reveal complete -> VOTING
    await clock.advance(250); // votes cast -> ROUND_RESULTS
    const resultsAfterResume = await resultsAfterResumeP;
    expect(resultsAfterResume.phase).toBe('ROUND_RESULTS');
  });

  it('M6: handles same-socket re-join to the same room without deleting the room', async () => {
    const server = trackServer(
      createServer({ config: { port: 0, bots: { ai: { enabled: false } } } }),
    );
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

  it('M7: AFK timer strictly honors phaseDeadlineAt and is not reset by partial submissions', async () => {
    const clock = new ManualClock();
    const server = trackServer(
      createServer({
        clock,
        config: {
          port: 0,
          cardRevealDelayMs: 30,
          bots: { ai: { enabled: false, anthropicApiKey: undefined, geminiApiKey: undefined } },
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

    // Wait 120s (< 180s turnTimeoutSeconds): AFK MUST NOT fire early!
    await clock.advance(120_000);
    expect(server.roomManager.getOpsStats().rooms[0]?.phase).toBe('CLUE_SUBMISSION');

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

    // Advance 100s into the 180s CARD_SUBMISSION window, then submit 1 of 2 non-storytellers' cards.
    await clock.advance(100_000);
    const partialRes = await emitWithAck<void>((ack) =>
      sockets[nonTellerIdx]!.emit(
        'game:submit_cards',
        { cardIds: subState.myHand.slice(0, 2) },
        ack,
      ),
    );
    expect(partialRes.ok).toBe(true);

    // 79s later (179s total): still waiting for the original 180s deadline.
    await clock.advance(79_000);
    expect(server.roomManager.getOpsStats().rooms[0]?.phase).toBe('CARD_SUBMISSION');

    // 1s later (180s total): original deadline fires even though a partial submission arrived at 100s!
    const revealP = waitForState(s1, (st) => st.phase === 'CARD_REVEAL');
    await clock.advance(1_000);
    await revealP;
  });

  it('M9: sweepInactiveRooms emits ROOM_EXPIRED to connected sockets and removes them from the room', async () => {
    const clock = new ManualClock();
    const server = trackServer(
      createServer({
        clock,
        config: { port: 0, inactiveRoomTtlMs: 1_000, bots: { ai: { enabled: false } } },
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

    const removed = server.roomManager.sweepInactiveRooms(clock.now() + 2_000);
    expect(removed).toBe(1);

    const err = await errorP;
    expect(err.code).toBe('ROOM_EXPIRED');

    const readyRes = await emitWithAck<void>((ack) => s1.emit('room:ready', { isReady: true }, ack));
    expect(readyRes.ok).toBe(false);
    if (!readyRes.ok) {
      expect(readyRes.code).toBe('NOT_IN_ROOM');
    }
  });

  it('M11: clears usedClues and botBrain room AI call count on playAgain, and omits chatHistory', async () => {
    const clock = new ManualClock();
    const { provider, calls } = createMockBotProvider({ cluePrefix: 'Story' });

    const server = trackServer(
      createServer({
        clock,
        config: {
          port: 0,
          cardRevealDelayMs: 20,
          bots: {
            delays: { min: 10, max: 20 },
            ai: {
              enabled: true,
              maxCallsPerRoom: 20,
              anthropicApiKey: undefined,
              geminiApiKey: undefined,
            },
          },
        },
        cardDescriptions: catalog,
        botProvider: provider,
      }),
    );
    const { url } = await server.start(0);

    const host = await open(url);
    const created = await emitWithAck<SessionJoinResult>((ack) =>
      host.emit(
        'room:create',
        { playerName: 'Alice', avatar: 'fox', settings: { maxPlayers: 3, maxRounds: 2 } },
        ack,
      ),
    );
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const roomId = created.data.roomId;

    await emitWithAck<void>((ack) => host.emit('host:add_bot', ack));
    await emitWithAck<void>((ack) => host.emit('host:add_bot', ack));

    const pClue = waitForState(host, (st) => st.phase === 'CLUE_SUBMISSION');
    await emitWithAck<void>((ack) => host.emit('room:start_game', ack));
    const clueSt = await pClue;
    expect('chatHistory' in clueSt).toBe(false);

    // Round 1 (human storyteller): submit a distinctive clue so Round 2's bot storyteller sees it as used.
    const pRes1 = waitForState(host, (st) => st.phase === 'ROUND_RESULTS');
    await emitWithAck<void>((ack) =>
      host.emit('game:submit_clue', { cardId: clueSt.myHand[0]!, clue: 'AmberClockworkSignal' }, ack),
    );
    await clock.advance(30); // decoys -> CARD_REVEAL
    await clock.advance(30); // reveal -> VOTING
    await clock.advance(30); // votes -> ROUND_RESULTS
    await pRes1;

    // Round 2 (bot storyteller): bot clue prompt MUST include Round 1's clue as already used.
    const pCardSub2 = waitForState(host, (st) => st.roundNumber === 2 && st.phase === 'CARD_SUBMISSION');
    await emitWithAck<void>((ack) => host.emit('game:next_round', ack));
    await clock.advance(30);
    const sub2 = await pCardSub2;

    const r2ClueCall = calls.find((c) => c.prompt.includes('AmberClockworkSignal'));
    expect(r2ClueCall).toBeDefined();

    // Finish Round 2 and enter GAME_RESULTS.
    const pVote2 = waitForState(host, (st) => st.roundNumber === 2 && st.phase === 'VOTING');
    await emitWithAck<void>((ack) =>
      host.emit('game:submit_cards', { cardIds: sub2.myHand.slice(0, 2) }, ack),
    );
    await clock.advance(30);
    await clock.advance(30);
    const vote2 = await pVote2;
    const eligible = vote2.revealedSubmissions.find(
      (s) => !vote2.mySubmittedCardIds.includes(s.cardId),
    )!;
    const pRes2 = waitForState(host, (st) => st.roundNumber === 2 && st.phase === 'ROUND_RESULTS');
    await emitWithAck<void>((ack) =>
      host.emit('game:cast_vote', { submissionId: eligible.submissionId }, ack),
    );
    await clock.advance(30);
    await pRes2;

    const pEnd = waitForState(host, (st) => st.phase === 'GAME_RESULTS');
    await emitWithAck<void>((ack) => host.emit('game:next_round', ack));
    await pEnd;
    expect(server.botBrain.getRoomAiCallCount(roomId)).toBeGreaterThan(0);

    // playAgain resets room AI call count AND clears roundHistory (so prior match clues are forgotten).
    const pLobby = waitForState(host, (st) => st.phase === 'LOBBY');
    await emitWithAck<void>((ack) => host.emit('game:play_again', ack));
    const lobby = await pLobby;
    expect(lobby.roundHistory).toHaveLength(0);
    expect(server.botBrain.getRoomAiCallCount(roomId)).toBe(0);

    // Start a fresh match and verify Round 2's bot storyteller prompt no longer carries Match 1's clue.
    const callsBeforeRematch = calls.length;
    const pRematchClue = waitForState(host, (st) => st.phase === 'CLUE_SUBMISSION');
    await emitWithAck<void>((ack) => host.emit('room:start_game', ack));
    const rematchClue = await pRematchClue;

    const pRematchRes1 = waitForState(host, (st) => st.phase === 'ROUND_RESULTS');
    await emitWithAck<void>((ack) =>
      host.emit('game:submit_clue', { cardId: rematchClue.myHand[0]!, clue: 'FreshMatchClue' }, ack),
    );
    await clock.advance(30);
    await clock.advance(30);
    await clock.advance(30);
    await pRematchRes1;

    const pRematchSub2 = waitForState(host, (st) => st.roundNumber === 2 && st.phase === 'CARD_SUBMISSION');
    await emitWithAck<void>((ack) => host.emit('game:next_round', ack));
    await clock.advance(30);
    await pRematchSub2;

    const rematchCalls = calls.slice(callsBeforeRematch);
    expect(rematchCalls.some((c) => c.prompt.includes('FreshMatchClue'))).toBe(true);
    expect(rematchCalls.some((c) => c.prompt.includes('AmberClockworkSignal'))).toBe(false);
  });

  it('S1/S10/S13: /ops/stats returns 404 when unset, omits CORS, redacts private codes; CORS * has no credentials; malformed JSON returns clean JSON', async () => {
    const srvUnset = trackServer(
      createServer({
        config: {
          port: 0,
          opsAdminToken: undefined,
          corsOrigins: ['*'],
          bots: { ai: { enabled: false } },
        },
      }),
    );
    const { url: url1 } = await srvUnset.start(0);

    const ops404 = await fetch(`${url1}/ops/stats`, {
      headers: { Origin: 'https://evil.example.com' },
    });
    expect(ops404.status).toBe(404);
    expect(ops404.headers.get('access-control-allow-origin')).toBeNull();

    const corsRes = await fetch(`${url1}/api/rooms/public`, {
      headers: { Origin: 'https://evil.example.com' },
    });
    expect(corsRes.headers.get('access-control-allow-origin')).toBe('*');
    expect(corsRes.headers.get('access-control-allow-credentials')).toBeNull();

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

    const srvProtected = trackServer(
      createServer({
        config: {
          port: 0,
          opsAdminToken: 'secret-ops-token',
          corsOrigins: ['*'],
          bots: { ai: { enabled: false } },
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

  it('S2/S3: keys in-room limits by playerId across reconnect, throttles list_public/leave, avoids non-host profile broadcast, uses proxy IP for HTTP, and bounds buckets', async () => {
    const bounded = new SlidingWindowRateLimiter(3);
    bounded.consume('k1', 5, 10_000, 1000);
    bounded.consume('k2', 5, 10_000, 1001);
    bounded.consume('k3', 5, 10_000, 1002);
    bounded.consume('k4', 5, 10_000, 1003);
    expect(bounded.getBucketCount()).toBe(3);

    const server = trackServer(
      createServer({ config: { port: 0, bots: { ai: { enabled: false } } } }),
    );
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

    let ok1 = 0;
    for (let i = 0; i < 14; i += 1) {
      const r = await emitWithAck<void>((ack) => guest.emit('chat:send', { text: `m${i}` }, ack));
      if (r.ok) ok1 += 1;
    }
    expect(ok1).toBe(12);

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

    // Non-host profile updates and host no-op must NOT broadcast room:public_list; host rename DOES.
    const bystander = await open(url);
    const seenPublicLists: PublicRoomSummary[][] = [];
    const firstPublicBroadcastP = new Promise<PublicRoomSummary[]>((resolve) => {
      bystander.on('room:public_list', (list) => {
        seenPublicLists.push(list);
        resolve(list);
      });
    });

    for (let i = 0; i < 5; i += 1) {
      await emitWithAck<void>((ack) =>
        guest2.emit('player:update_profile', { playerName: `Guest${i}` }, ack),
      );
    }
    await emitWithAck<void>((ack) =>
      host.emit('player:update_profile', { playerName: 'Host' }, ack),
    );
    await emitWithAck<void>((ack) =>
      host.emit('player:update_profile', { playerName: 'NewHost' }, ack),
    );
    const firstList = await firstPublicBroadcastP;
    expect(firstList[0]?.hostName).toBe('NewHost');
    expect(seenPublicLists).toHaveLength(1);

    let listAllowed = 0;
    for (let i = 0; i < 35; i += 1) {
      const r = await emitWithAck<PublicRoomSummary[]>((ack) =>
        bystander.emit('room:list_public', ack),
      );
      if (r.ok) listAllowed += 1;
    }
    expect(listAllowed).toBe(30);

    let leaveAllowed = 0;
    for (let i = 0; i < 25; i += 1) {
      const r = await emitWithAck<void>((ack) => bystander.emit('room:leave', ack));
      if (r.ok) leaveAllowed += 1;
    }
    expect(leaveAllowed).toBe(20);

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

  it('S6/D10: rejects non-JWT tokens pre-verify, times out hanging verifier, caps concurrent sockets and active rooms', async () => {
    const clock = new ManualClock();
    let verifyCalls = 0;
    let notifyVerifyStarted: (() => void) | null = null;
    const verifyStartedP = new Promise<void>((resolve) => {
      notifyVerifyStarted = resolve;
    });

    const server = trackServer(
      createServer({
        clock,
        config: {
          port: 0,
          maxConcurrentSocketsPerIp: 3,
          maxActiveRoomsPerIp: 2,
          maxActiveRooms: 3,
          bots: { ai: { enabled: false } },
        },
        verifyAccessTokenTimeoutMs: 5_000,
        verifyAccessToken: async (token) => {
          verifyCalls += 1;
          if (token === JWT_A) {
            notifyVerifyStarted?.();
            return new Promise<string | undefined>(() => {});
          }
          return undefined;
        },
      }),
    );
    const { url } = await server.start(0);

    const sBad1 = await open(url, {
      auth: { accessToken: 'not-a-jwt' },
      extraHeaders: { 'cf-connecting-ip': '198.51.100.10' },
    });
    const sBad2 = await open(url, {
      auth: { accessToken: 'x'.repeat(5000) },
      extraHeaders: { 'cf-connecting-ip': '198.51.100.10' },
    });
    expect(verifyCalls).toBe(0);
    await disconnectAndWait(sBad1, server.io);
    await disconnectAndWait(sBad2, server.io);

    // Hanging JWT verifier times out cleanly when the clock reaches verifyAccessTokenTimeoutMs.
    const hangingConnectP = open(url, {
      auth: { accessToken: JWT_A },
      extraHeaders: { 'cf-connecting-ip': '198.51.100.11' },
    });
    await verifyStartedP;
    await clock.advance(5_000);
    const sHanging = await hangingConnectP;
    expect(verifyCalls).toBe(1);
    await disconnectAndWait(sHanging, server.io);

    // Concurrent socket cap per IP (3)
    const ip = '198.51.100.20';
    const c1 = await open(url, { extraHeaders: { 'cf-connecting-ip': ip } });
    const c2 = await open(url, { extraHeaders: { 'cf-connecting-ip': ip } });
    const c3 = await open(url, { extraHeaders: { 'cf-connecting-ip': ip } });
    await expect(
      connectClient(url, { extraHeaders: { 'cf-connecting-ip': ip } }),
    ).rejects.toThrow(/TOO_MANY_CONNECTIONS/);

    await disconnectAndWait(c3, server.io);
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

    const floodIp = '198.51.100.99';
    for (let i = 0; i < 60; i += 1) {
      const s = await connectClient(url, { extraHeaders: { 'cf-connecting-ip': floodIp } });
      await disconnectAndWait(s, server.io);
    }
    await expect(
      connectClient(url, { extraHeaders: { 'cf-connecting-ip': floodIp } }),
    ).rejects.toThrow(/RATE_LIMITED/);
  });

  it('S7/S12: strips invisible & bidi chars, rejects raw oversized strings in Zod, and enforces 16KB socket buffer', async () => {
    expect(sanitizeText('\u200B\u200C\u200D\u200E\u200F\uFEFF\u034F')).toBe('');
    expect(sanitizeText('\u202Espoofed\u202C')).toBe('spoofed');
    expect(sanitizeText('\u2060hello\u2066world\u2069')).toBe('helloworld');
    expect(playerNameSchema.safeParse('\u200B').success).toBe(false);
    expect(chatMessageSchema.safeParse({ text: ' '.repeat(2_000) + 'hi' }).success).toBe(false);

    const server = trackServer(
      createServer({ config: { port: 0, bots: { ai: { enabled: false } } } }),
    );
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

    const oversizedChat = await emitWithAck<void>((ack) =>
      s1.emit('chat:send', { text: ' '.repeat(1_500) + 'hi' }, ack),
    );
    expect(oversizedChat.ok).toBe(false);
    if (!oversizedChat.ok) expect(oversizedChat.code).toBe('VALIDATION_ERROR');

    const disconnectedP = new Promise<void>((resolve) => s1.once('disconnect', () => resolve()));
    s1.emit('chat:send', { text: 'a'.repeat(20_000) });
    await disconnectedP;
    expect(s1.connected).toBe(false);
  });

  it('S9: ignores query ?k=, accepts auth.k, and rate-limits failed view-key attempts per IP', async () => {
    const server = trackServer(
      createServer({
        config: {
          port: 0,
          viewKey: 'owner-secret-key',
          maxConcurrentSocketsPerIp: 30,
          bots: { ai: { enabled: false } },
        },
      }),
    );
    const { url } = await server.start(0);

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

    const bruteIp = '198.51.100.40';
    for (let i = 0; i < 10; i += 1) {
      const s = await open(url, {
        auth: { k: `wrong-${i}` },
        extraHeaders: { 'cf-connecting-ip': bruteIp },
      });
      await disconnectAndWait(s, server.io);
    }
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
    expect(joinedAfterBrute.ok).toBe(false);
    const bruteCreate = await emitWithAck<SessionJoinResult>((ack) =>
      bruteRight.emit('room:create', { playerName: 'BruteHost', avatar: 'fox' }, ack),
    );
    expect(bruteCreate.ok).toBe(true);
    await emitWithAck<void>((ack) => bruteRight.emit('host:add_bot', ack));
    await emitWithAck<void>((ack) => bruteRight.emit('host:add_bot', ack));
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

  it('S11/D3/D4: rotates reconnectToken, clears userId on signed-out reattach, and reattaches duplicate verified userId', async () => {
    const clock = new ManualClock();
    const persisted: PersistCompletedGameInput[] = [];
    const server = trackServer(
      createServer({
        clock,
        config: {
          port: 0,
          cardRevealDelayMs: 20,
          bots: {
            delays: { min: 10, max: 20 },
            ai: { enabled: false, anthropicApiKey: undefined, geminiApiKey: undefined },
          },
        },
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
      expect(staleJoin.data.playerId).not.toBe(created.data.playerId);
      await emitWithAck<void>((ack) => staleTab.emit('room:leave', ack));
    }

    await emitWithAck<void>((ack) => tab2.emit('host:add_bot', ack));
    await emitWithAck<void>((ack) => tab2.emit('host:add_bot', ack));

    const guestTab = await open(url);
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
    await clock.advance(30);
    await clock.advance(30);
    await clock.advance(30);
    await pRes;
    const pEnd = waitForState(guestTab, (st) => st.phase === 'GAME_RESULTS');
    await emitWithAck<void>((ack) => guestTab.emit('game:next_round', ack));
    await pEnd;

    expect(persisted).toHaveLength(1);
    expect(persisted[0]!.userIdsByPlayerId.has(created.data.playerId)).toBe(false);
  });

  it('B6: skips AI when remaining time before bot deadline <= 100ms, and passes bounded timeoutMs otherwise', async () => {
    const clock1 = new ManualClock();
    const tightMock = createMockBotProvider();

    // Case 1: remaining <= 100ms (turnTimeoutSeconds=15, deadlineBufferMs=14_950 -> remaining=50ms)
    const tightSrv = trackServer(
      createServer({
        clock: clock1,
        config: {
          port: 0,
          cardRevealDelayMs: 500,
          bots: {
            delays: { min: 10, max: 20 },
            deadlineBufferMs: 14_950,
            ai: { enabled: true, anthropicApiKey: undefined, geminiApiKey: undefined },
          },
        },
        cardDescriptions: catalog,
        botProvider: tightMock.provider,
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
    await emitWithAck<void>((ack) => h1.emit('host:add_bot', ack));
    await emitWithAck<void>((ack) => h1.emit('host:add_bot', ack));
    const pClue1 = waitForState(h1, (st) => st.phase === 'CLUE_SUBMISSION');
    await emitWithAck<void>((ack) => h1.emit('room:start_game', ack));
    const c1 = await pClue1;

    const pReveal1 = waitForState(h1, (st) => st.phase === 'CARD_REVEAL');
    await emitWithAck<void>((ack) =>
      h1.emit('game:submit_clue', { cardId: c1.myHand[0]!, clue: 'No time for AI' }, ack),
    );
    await clock1.advance(50);
    await pReveal1;
    expect(tightMock.calls).toHaveLength(0);

    // Case 2: remaining > 100ms -> passes bounded timeoutMs = min(botAiTimeoutMs, remaining) to provider.
    const clock2 = new ManualClock();
    const boundedMock = createMockBotProvider();
    const boundedSrv = trackServer(
      createServer({
        clock: clock2,
        config: {
          port: 0,
          cardRevealDelayMs: 500,
          bots: {
            delays: { min: 10, max: 20 },
            deadlineBufferMs: 10_000, // 15_000 - 10_000 = 5_000ms (< 25_000ms)
            ai: {
              enabled: true,
              timeoutMs: 25_000,
              anthropicApiKey: undefined,
              geminiApiKey: undefined,
            },
          },
        },
        cardDescriptions: catalog,
        botProvider: boundedMock.provider,
      }),
    );
    const { url: boundedUrl } = await boundedSrv.start(0);
    const h2 = await open(boundedUrl);
    await emitWithAck<SessionJoinResult>((ack) =>
      h2.emit(
        'room:create',
        { playerName: 'B', avatar: 'fox', settings: { maxPlayers: 3, turnTimeoutSeconds: 15 } },
        ack,
      ),
    );
    await emitWithAck<void>((ack) => h2.emit('host:add_bot', ack));
    await emitWithAck<void>((ack) => h2.emit('host:add_bot', ack));
    const pClue2 = waitForState(h2, (st) => st.phase === 'CLUE_SUBMISSION');
    await emitWithAck<void>((ack) => h2.emit('room:start_game', ack));
    const c2 = await pClue2;

    const pReveal2 = waitForState(h2, (st) => st.phase === 'CARD_REVEAL');
    await emitWithAck<void>((ack) =>
      h2.emit('game:submit_clue', { cardId: c2.myHand[0]!, clue: 'Bounded timeout' }, ack),
    );
    await clock2.advance(50);
    await pReveal2;

    expect(boundedMock.calls).toHaveLength(2);
    for (const call of boundedMock.calls) {
      expect(call.timeoutMs).toBeGreaterThan(100);
      expect(call.timeoutMs).toBeLessThanOrEqual(5_000);
    }
  });

  it('L2/L3/D11: reports unexpected errors via captureServerException, persists NOT_ENOUGH_PLAYERS only when >= 1 round completed, and emits SERVER_RESTARTING + drains persistence on stop', async () => {
    const clock = new ManualClock();
    const persisted: PersistCompletedGameInput[] = [];
    let releasePersist: (() => void) | null = null;
    let persistResolved = false;
    let failNextPersist = true;

    const server = createServer({
      clock,
      config: {
        port: 0,
        cardRevealDelayMs: 20,
        bots: {
          delays: { min: 10, max: 20 },
          ai: { enabled: false, anthropicApiKey: undefined, geminiApiKey: undefined },
        },
      },
      persistence: {
        isEnabled: () => true,
        persistCompletedGame: async (input) => {
          if (failNextPersist) {
            failNextPersist = false;
            throw new Error('synthetic persistence boom');
          }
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

    const captureSpy = vi.spyOn(sentryModule, 'captureServerException');
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    // D11 part 1: Leave in Round 1 (0 completed rounds) -> NOT_ENOUGH_PLAYERS, MUST NOT persist.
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
    expect(captureSpy).not.toHaveBeenCalled();

    // L2: Unexpected persistence rejection invokes captureServerException without crashing the room.
    const sErr = await open(url);
    await emitWithAck<SessionJoinResult>((ack) =>
      sErr.emit('room:create', { playerName: 'ErrHost', avatar: 'fox', settings: { maxPlayers: 3, maxRounds: 1 } }, ack),
    );
    await emitWithAck<void>((ack) => sErr.emit('host:add_bot', ack));
    await emitWithAck<void>((ack) => sErr.emit('host:add_bot', ack));
    const pErrClue = waitForState(sErr, (st) => st.phase === 'CLUE_SUBMISSION');
    await emitWithAck<void>((ack) => sErr.emit('room:start_game', ack));
    const errClue = await pErrClue;
    const pErrRes = waitForState(sErr, (st) => st.phase === 'ROUND_RESULTS');
    await emitWithAck<void>((ack) =>
      sErr.emit('game:submit_clue', { cardId: errClue.myHand[0]!, clue: 'Trigger catch' }, ack),
    );
    await clock.advance(30);
    await clock.advance(30);
    await clock.advance(30);
    await pErrRes;
    const pErrEnd = waitForState(sErr, (st) => st.phase === 'GAME_RESULTS');
    await emitWithAck<void>((ack) => sErr.emit('game:next_round', ack));
    await pErrEnd;
    await clock.flushMicrotasks();
    expect(captureSpy).toHaveBeenCalled();
    errorSpy.mockRestore();

    // D11 part 2 + L3: Complete 1 round, advance to Round 2, player leaves -> persists & drains on stop.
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

    const revealP = waitForState(a2, (st) => st.phase === 'CARD_REVEAL');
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
    await revealP;
    await clock.advance(30);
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
    await emitWithAck<void>((ack) => a2.emit('game:next_round', ack));
    await r2ClueP;

    const pEnd1 = waitForState(a2, (st) => st.phase === 'GAME_RESULTS');
    await emitWithAck<void>((ack) => c2.emit('room:leave', ack));
    const end1 = await pEnd1;
    expect(end1.gameEndReason).toBe('NOT_ENOUGH_PLAYERS');
    expect(persisted).toHaveLength(1);
    expect(persistResolved).toBe(false);

    const restartingP = new Promise<{ code?: string }>((resolve) =>
      a2.once('room:error', resolve),
    );
    let stopFinished = false;
    const stopPromise = server.stop().then(() => {
      stopFinished = true;
    });

    const restartErr = await restartingP;
    expect(restartErr.code).toBe('SERVER_RESTARTING');

    // Give stop()'s 25ms frame-flush timer a chance to proceed to drainPersistence, then verify it blocks.
    await new Promise<void>((resolve) => setTimeout(resolve, 40));
    expect(stopFinished).toBe(false);

    releasePersist!();
    await stopPromise;
    expect(stopFinished).toBe(true);
    expect(persistResolved).toBe(true);
  });
});
