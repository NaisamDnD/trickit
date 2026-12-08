import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  AVATAR_PRESETS,
  isRoomGoneCode,
  isSeated,
  isWatcher,
  MAX_SPECTATORS,
  type DevRoomSummary,
  type PublicRoomSummary,
  type SanitizedGameState,
  type SessionJoinResult,
} from '@trickit/shared';
import { createServer, type ServerInstance } from './app.js';
import { loadCardDeck } from './cards.js';
import type { GamePersistence, PersistCompletedGameInput } from './supabase.js';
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

const PREMIUM_JWT = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJwcmVtaXVtIn0.signature';

describe('Trick It Multiplayer Server Integration', () => {
  let server: ServerInstance;
  let clock: ManualClock;
  let baseUrl: string;
  const openSockets: ClientSocket[] = [];

  const trackSocket = async (auth?: { accessToken: string }): Promise<ClientSocket> => {
    const s = await connectClient(baseUrl, auth ? { auth } : {});
    openSockets.push(s);
    return s;
  };

  beforeEach(async () => {
    clock = new ManualClock();
    server = createServer({
      clock,
      config: {
        port: 0,
        cardRevealDelayMs: 50,
        reconnectGraceMs: 30_000,
        hostGraceMs: 100,
        opsAdminToken: 'test-ops-secret',
        supabaseUrl: undefined,
        supabaseServiceRoleKey: undefined,
        bots: { ai: { enabled: false, anthropicApiKey: undefined, geminiApiKey: undefined } },
      },
      verifyAccessToken: async (token) =>
        token === PREMIUM_JWT ? '33333333-3333-4333-8333-333333333333' : undefined,
      premium: {
        isEnabled: () => true,
        isPremium: async () => true,
        startCheckout: async () => '',
        confirmTransaction: async () => undefined,
        confirmPending: async () => null,
      },
    });
    const started = await server.start(0);
    baseUrl = started.url;
  });

  afterEach(async () => {
    for (const s of openSockets.splice(0, openSockets.length)) {
      if (s.connected) {
        s.disconnect();
      }
    }
    await server.stop();
  });

  it('serves /health and protects /ops/stats with x-ops-token', async () => {
    const healthRes = await fetch(`${baseUrl}/health`);
    expect(healthRes.status).toBe(200);
    const health = (await healthRes.json()) as {
      status: string;
      cardsLoaded: number;
      rooms: number;
      players: number;
    };
    expect(health.status).toBe('ok');
    expect(health.cardsLoaded).toBeGreaterThan(0);
    expect(health.cardsLoaded).toBe(server.cards.length);
    expect(health.rooms).toBe(0);
    expect(health.players).toBe(0);

    const unauthOps = await fetch(`${baseUrl}/ops/stats`);
    expect(unauthOps.status).toBe(401);

    const authOps = await fetch(`${baseUrl}/ops/stats`, {
      headers: { 'x-ops-token': 'test-ops-secret' },
    });
    expect(authOps.status).toBe(200);
    const opsData = (await authOps.json()) as {
      activeRooms: number;
      connectedPlayers: number;
      gamesCompleted: number;
      cardsLoaded: number;
    };
    expect(opsData.activeRooms).toBe(0);
    expect(opsData.connectedPlayers).toBe(0);
    expect(opsData.gamesCompleted).toBe(0);
    expect(opsData.cardsLoaded).toBe(server.cards.length);
  });

  it('creates rooms with cryptographically unique unambiguous 6-char codes and filters private rooms', async () => {
    const c1 = await trackSocket();
    const c2 = await trackSocket();
    const c3 = await trackSocket();

    const r1 = await emitWithAck<SessionJoinResult>((ack) =>
      c1.emit(
        'room:create',
        {
          playerName: 'Alice',
          avatar: 'fox',
          settings: { roomName: 'Public Salon', visibility: 'public' },
        },
        ack,
      ),
    );
    const r2 = await emitWithAck<SessionJoinResult>((ack) =>
      c2.emit(
        'room:create',
        {
          playerName: 'Bob',
          avatar: 'owl',
          settings: { roomName: 'Secret Hideout', visibility: 'private' },
        },
        ack,
      ),
    );

    expect(r1.ok).toBe(true);
    expect(r2.ok).toBe(true);
    if (!r1.ok || !r2.ok) return;

    // 6-char unambiguous uppercase alphabet (no 0, 1, I, O)
    const codePattern = /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/;
    expect(r1.data.roomCode).toMatch(codePattern);
    expect(r2.data.roomCode).toMatch(codePattern);
    expect(r1.data.roomCode).not.toBe(r2.data.roomCode);

    const httpPublicRes = await fetch(`${baseUrl}/api/rooms/public`);
    expect(httpPublicRes.status).toBe(200);
    const httpBody = (await httpPublicRes.json()) as { rooms: PublicRoomSummary[] };
    expect(httpBody.rooms).toHaveLength(1);
    expect(httpBody.rooms[0]?.roomCode).toBe(r1.data.roomCode);
    expect(httpBody.rooms[0]?.roomName).toBe('Public Salon');

    const socketPublicRes = await emitWithAck<PublicRoomSummary[]>((ack) =>
      c3.emit('room:list_public', ack),
    );
    expect(socketPublicRes.ok).toBe(true);
    if (!socketPublicRes.ok) return;
    expect(socketPublicRes.data).toHaveLength(1);
    expect(socketPublicRes.data[0]?.roomCode).toBe(r1.data.roomCode);

    const joinPrivate = await emitWithAck<SessionJoinResult>((ack) =>
      c3.emit(
        'room:join',
        { roomCode: r2.data.roomCode.toLowerCase(), playerName: 'Charlie', avatar: 'cat' },
        ack,
      ),
    );
    expect(joinPrivate.ok).toBe(true);
    if (joinPrivate.ok) {
      expect(joinPrivate.data.roomCode).toBe(r2.data.roomCode);
      expect(joinPrivate.data.state.players).toHaveLength(2);
    }
  });

  it('rejects invalid payloads via Zod validation', async () => {
    const client = await trackSocket();

    const emptyName = await emitWithAck<SessionJoinResult>((ack) =>
      client.emit('room:create', { playerName: '   ', avatar: 'fox' }, ack),
    );
    expect(emptyName.ok).toBe(false);
    if (!emptyName.ok) {
      expect(emptyName.code).toBe('VALIDATION_ERROR');
    }

    const badRoomCode = await emitWithAck<SessionJoinResult>((ack) =>
      client.emit(
        'room:join',
        { roomCode: '!!', playerName: 'Alice', avatar: 'fox' },
        ack,
      ),
    );
    expect(badRoomCode.ok).toBe(false);
    if (!badRoomCode.ok) {
      expect(badRoomCode.code).toBe('VALIDATION_ERROR');
    }
  });

  it('runs a full 3-player game with strict hand isolation, anonymous voting, anti-cheat checks, and accurate scoring', async () => {
    const p1 = await trackSocket();
    const p2 = await trackSocket();
    const p3 = await trackSocket();

    const latestState = new Map<ClientSocket, SanitizedGameState>();
    for (const s of [p1, p2, p3]) {
      s.on('game:state', (st) => latestState.set(s, st));
    }

    const created = await emitWithAck<SessionJoinResult>((ack) =>
      p1.emit(
        'room:create',
        {
          playerName: 'Alice',
          avatar: 'fox',
          settings: { winningScore: 5, visibility: 'public' },
        },
        ack,
      ),
    );
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const { roomCode } = created.data;

    const j2 = await emitWithAck<SessionJoinResult>((ack) =>
      p2.emit('room:join', { roomCode, playerName: 'Bob', avatar: 'owl' }, ack),
    );
    const j3 = await emitWithAck<SessionJoinResult>((ack) =>
      p3.emit('room:join', { roomCode, playerName: 'Charlie', avatar: 'cat' }, ack),
    );
    expect(j2.ok).toBe(true);
    expect(j3.ok).toBe(true);
    if (!j2.ok || !j3.ok) return;

    const socketsByPlayerId = new Map<string, ClientSocket>([
      [created.data.playerId, p1],
      [j2.data.playerId, p2],
      [j3.data.playerId, p3],
    ]);

    const clueStatePromises = [p1, p2, p3].map((s) =>
      waitForState(s, (st) => st.phase === 'CLUE_SUBMISSION'),
    );
    const startRes = await emitWithAck<void>((ack) => p1.emit('room:start_game', ack));
    expect(startRes.ok).toBe(true);
    const [st1, st2, st3] = await Promise.all(clueStatePromises);

    expect(st1!.myHand).toHaveLength(7);
    expect(st2!.myHand).toHaveLength(7);
    expect(st3!.myHand).toHaveLength(7);

    const allDealt = [...st1!.myHand, ...st2!.myHand, ...st3!.myHand];
    expect(new Set(allDealt).size).toBe(21);

    expect(st1!.players.every((p) => !('hand' in p))).toBe(true);
    expect(st1!.players.every((p) => p.handCount === 7)).toBe(true);

    const storytellerId = st1!.storytellerId!;
    const storytellerSocket = socketsByPlayerId.get(storytellerId)!;
    const storytellerState = latestState.get(storytellerSocket)!;
    const storytellerCard = storytellerState.myHand[0]!;

    const nonStorytellerIds = [...socketsByPlayerId.keys()].filter(
      (id) => id !== storytellerId,
    );
    const [ns1Id, ns2Id] = nonStorytellerIds as [string, string];
    const ns1Socket = socketsByPlayerId.get(ns1Id)!;
    const ns2Socket = socketsByPlayerId.get(ns2Id)!;

    const badClue = await emitWithAck<void>((ack) =>
      ns1Socket.emit(
        'game:submit_clue',
        { cardId: latestState.get(ns1Socket)!.myHand[0]!, clue: 'Sneaky' },
        ack,
      ),
    );
    expect(badClue.ok).toBe(false);
    if (!badClue.ok) {
      expect(badClue.code).toBe('NOT_STORYTELLER');
    }

    const cardSubPromises = [p1, p2, p3].map((s) =>
      waitForState(s, (st) => st.phase === 'CARD_SUBMISSION'),
    );
    const clueRes = await emitWithAck<void>((ack) =>
      storytellerSocket.emit(
        'game:submit_clue',
        { cardId: storytellerCard, clue: 'Moonlit Mirage' },
        ack,
      ),
    );
    expect(clueRes.ok).toBe(true);
    await Promise.all(cardSubPromises);

    const ns1Hand = latestState.get(ns1Socket)!.myHand;
    const ns1Cards = [ns1Hand[0]!, ns1Hand[1]!];
    const sub1Res = await emitWithAck<void>((ack) =>
      ns1Socket.emit('game:submit_cards', { cardIds: ns1Cards }, ack),
    );
    expect(sub1Res.ok).toBe(true);

    const dupSubRes = await emitWithAck<void>((ack) =>
      ns1Socket.emit('game:submit_cards', { cardIds: [ns1Hand[2]!, ns1Hand[3]!] }, ack),
    );
    expect(dupSubRes.ok).toBe(false);
    if (!dupSubRes.ok) {
      expect(dupSubRes.code).toBe('ALREADY_SUBMITTED');
    }

    const revealPromise = waitForState(ns1Socket, (st) => st.phase === 'CARD_REVEAL');
    const votingPromises = [p1, p2, p3].map((s) =>
      waitForState(s, (st) => st.phase === 'VOTING'),
    );

    const ns2Hand = latestState.get(ns2Socket)!.myHand;
    const ns2Cards = [ns2Hand[0]!, ns2Hand[1]!];
    const sub2Res = await emitWithAck<void>((ack) =>
      ns2Socket.emit('game:submit_cards', { cardIds: ns2Cards }, ack),
    );
    expect(sub2Res.ok).toBe(true);

    const revealState = await revealPromise;
    expect(revealState.revealedSubmissions).toHaveLength(5);
    for (const sub of revealState.revealedSubmissions) {
      expect(sub.ownerId).toBeUndefined();
      expect(sub.isStoryteller).toBeUndefined();
      expect(sub.voterIds).toBeUndefined();
    }

    await clock.advance(50);
    const [voteState1] = await Promise.all(votingPromises);
    expect(voteState1!.revealedSubmissions).toHaveLength(5);
    for (const sub of voteState1!.revealedSubmissions) {
      expect(sub.ownerId).toBeUndefined();
      expect(sub.isStoryteller).toBeUndefined();
      expect(sub.voterIds).toBeUndefined();
    }

    const storytellerSub = voteState1!.revealedSubmissions.find(
      (s) => s.cardId === storytellerCard,
    )!;
    const ns1OwnSub = voteState1!.revealedSubmissions.find((s) =>
      ns1Cards.includes(s.cardId),
    )!;
    const ns2OwnSub = voteState1!.revealedSubmissions.find((s) =>
      ns2Cards.includes(s.cardId),
    )!;

    const selfVoteRes = await emitWithAck<void>((ack) =>
      ns1Socket.emit('game:cast_vote', { submissionId: ns1OwnSub.submissionId }, ack),
    );
    expect(selfVoteRes.ok).toBe(false);
    if (!selfVoteRes.ok) {
      expect(selfVoteRes.code).toBe('CANNOT_VOTE_OWN_CARD');
    }

    const resultsPromises = [p1, p2, p3].map((s) =>
      waitForState(s, (st) => st.phase === 'ROUND_RESULTS'),
    );

    const v1 = await emitWithAck<void>((ack) =>
      ns1Socket.emit('game:cast_vote', { submissionId: storytellerSub.submissionId }, ack),
    );
    expect(v1.ok).toBe(true);

    const dupVote = await emitWithAck<void>((ack) =>
      ns1Socket.emit('game:cast_vote', { submissionId: ns2OwnSub.submissionId }, ack),
    );
    expect(dupVote.ok).toBe(false);
    if (!dupVote.ok) {
      expect(dupVote.code).toBe('ALREADY_VOTED');
    }

    const v2 = await emitWithAck<void>((ack) =>
      ns2Socket.emit('game:cast_vote', { submissionId: ns1OwnSub.submissionId }, ack),
    );
    expect(v2.ok).toBe(true);

    const [resState] = await Promise.all(resultsPromises);
    expect(resState!.lastRoundSummary?.outcome).toBe('SOME_GUESSED');
    expect(
      resState!.revealedSubmissions.every(
        (s) => s.ownerId !== undefined && s.voterIds !== undefined,
      ),
    ).toBe(true);

    const scoreOf = (id: string) =>
      resState!.players.find((p) => p.id === id)?.score;
    expect(scoreOf(storytellerId)).toBe(3);
    expect(scoreOf(ns1Id)).toBe(4);
    expect(scoreOf(ns2Id)).toBe(0);
  });

  it('restores player hand & state on reconnection with persistent playerToken and supersedes duplicate sockets', async () => {
    const p1 = await trackSocket();
    const p2 = await trackSocket();
    const p3 = await trackSocket();

    const created = await emitWithAck<SessionJoinResult>((ack) =>
      p1.emit('room:create', { playerName: 'Alice', avatar: 'fox' }, ack),
    );
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const { roomCode } = created.data;

    const j2 = await emitWithAck<SessionJoinResult>((ack) =>
      p2.emit('room:join', { roomCode, playerName: 'Bob', avatar: 'owl' }, ack),
    );
    const j3 = await emitWithAck<SessionJoinResult>((ack) =>
      p3.emit('room:join', { roomCode, playerName: 'Charlie', avatar: 'cat' }, ack),
    );
    expect(j2.ok && j3.ok).toBe(true);
    if (!j2.ok || !j3.ok) return;

    const p2CluePromise = waitForState(p2, (st) => st.phase === 'CLUE_SUBMISSION');
    await emitWithAck<void>((ack) => p1.emit('room:start_game', ack));
    const p2StateBeforeDisconnect = await p2CluePromise;
    const savedHand = [...p2StateBeforeDisconnect.myHand];
    expect(savedHand).toHaveLength(7);

    const p1SeesOffline = waitForState(
      p1,
      (st) => st.players.find((p) => p.id === j2.data.playerId)?.isConnected === false,
    );
    p2.disconnect();
    await p1SeesOffline;

    const p2Reconnected = await trackSocket();
    const rejoined = await emitWithAck<SessionJoinResult>((ack) =>
      p2Reconnected.emit(
        'room:join',
        {
          roomCode,
          playerName: 'Bob',
          avatar: 'owl',
          reconnectToken: j2.data.reconnectToken,
        },
        ack,
      ),
    );

    expect(rejoined.ok).toBe(true);
    if (!rejoined.ok) return;
    expect(rejoined.data.playerId).toBe(j2.data.playerId);
    expect(rejoined.data.reconnectToken).not.toBe(j2.data.reconnectToken);
    expect(rejoined.data.state.myHand).toEqual(savedHand);
    expect(rejoined.data.state.phase).toBe('CLUE_SUBMISSION');

    const supersededErrorPromise = new Promise<{ message: string; code?: string }>(
      (resolve) => {
        p2Reconnected.once('room:error', (payload) => resolve(payload));
      },
    );
    const oldDisconnectedPromise = new Promise<void>((resolve) => {
      p2Reconnected.once('disconnect', () => resolve());
    });

    const p2DuplicateTab = await trackSocket();
    const dupJoin = await emitWithAck<SessionJoinResult>((ack) =>
      p2DuplicateTab.emit(
        'room:join',
        {
          roomCode,
          playerName: 'Bob',
          avatar: 'owl',
          reconnectToken: rejoined.data.reconnectToken,
        },
        ack,
      ),
    );

    expect(dupJoin.ok).toBe(true);
    const supersededError = await supersededErrorPromise;
    expect(supersededError.code).toBe('SESSION_SUPERSEDED');
    await oldDisconnectedPromise;
    expect(p2Reconnected.connected).toBe(false);
    expect(p2DuplicateTab.connected).toBe(true);
  });

  it('never hands a seat in a started game to a token-less join, even under a disconnected player name', async () => {
    const p1 = await trackSocket();
    const p2 = await trackSocket();
    const p3 = await trackSocket();

    const created = await emitWithAck<SessionJoinResult>((ack) =>
      p1.emit(
        'room:create',
        {
          playerName: 'Alice',
          avatar: 'fox',
          settings: { maxPlayers: 6, botDifficulty: 'hard' },
        },
        ack,
      ),
    );
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    expect(created.data.state.settings.botDifficulty).toBe('hard');
    const { roomCode } = created.data;

    const diffUpdated = waitForState(p1, (st) => st.settings.botDifficulty === 'easy');
    const updateDiffRes = await emitWithAck<void>((ack) =>
      p1.emit('room:update_settings', { botDifficulty: 'easy' }, ack),
    );
    expect(updateDiffRes.ok).toBe(true);
    await diffUpdated;

    const j2 = await emitWithAck<SessionJoinResult>((ack) =>
      p2.emit('room:join', { roomCode, playerName: 'Bob', avatar: 'owl' }, ack),
    );
    const j3 = await emitWithAck<SessionJoinResult>((ack) =>
      p3.emit('room:join', { roomCode, playerName: 'Charlie', avatar: 'cat' }, ack),
    );
    expect(j2.ok && j3.ok).toBe(true);
    if (!j2.ok || !j3.ok) return;

    const botAdded = waitForState(p1, (st) => st.players.some((p) => p.isBot));
    const addBotRes = await emitWithAck<void>((ack) => p1.emit('host:add_bot', ack));
    expect(addBotRes.ok).toBe(true);
    const stateWithBot = await botAdded;
    const botName = stateWithBot.players.find((p) => p.isBot)!.name;

    const p2CluePromise = waitForState(p2, (st) => st.phase === 'CLUE_SUBMISSION');
    const startRes = await emitWithAck<void>((ack) => p1.emit('room:start_game', ack));
    expect(startRes.ok).toBe(true);
    const p2BeforeDisconnect = await p2CluePromise;
    const savedHand = [...p2BeforeDisconnect.myHand];

    const p1SeesBobOffline = waitForState(
      p1,
      (st) => st.players.find((p) => p.id === j2.data.playerId)?.isConnected === false,
    );
    p2.disconnect();
    await p1SeesBobOffline;

    const strangerSocket = await trackSocket();
    for (const attemptedName of ['Stranger', 'alice', botName, '  bOb  ']) {
      const sock = attemptedName === '  bOb  ' ? await trackSocket() : strangerSocket;
      const res = await emitWithAck<SessionJoinResult>((ack) =>
        sock.emit('room:join', { roomCode, playerName: attemptedName, avatar: 'moon' }, ack),
      );
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.code).toBe('GAME_IN_PROGRESS');
      }
    }

    const bobBack = await trackSocket();
    const rejoined = await emitWithAck<SessionJoinResult>((ack) =>
      bobBack.emit(
        'room:join',
        { roomCode, playerName: 'Bob', avatar: 'owl', reconnectToken: j2.data.reconnectToken },
        ack,
      ),
    );
    expect(rejoined.ok).toBe(true);
    if (!rejoined.ok) return;
    expect(rejoined.data.playerId).toBe(j2.data.playerId);
    expect(rejoined.data.state.myHand).toEqual(savedHand);
  });

  it('automatically transfers host when the host disconnects', async () => {
    const host = await trackSocket();
    const guest = await trackSocket();

    const created = await emitWithAck<SessionJoinResult>((ack) =>
      host.emit('room:create', { playerName: 'HostAlice', avatar: 'fox' }, ack),
    );
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const joined = await emitWithAck<SessionJoinResult>((ack) =>
      guest.emit(
        'room:join',
        { roomCode: created.data.roomCode, playerName: 'GuestBob', avatar: 'owl' },
        ack,
      ),
    );
    expect(joined.ok).toBe(true);
    if (!joined.ok) return;
    expect(joined.data.state.isHost).toBe(false);

    const guestBecomesHost = waitForState(
      guest,
      (st) => st.isHost === true && st.myPlayerId === joined.data.playerId,
    );

    await disconnectAndWait(host, server.io);
    await clock.advance(100);

    const updatedState = await guestBecomesHost;
    expect(updatedState.isHost).toBe(true);
    expect(
      updatedState.players.find((p) => p.id === joined.data.playerId)?.isHost,
    ).toBe(true);
    expect(
      updatedState.players.find((p) => p.id === created.data.playerId)?.isHost,
    ).toBe(false);
  });

  it('assigns distinct avatars when players join or update profile with a taken avatar, and preserves avatars on reconnect', async () => {
    const p1 = await trackSocket();
    const p2 = await trackSocket();
    const p3 = await trackSocket();

    const created = await emitWithAck<SessionJoinResult>((ack) =>
      p1.emit('room:create', { playerName: 'Alice', avatar: 'fox' }, ack),
    );
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const { roomCode } = created.data;

    const j2 = await emitWithAck<SessionJoinResult>((ack) =>
      p2.emit('room:join', { roomCode, playerName: 'Bob', avatar: 'fox' }, ack),
    );
    const j3 = await emitWithAck<SessionJoinResult>((ack) =>
      p3.emit('room:join', { roomCode, playerName: 'Charlie', avatar: 'fox' }, ack),
    );
    expect(j2.ok).toBe(true);
    expect(j3.ok).toBe(true);
    if (!j2.ok || !j3.ok) return;

    const avatarsById = new Map(j3.data.state.players.map((p) => [p.id, p.avatar]));
    expect(avatarsById.size).toBe(3);
    expect(new Set(avatarsById.values()).size).toBe(3);
    expect(avatarsById.get(created.data.playerId)).toBe(AVATAR_PRESETS[0]!.id);
    expect(avatarsById.get(j2.data.playerId)).toBe(AVATAR_PRESETS[1]!.id);
    expect(avatarsById.get(j3.data.playerId)).toBe(AVATAR_PRESETS[2]!.id);

    const p3UpdateState = waitForState(p3, (st) =>
      st.players.some((p) => p.id === j3.data.playerId && p.name === 'Charles'),
    );
    const updateRes = await emitWithAck<void>((ack) =>
      p3.emit('player:update_profile', { playerName: 'Charles', avatar: 'fox' }, ack),
    );
    expect(updateRes.ok).toBe(true);
    const afterUpdate = await p3UpdateState;
    expect(new Set(afterUpdate.players.map((p) => p.avatar)).size).toBe(3);
    expect(afterUpdate.players.find((p) => p.id === j3.data.playerId)?.avatar).toBe(
      AVATAR_PRESETS[2]!.id,
    );

    const p1SeesP2Offline = waitForState(
      p1,
      (st) => st.players.find((p) => p.id === j2.data.playerId)?.isConnected === false,
    );
    p2.disconnect();
    await p1SeesP2Offline;

    const p2Reconnected = await trackSocket();
    const rejoined = await emitWithAck<SessionJoinResult>((ack) =>
      p2Reconnected.emit(
        'room:join',
        {
          roomCode,
          playerName: 'Bob',
          avatar: 'fox',
          reconnectToken: j2.data.reconnectToken,
        },
        ack,
      ),
    );
    expect(rejoined.ok).toBe(true);
    if (!rejoined.ok) return;
    expect(rejoined.data.state.players.find((p) => p.id === j2.data.playerId)?.avatar).toBe(
      AVATAR_PRESETS[1]!.id,
    );
  });

  it.each([4, 6, 8, 12])(
    'runs a full %i-player round with simultaneous submissions, simultaneous voting, hand isolation, and exact scoring',
    async (playerCount) => {
      const avatars = AVATAR_PRESETS.map((preset) => preset.id);

      const sockets: ClientSocket[] = [];
      const latestState = new Map<ClientSocket, SanitizedGameState>();

      for (let i = 0; i < playerCount; i++) {
        const s = await trackSocket(i === 0 ? { accessToken: PREMIUM_JWT } : undefined);
        s.on('game:state', (st) => latestState.set(s, st));
        sockets.push(s);
      }

      const hostSocket = sockets[0]!;
      const created = await emitWithAck<SessionJoinResult>((ack) =>
        hostSocket.emit(
          'room:create',
          {
            playerName: 'Player1',
            avatar: avatars[0]!,
            settings: { maxPlayers: 12, winningScore: 30, visibility: 'public' },
          },
          ack,
        ),
      );
      expect(created.ok).toBe(true);
      if (!created.ok) return;
      const { roomCode } = created.data;

      const socketsByPlayerId = new Map<string, ClientSocket>([
        [created.data.playerId, hostSocket],
      ]);

      const joinResults = await Promise.all(
        sockets.slice(1).map((sock, idx) =>
          emitWithAck<SessionJoinResult>((ack) =>
            sock.emit(
              'room:join',
              {
                roomCode,
                playerName: `Player${idx + 2}`,
                avatar: avatars[(idx + 1) % avatars.length]!,
              },
              ack,
            ),
          ),
        ),
      );

      for (let i = 0; i < joinResults.length; i++) {
        const res = joinResults[i]!;
        expect(res.ok).toBe(true);
        if (!res.ok) return;
        socketsByPlayerId.set(res.data.playerId, sockets[i + 1]!);
      }

      const clueStatePromises = sockets.map((s) =>
        waitForState(s, (st) => st.phase === 'CLUE_SUBMISSION'),
      );
      const startRes = await emitWithAck<void>((ack) =>
        hostSocket.emit('room:start_game', ack),
      );
      expect(startRes.ok).toBe(true);
      const clueStates = await Promise.all(clueStatePromises);

      const allDealtCards: string[] = [];
      for (const st of clueStates) {
        expect(st.players).toHaveLength(playerCount);
        expect(st.myHand).toHaveLength(6);
        expect(st.players.every((p) => !('hand' in p))).toBe(true);
        expect(st.players.every((p) => p.handCount === 6)).toBe(true);
        allDealtCards.push(...st.myHand);
      }
      expect(allDealtCards).toHaveLength(playerCount * 6);
      expect(new Set(allDealtCards).size).toBe(playerCount * 6);

      const storytellerId = clueStates[0]!.storytellerId!;
      const storytellerSocket = socketsByPlayerId.get(storytellerId)!;
      const storytellerCard = latestState.get(storytellerSocket)!.myHand[0]!;

      const cardSubPromises = sockets.map((s) =>
        waitForState(s, (st) => st.phase === 'CARD_SUBMISSION'),
      );
      const clueRes = await emitWithAck<void>((ack) =>
        storytellerSocket.emit(
          'game:submit_clue',
          { cardId: storytellerCard, clue: `Table of ${playerCount}` },
          ack,
        ),
      );
      expect(clueRes.ok).toBe(true);
      await Promise.all(cardSubPromises);

      const nonStorytellerIds = [...socketsByPlayerId.keys()].filter(
        (id) => id !== storytellerId,
      );
      expect(nonStorytellerIds).toHaveLength(playerCount - 1);

      const submittedCardByPlayer = new Map<string, string>();
      const revealPromise = waitForState(hostSocket, (st) => st.phase === 'CARD_REVEAL');
      const votingPromises = sockets.map((s) =>
        waitForState(s, (st) => st.phase === 'VOTING'),
      );

      const submitResults = await Promise.all(
        nonStorytellerIds.map((pid) => {
          const sock = socketsByPlayerId.get(pid)!;
          const chosenCard = latestState.get(sock)!.myHand[0]!;
          submittedCardByPlayer.set(pid, chosenCard);
          return emitWithAck<void>((ack) =>
            sock.emit('game:submit_cards', { cardIds: [chosenCard] }, ack),
          );
        }),
      );
      expect(submitResults.every((r) => r.ok)).toBe(true);
      await revealPromise;
      await clock.advance(50);

      const votingStates = await Promise.all(votingPromises);
      const sampleVotingState = votingStates[0]!;

      expect(sampleVotingState.revealedSubmissions).toHaveLength(playerCount);
      for (const sub of sampleVotingState.revealedSubmissions) {
        expect(sub.ownerId).toBeUndefined();
        expect(sub.isStoryteller).toBeUndefined();
        expect(sub.voterIds).toBeUndefined();
      }

      const storytellerSub = sampleVotingState.revealedSubmissions.find(
        (s) => s.cardId === storytellerCard,
      )!;
      expect(storytellerSub).toBeDefined();

      const savvyPlayerId = nonStorytellerIds[0]!;
      const savvyCardId = submittedCardByPlayer.get(savvyPlayerId)!;
      const savvySub = sampleVotingState.revealedSubmissions.find(
        (s) => s.cardId === savvyCardId,
      )!;
      expect(savvySub).toBeDefined();

      const resultsPromises = sockets.map((s) =>
        waitForState(s, (st) => st.phase === 'ROUND_RESULTS'),
      );

      const voteResults = await Promise.all(
        nonStorytellerIds.map((pid, idx) => {
          const sock = socketsByPlayerId.get(pid)!;
          const targetSubmissionId =
            idx === 0 ? storytellerSub.submissionId : savvySub.submissionId;
          return emitWithAck<void>((ack) =>
            sock.emit('game:cast_vote', { submissionId: targetSubmissionId }, ack),
          );
        }),
      );
      expect(voteResults.every((r) => r.ok)).toBe(true);

      const resultStates = await Promise.all(resultsPromises);
      const finalState = resultStates[0]!;

      expect(finalState.revealedSubmissions).toHaveLength(playerCount);
      expect(finalState.lastRoundSummary?.outcome).toBe('SOME_GUESSED');
      expect(
        finalState.revealedSubmissions.every(
          (s) => s.ownerId !== undefined && s.voterIds !== undefined,
        ),
      ).toBe(true);

      const scoreOf = (id: string) =>
        finalState.players.find((p) => p.id === id)?.score;

      expect(scoreOf(storytellerId)).toBe(3);
      expect(scoreOf(savvyPlayerId)).toBe(3 + (playerCount - 2));
      for (const otherId of nonStorytellerIds.slice(1)) {
        expect(scoreOf(otherId)).toBe(0);
      }
    },
  );
});

describe('Trick It Server-Driven Bots Integration', () => {
  let server: ServerInstance;
  let clock: ManualClock;
  let baseUrl: string;
  const openSockets: ClientSocket[] = [];
  const persistedGames: PersistCompletedGameInput[] = [];

  const trackSocket = async (): Promise<ClientSocket> => {
    const s = await connectClient(baseUrl);
    openSockets.push(s);
    return s;
  };

  beforeEach(async () => {
    clock = new ManualClock();
    persistedGames.length = 0;
    const mockPersistence: GamePersistence = {
      isEnabled: () => true,
      persistCompletedGame: async (input) => {
        persistedGames.push(input);
      },
    };

    server = createServer({
      clock,
      config: {
        port: 0,
        cardRevealDelayMs: 30,
        reconnectGraceMs: 30_000,
        hostGraceMs: 100,
        supabaseUrl: undefined,
        supabaseServiceRoleKey: undefined,
        bots: {
          delays: { min: 15, max: 40 },
          ai: { enabled: false, anthropicApiKey: undefined, geminiApiKey: undefined },
        },
      },
      persistence: mockPersistence,
    });
    const started = await server.start(0);
    baseUrl = started.url;
  });

  afterEach(async () => {
    for (const s of openSockets.splice(0, openSockets.length)) {
      if (s.connected) {
        s.disconnect();
      }
    }
    await server.stop();
  });

  it('plays full rounds with 1 human host + 2 bots (both human and bot storytellers), never auto-advances results, and excludes bots from persistence', async () => {
    const host = await trackSocket();
    let latestState: SanitizedGameState | null = null;
    host.on('game:state', (st) => {
      latestState = st;
    });

    const created = await emitWithAck<SessionJoinResult>((ack) =>
      host.emit(
        'room:create',
        {
          playerName: 'Alice',
          avatar: 'fox',
          settings: { maxPlayers: 3, maxRounds: 2, winningScore: 50, visibility: 'public' },
        },
        ack,
      ),
    );
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    latestState = created.data.state;
    expect(latestState.phase).toBe('WAITING_FOR_PLAYERS');

    const bot1StatePromise = waitForState(host, (st) => st.players.length === 2);
    const add1 = await emitWithAck<void>((ack) => host.emit('host:add_bot', ack));
    expect(add1.ok).toBe(true);
    const afterBot1 = await bot1StatePromise;
    expect(afterBot1.phase).toBe('WAITING_FOR_PLAYERS');

    const bot2StatePromise = waitForState(host, (st) => st.players.length === 3);
    const add2 = await emitWithAck<void>((ack) => host.emit('host:add_bot', ack));
    expect(add2.ok).toBe(true);
    const lobbyState = await bot2StatePromise;
    expect(lobbyState.phase).toBe('LOBBY');

    const bots = lobbyState.players.filter((p) => p.isBot);
    expect(bots).toHaveLength(2);
    expect(new Set(lobbyState.players.map((p) => p.name)).size).toBe(3);
    expect(new Set(lobbyState.players.map((p) => p.avatar)).size).toBe(3);
    for (const bot of bots) {
      expect(bot.isBot).toBe(true);
      expect(bot.isReady).toBe(true);
      expect(bot.isConnected).toBe(true);
      expect(bot.isHost).toBe(false);
    }

    const addOverflow = await emitWithAck<void>((ack) => host.emit('host:add_bot', ack));
    expect(addOverflow.ok).toBe(false);
    if (!addOverflow.ok) {
      expect(addOverflow.code).toBe('ROOM_FULL');
    }

    const r1CluePromise = waitForState(
      host,
      (st) => st.roundNumber === 1 && st.phase === 'CLUE_SUBMISSION',
    );
    const startRes = await emitWithAck<void>((ack) => host.emit('room:start_game', ack));
    expect(startRes.ok).toBe(true);
    const r1Clue = await r1CluePromise;

    const midGameAdd = await emitWithAck<void>((ack) => host.emit('host:add_bot', ack));
    expect(midGameAdd.ok).toBe(false);
    if (!midGameAdd.ok) {
      expect(midGameAdd.code).toBe('INVALID_PHASE');
    }
    const midGameRemove = await emitWithAck<void>((ack) =>
      host.emit('host:remove_bot', { playerId: bots[0]!.id }, ack),
    );
    expect(midGameRemove.ok).toBe(false);
    if (!midGameRemove.ok) {
      expect(midGameRemove.code).toBe('INVALID_PHASE');
    }

    const playRoundToResults = async (
      roundNum: number,
      clueState: SanitizedGameState,
    ): Promise<SanitizedGameState> => {
      const resultsPromise = waitForState(
        host,
        (st) => st.roundNumber === roundNum && st.phase === 'ROUND_RESULTS',
        5000,
      );

      if (clueState.isStoryteller) {
        const clueRes = await emitWithAck<void>((ack) =>
          host.emit(
            'game:submit_clue',
            { cardId: clueState.myHand[0]!, clue: `Host clue round ${roundNum}` },
            ack,
          ),
        );
        expect(clueRes.ok).toBe(true);
        // Bots submit decoys (<=40ms), reveal pause (30ms), bots vote (<=40ms).
        await clock.advance(50);
        await clock.advance(40);
        await clock.advance(50);
      } else {
        const cardSubPromise = waitForState(
          host,
          (st) => st.roundNumber === roundNum && st.phase === 'CARD_SUBMISSION',
          5000,
        );
        await clock.advance(50);
        const cardSubState = await cardSubPromise;
        expect(cardSubState.clue).toBeTruthy();
        expect(cardSubState.requiredSubmissions).toBe(2);

        const votingPromise = waitForState(
          host,
          (st) => st.roundNumber === roundNum && st.phase === 'VOTING',
          5000,
        );

        const chosenCards = [cardSubState.myHand[0]!, cardSubState.myHand[1]!];
        const subRes = await emitWithAck<void>((ack) =>
          host.emit('game:submit_cards', { cardIds: chosenCards }, ack),
        );
        expect(subRes.ok).toBe(true);
        await clock.advance(50);
        await clock.advance(40);

        const votingState = await votingPromise;
        expect(votingState.revealedSubmissions).toHaveLength(5);

        const eligible = votingState.revealedSubmissions.find(
          (s) => !votingState.mySubmittedCardIds.includes(s.cardId),
        )!;
        const voteRes = await emitWithAck<void>((ack) =>
          host.emit('game:cast_vote', { submissionId: eligible.submissionId }, ack),
        );
        expect(voteRes.ok).toBe(true);
        await clock.advance(50);
      }

      const roundResults = await resultsPromise;
      expect(roundResults.lastRoundSummary).not.toBeNull();
      expect(roundResults.revealedSubmissions).toHaveLength(5);
      for (const sub of roundResults.lastRoundSummary!.revealedSubmissions) {
        expect(sub.voterIds).not.toContain(sub.ownerId);
      }
      return roundResults;
    };

    const r1Results = await playRoundToResults(1, r1Clue);
    expect(r1Results.phase).toBe('ROUND_RESULTS');

    // Advance well beyond bot delays to verify bots NEVER auto-advance ROUND_RESULTS.
    await clock.advance(5_000);
    expect(latestState!.phase).toBe('ROUND_RESULTS');
    expect(latestState!.roundNumber).toBe(1);

    const r2CluePromise = waitForState(
      host,
      (st) => st.roundNumber === 2 && st.phase === 'CLUE_SUBMISSION',
    );
    const nextRes = await emitWithAck<void>((ack) => host.emit('game:next_round', ack));
    expect(nextRes.ok).toBe(true);
    const r2Clue = await r2CluePromise;
    expect(r2Clue.isStoryteller).toBe(false);
    expect(r2Clue.players.find((p) => p.id === r2Clue.storytellerId)?.isBot).toBe(true);

    const r2Results = await playRoundToResults(2, r2Clue);
    expect(r2Results.phase).toBe('ROUND_RESULTS');

    const gameResultsPromise = waitForState(host, (st) => st.phase === 'GAME_RESULTS');
    const finishRes = await emitWithAck<void>((ack) => host.emit('game:next_round', ack));
    expect(finishRes.ok).toBe(true);
    const gameResults = await gameResultsPromise;
    expect(gameResults.gameEndReason).toBe('MAX_ROUNDS');

    expect(persistedGames).toHaveLength(1);
    const persisted = persistedGames[0]!;
    for (const bot of bots) {
      expect(persisted.userIdsByPlayerId.has(bot.id)).toBe(false);
    }
    expect(persisted.userIdsByPlayerId.has(created.data.playerId)).toBe(false);
    expect(JSON.stringify(persisted)).not.toContain('reconnect');

    // Bots never auto-reset GAME_RESULTS; host playAgain returns to LOBBY with bots ready.
    await clock.advance(5_000);
    expect(latestState!.phase).toBe('GAME_RESULTS');

    const rematchLobbyPromise = waitForState(host, (st) => st.phase === 'LOBBY');
    const rematchRes = await emitWithAck<void>((ack) => host.emit('game:play_again', ack));
    expect(rematchRes.ok).toBe(true);
    const rematchLobby = await rematchLobbyPromise;
    expect(rematchLobby.players.filter((p) => p.isBot).every((b) => b.isReady)).toBe(true);
  });

  it('rejects non-host bot management, transfers host only to humans, and cleans up bot-only rooms', async () => {
    const host = await trackSocket();
    const guest = await trackSocket();

    const created = await emitWithAck<SessionJoinResult>((ack) =>
      host.emit('room:create', { playerName: 'HostAlice', avatar: 'fox' }, ack),
    );
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const { roomCode } = created.data;

    const botAddedState = waitForState(host, (st) => st.players.length === 2);
    const addBotRes = await emitWithAck<void>((ack) => host.emit('host:add_bot', ack));
    expect(addBotRes.ok).toBe(true);
    const stateWithBot = await botAddedState;
    const botId = stateWithBot.players.find((p) => p.isBot)!.id;

    const joined = await emitWithAck<SessionJoinResult>((ack) =>
      guest.emit('room:join', { roomCode, playerName: 'GuestBob', avatar: 'owl' }, ack),
    );
    expect(joined.ok).toBe(true);
    if (!joined.ok) return;

    const guestAdd = await emitWithAck<void>((ack) => guest.emit('host:add_bot', ack));
    expect(guestAdd.ok).toBe(false);
    if (!guestAdd.ok) {
      expect(guestAdd.code).toBe('NOT_HOST');
    }

    const guestRemove = await emitWithAck<void>((ack) =>
      guest.emit('host:remove_bot', { playerId: botId }, ack),
    );
    expect(guestRemove.ok).toBe(false);
    if (!guestRemove.ok) {
      expect(guestRemove.code).toBe('NOT_HOST');
    }

    const guestBecomesHost = waitForState(
      guest,
      (st) => st.isHost === true && st.myPlayerId === joined.data.playerId,
    );
    await disconnectAndWait(host, server.io);
    await clock.advance(100);
    const afterTransfer = await guestBecomesHost;
    expect(afterTransfer.players.find((p) => p.id === botId)?.isHost).toBe(false);
    expect(afterTransfer.players.find((p) => p.id === joined.data.playerId)?.isHost).toBe(true);

    const removedState = waitForState(guest, (st) => !st.players.some((p) => p.id === botId));
    const remRes = await emitWithAck<void>((ack) =>
      guest.emit('host:remove_bot', { playerId: botId }, ack),
    );
    expect(remRes.ok).toBe(true);
    await removedState;

    const reAddedState = waitForState(guest, (st) => st.players.some((p) => p.isBot));
    const reAddRes = await emitWithAck<void>((ack) => guest.emit('host:add_bot', ack));
    expect(reAddRes.ok).toBe(true);
    await reAddedState;

    const soloHost = await trackSocket();
    const soloRoom = await emitWithAck<SessionJoinResult>((ack) =>
      soloHost.emit('room:create', { playerName: 'SoloHost', avatar: 'moon' }, ack),
    );
    expect(soloRoom.ok).toBe(true);
    if (!soloRoom.ok) return;

    await emitWithAck<void>((ack) => soloHost.emit('host:add_bot', ack));
    await emitWithAck<void>((ack) => soloHost.emit('host:add_bot', ack));
    const roomsBeforeLeave = server.roomManager.getActiveRoomCount();

    const leaveRes = await emitWithAck<void>((ack) => soloHost.emit('room:leave', ack));
    expect(leaveRes.ok).toBe(true);
    expect(server.roomManager.getActiveRoomCount()).toBe(roomsBeforeLeave - 1);
  });
});

describe('Trick It Bot AI Timing & Deadline Guards', () => {
  const fullCatalog = buildSyntheticDescriptions(loadCardDeck().map((c) => c.id));

  it('aborts a hanging AI call before the phase deadline and submits via heuristic fallback', async () => {
    const clock = new ManualClock();
    const { provider, calls } = createMockBotProvider({ hangOnDecoy: true });

    const deadlineServer = createServer({
      clock,
      config: {
        port: 0,
        cardRevealDelayMs: 500,
        reconnectGraceMs: 30_000,
        supabaseUrl: undefined,
        supabaseServiceRoleKey: undefined,
        bots: {
          delays: { min: 1_000, max: 2_000 },
          deadlineBufferMs: 5_000,
          ai: { enabled: true, anthropicApiKey: undefined, geminiApiKey: undefined },
        },
      },
      cardDescriptions: fullCatalog,
      botProvider: provider,
    });

    const { url } = await deadlineServer.start(0);
    const host = await connectClient(url);

    try {
      const created = await emitWithAck<SessionJoinResult>((ack) =>
        host.emit(
          'room:create',
          {
            playerName: 'Alice',
            avatar: 'fox',
            settings: { maxPlayers: 3, maxRounds: 2, winningScore: 50, turnTimeoutSeconds: 15 },
          },
          ack,
        ),
      );
      expect(created.ok).toBe(true);

      await emitWithAck<void>((ack) => host.emit('host:add_bot', ack));
      await emitWithAck<void>((ack) => host.emit('host:add_bot', ack));

      const cluePromise = waitForState(host, (st) => st.phase === 'CLUE_SUBMISSION');
      await emitWithAck<void>((ack) => host.emit('room:start_game', ack));
      const clueState = await cluePromise;
      expect(clueState.isStoryteller).toBe(true);

      // Phase deadline is 15s; deadlineBufferMs is 5s -> bots abort AI at 10s.
      const revealPromise = waitForState(host, (st) => st.phase === 'CARD_REVEAL', 2000);
      const submitRes = await emitWithAck<void>((ack) =>
        host.emit(
          'game:submit_clue',
          { cardId: clueState.myHand[0]!, clue: 'Lanterns over quiet water' },
          ack,
        ),
      );
      expect(submitRes.ok).toBe(true);

      await clock.advance(9_900);
      expect(calls).toHaveLength(2);
      expect(calls.every((c) => !c.signal.aborted)).toBe(true);
      expect(deadlineServer.roomManager.getOpsStats().rooms[0]?.phase).toBe('CARD_SUBMISSION');

      await clock.advance(100);
      const revealState = await revealPromise;

      expect(revealState.revealedSubmissions).toHaveLength(5);
      expect(calls.every((c) => c.signal.aborted)).toBe(true);
    } finally {
      host.disconnect();
      await deadlineServer.stop();
    }
  });

  it('waits until max(AI finished, chosen delay) when AI resolves faster than the thinking delay', async () => {
    const clock = new ManualClock();
    const { provider, calls } = createMockBotProvider();

    const pacedServer = createServer({
      clock,
      config: {
        port: 0,
        cardRevealDelayMs: 500,
        reconnectGraceMs: 30_000,
        supabaseUrl: undefined,
        supabaseServiceRoleKey: undefined,
        bots: {
          delays: { min: 1_000, max: 1_000 },
          deadlineBufferMs: 1_000,
          ai: { enabled: true, anthropicApiKey: undefined, geminiApiKey: undefined },
        },
      },
      cardDescriptions: fullCatalog,
      botProvider: provider,
    });

    const { url } = await pacedServer.start(0);
    const host = await connectClient(url);

    try {
      await emitWithAck<SessionJoinResult>((ack) =>
        host.emit(
          'room:create',
          {
            playerName: 'Alice',
            avatar: 'fox',
            settings: { maxPlayers: 3, maxRounds: 2, winningScore: 50 },
          },
          ack,
        ),
      );
      await emitWithAck<void>((ack) => host.emit('host:add_bot', ack));
      await emitWithAck<void>((ack) => host.emit('host:add_bot', ack));

      const cluePromise = waitForState(host, (st) => st.phase === 'CLUE_SUBMISSION');
      await emitWithAck<void>((ack) => host.emit('room:start_game', ack));
      const clueState = await cluePromise;

      const revealPromise = waitForState(host, (st) => st.phase === 'CARD_REVEAL', 2000);
      await emitWithAck<void>((ack) =>
        host.emit(
          'game:submit_clue',
          { cardId: clueState.myHand[0]!, clue: 'Distant harbor' },
          ack,
        ),
      );

      // AI already resolved immediately, but bots must wait out their 1000ms thinking delay.
      await clock.advance(999);
      expect(calls).toHaveLength(2);
      expect(pacedServer.roomManager.getOpsStats().rooms[0]?.phase).toBe('CARD_SUBMISSION');

      await clock.advance(1);
      await revealPromise;
    } finally {
      host.disconnect();
      await pacedServer.stop();
    }
  });
});

describe('Storyteller card visibility', () => {
  it("sends the storyteller's card only to a connection presenting the view key", async () => {
    const server = createServer({
      config: {
        port: 0,
        viewKey: 'test-view-key',
        bots: { ai: { enabled: false, anthropicApiKey: undefined, geminiApiKey: undefined } },
      },
    });
    const { url } = await server.start(0);
    const keyed = await connectClient(url, { auth: { k: 'test-view-key' } });
    const wrongKey = await connectClient(url, { auth: { k: 'nope' } });
    const plain = await connectClient(url);
    const sockets: ClientSocket[] = [keyed, wrongKey, plain];
    try {
      const created = await emitWithAck<SessionJoinResult>((ack) =>
        keyed.emit('room:create', { playerName: 'Host', avatar: 'fox' }, ack),
      );
      if (!created.ok) throw new Error('create failed');
      const { roomCode } = created.data;
      for (const [s, name] of [[wrongKey, 'Bob'], [plain, 'Cleo']] as const) {
        const joined = await emitWithAck<SessionJoinResult>((ack) =>
          s.emit('room:join', { roomCode, playerName: name, avatar: 'owl' }, ack),
        );
        expect(joined.ok).toBe(true);
      }

      const clueStates = await Promise.all([
        ...sockets.map((s) => waitForState(s, (st) => st.phase === 'CLUE_SUBMISSION')),
        emitWithAck<void>((ack) => keyed.emit('room:start_game', ack)),
      ]);
      const teller = (clueStates.slice(0, 3) as SanitizedGameState[]).findIndex((st) => st.isStoryteller);
      const tellerCard = (clueStates[teller] as SanitizedGameState).myHand[0]!;

      const submissionStates = sockets.map((s) => waitForState(s, (st) => st.phase === 'CARD_SUBMISSION'));
      await emitWithAck<void>((ack) =>
        sockets[teller]!.emit('game:submit_clue', { cardId: tellerCard, clue: 'Quiet tide' }, ack),
      );
      const [keyedState, wrongState, plainState] = await Promise.all(submissionStates);

      expect(keyedState!.storytellerCardId).toBe(tellerCard);
      expect(wrongState!.storytellerCardId).toBeNull();
      expect(plainState!.storytellerCardId).toBeNull();
    } finally {
      sockets.forEach((s) => s.disconnect());
      await server.stop();
    }
  });
});

describe('Security and robustness', () => {
  let server: ServerInstance;
  let clock: ManualClock;
  let url: string;
  const sockets: ClientSocket[] = [];
  const persisted: PersistCompletedGameInput[] = [];

  const open = async (opts: Parameters<typeof connectClient>[1] = {}): Promise<ClientSocket> => {
    const s = await connectClient(url, opts);
    sockets.push(s);
    return s;
  };

  const VALID_JWT = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMTExIn0.signature';

  beforeEach(async () => {
    clock = new ManualClock();
    server = createServer({
      clock,
      config: {
        port: 0,
        cardRevealDelayMs: 50,
        maxActiveRoomsPerIp: 20,
        bots: { ai: { enabled: false, anthropicApiKey: undefined, geminiApiKey: undefined } },
      },
      verifyAccessToken: async (token) =>
        token === VALID_JWT ? '11111111-1111-4111-8111-111111111111' : undefined,
      persistence: {
        isEnabled: () => true,
        persistCompletedGame: async (input) => {
          persisted.push(input);
        },
      },
    });
    url = (await server.start(0)).url;
  });

  afterEach(async () => {
    sockets.splice(0).forEach((s) => s.disconnect());
    persisted.splice(0);
    await server.stop();
  });

  it('rate-limits room creation by the proxy-appended address, ignoring a spoofed first X-Forwarded-For entry', async () => {
    const results: boolean[] = [];
    for (let i = 0; i < 12; i += 1) {
      const s = await open({ extraHeaders: { 'x-forwarded-for': `10.0.0.${i}, 203.0.113.9` } });
      const res = await emitWithAck<SessionJoinResult>((ack) =>
        s.emit('room:create', { playerName: `Host${i}`, avatar: 'fox' }, ack),
      );
      results.push(res.ok);
    }
    expect(results.filter(Boolean)).toHaveLength(10);
  });

  it('unfreezes the round when a player leaves mid-round', async () => {
    const [a, b, c, d] = await Promise.all([open(), open(), open(), open()]);
    const created = await emitWithAck<SessionJoinResult>((ack) =>
      a.emit('room:create', { playerName: 'Ann', avatar: 'fox' }, ack),
    );
    if (!created.ok) throw new Error('create failed');
    const ids = new Map<ClientSocket, string>([[a, created.data.playerId]]);
    for (const [s, name] of [[b, 'Ben'], [c, 'Cat'], [d, 'Dan']] as const) {
      const j = await emitWithAck<SessionJoinResult>((ack) =>
        s.emit('room:join', { roomCode: created.data.roomCode, playerName: name, avatar: 'owl' }, ack),
      );
      if (!j.ok) throw new Error('join failed');
      ids.set(s, j.data.playerId);
    }
    const all = [a, b, c, d];
    const clueStates = await Promise.all([
      ...all.map((s) => waitForState(s, (st) => st.phase === 'CLUE_SUBMISSION')),
      emitWithAck<void>((ack) => a.emit('room:start_game', ack)),
    ]);
    const tellerIdx = (clueStates.slice(0, 4) as SanitizedGameState[]).findIndex((st) => st.isStoryteller);
    const teller = all[tellerIdx]!;
    const tellerState = clueStates[tellerIdx] as SanitizedGameState;
    const inSubmission = all.map((s) => waitForState(s, (st) => st.phase === 'CARD_SUBMISSION'));
    await emitWithAck<void>((ack) =>
      teller.emit('game:submit_clue', { cardId: tellerState.myHand[0]!, clue: 'Quiet tide' }, ack),
    );
    await Promise.all(inSubmission);

    const leaver = all.find((s) => s !== teller)!;
    const stayer = all.find((s) => s !== teller && s !== leaver)!;
    const replayed = waitForState(stayer, (st) => st.phase === 'CLUE_SUBMISSION' && st.players.length === 3);
    await emitWithAck<void>((ack) => leaver.emit('room:leave', ack));
    const st = await replayed;
    expect(st.storytellerId).toBe(ids.get(teller));
    // Dropping to 3 players tops hands up to the 3-player hand size (7).
    expect(st.myHand).toHaveLength(7);
  });

  it('only trusts a server-verified account and never forwards a client-claimed user id', async () => {
    const signedIn = await open({ auth: { accessToken: VALID_JWT } });
    const forged = await open({ auth: { userId: '22222222-2222-4222-8222-222222222222', accessToken: 'forged' } });
    const guest = await open();
    const created = await emitWithAck<SessionJoinResult>((ack) =>
      signedIn.emit('room:create', { playerName: 'Real', avatar: 'fox', settings: { maxRounds: 1 } }, ack),
    );
    if (!created.ok) throw new Error('create failed');
    const ids: string[] = [created.data.playerId];
    for (const [s, name] of [[forged, 'Forger'], [guest, 'Guest']] as const) {
      const j = await emitWithAck<SessionJoinResult>((ack) =>
        s.emit('room:join', { roomCode: created.data.roomCode, playerName: name, avatar: 'owl' }, ack),
      );
      if (!j.ok) throw new Error('join failed');
      ids.push(j.data.playerId);
    }

    const all = [signedIn, forged, guest];
    const clueRes = await Promise.all([
      ...all.map((s) => waitForState(s, (st) => st.phase === 'CLUE_SUBMISSION')),
      emitWithAck<void>((ack) => signedIn.emit('room:start_game', ack)),
    ]);
    const states = clueRes.slice(0, 3) as SanitizedGameState[];
    const tellerIdx = states.findIndex((st) => st.isStoryteller);
    const nonT = [0, 1, 2].filter((i) => i !== tellerIdx);

    const subPs = nonT.map((i) => waitForState(all[i]!, (st) => st.phase === 'CARD_SUBMISSION'));
    await emitWithAck<void>((ack) =>
      all[tellerIdx]!.emit(
        'game:submit_clue',
        { cardId: states[tellerIdx]!.myHand[0]!, clue: 'Verified seat' },
        ack,
      ),
    );
    const subStates = await Promise.all(subPs);

    const revealP = waitForState(signedIn, (st) => st.phase === 'CARD_REVEAL');
    const votePs = nonT.map((i) => waitForState(all[i]!, (st) => st.phase === 'VOTING'));
    for (let k = 0; k < nonT.length; k += 1) {
      await emitWithAck<void>((ack) =>
        all[nonT[k]!]!.emit('game:submit_cards', { cardIds: subStates[k]!.myHand.slice(0, 2) }, ack),
      );
    }
    await revealP;
    await clock.advance(50);
    const voteStates = await Promise.all(votePs);

    const roundResP = waitForState(signedIn, (st) => st.phase === 'ROUND_RESULTS');
    for (let k = 0; k < nonT.length; k += 1) {
      const choice = voteStates[k]!.revealedSubmissions.find(
        (s) => !voteStates[k]!.mySubmittedCardIds.includes(s.cardId),
      )!;
      await emitWithAck<void>((ack) =>
        all[nonT[k]!]!.emit('game:cast_vote', { submissionId: choice.submissionId }, ack),
      );
    }
    await roundResP;

    const endP = waitForState(signedIn, (st) => st.phase === 'GAME_RESULTS');
    await emitWithAck<void>((ack) => signedIn.emit('game:next_round', ack));
    await endP;

    expect(persisted).toHaveLength(1);
    expect(persisted[0]!.userIdsByPlayerId.get(ids[0]!)).toBe('11111111-1111-4111-8111-111111111111');
    expect(persisted[0]!.userIdsByPlayerId.get(ids[1]!)).toBeUndefined();
    expect(persisted[0]!.userIdsByPlayerId.get(ids[2]!)).toBeUndefined();
  });

  it('allows watchers to join mid-game without hand/count/persistence, supports lobby switching, enforces cap, and closes room when last player leaves', async () => {
    const VIEW_KEY = 'secret-view-key-spectator-test';
    const localClock = new ManualClock();
    const localPersisted: PersistCompletedGameInput[] = [];
    const localSockets: ClientSocket[] = [];
    const localServer = createServer({
      clock: localClock,
      config: {
        port: 0,
        cardRevealDelayMs: 50,
        reconnectGraceMs: 2_000,
        hostGraceMs: 100,
        viewKey: VIEW_KEY,
        bots: { ai: { enabled: false, anthropicApiKey: undefined, geminiApiKey: undefined } },
      },
      verifyAccessToken: async (token) =>
        token === 'watcher-jwt'
          ? '44444444-4444-4444-8444-444444444444'
          : token === VALID_JWT
            ? '11111111-1111-4111-8111-111111111111'
            : undefined,
      persistence: {
        isEnabled: () => true,
        persistCompletedGame: async (input) => {
          localPersisted.push(input);
        },
      },
    });
    const started = await localServer.start(0);
    const openLocal = async (auth?: Record<string, unknown>) => {
      const s = await connectClient(started.url, auth ? { auth } : {});
      localSockets.push(s);
      return s;
    };

    try {
      const p1 = await openLocal({ accessToken: VALID_JWT });
      const p2 = await openLocal();
      const p3 = await openLocal();

      const created = await emitWithAck<SessionJoinResult>((ack) =>
        p1.emit(
          'room:create',
          {
            playerName: 'Alice',
            avatar: 'fox',
            settings: { maxPlayers: 3, allowLateJoin: false, maxRounds: 1, visibility: 'public' },
          },
          ack,
        ),
      );
      expect(created.ok).toBe(true);
      if (!created.ok) return;
      const code = created.data.roomCode;

      // Host alone cannot switch to watching.
      const hostAloneWatch = await emitWithAck<void>((ack) =>
        p1.emit('room:set_watcher', { isWatcher: true }, ack),
      );
      expect(hostAloneWatch.ok).toBe(false);
      if (!hostAloneWatch.ok) expect(hostAloneWatch.code).toBe('HOST_CANNOT_WATCH');

      await emitWithAck<SessionJoinResult>((ack) =>
        p2.emit('room:join', { roomCode: code, playerName: 'Bob', avatar: 'owl' }, ack),
      );
      await emitWithAck<SessionJoinResult>((ack) =>
        p3.emit('room:join', { roomCode: code, playerName: 'Cara', avatar: 'cat' }, ack),
      );

      // Seated non-host switches to watching and back in lobby.
      const p2Watches = waitForState(p2, (st) => isWatcher(st.players.find((p) => p.id === st.myPlayerId)));
      const sw1 = await emitWithAck<void>((ack) =>
        p2.emit('room:set_watcher', { isWatcher: true }, ack),
      );
      expect(sw1.ok).toBe(true);
      const stWatching = await p2Watches;
      expect(stWatching.phase).toBe('WAITING_FOR_PLAYERS');

      // Host switches to watching -> host transfers to Cara (p3).
      const p3BecomesHost = waitForState(p3, (st) => st.isHost);
      const hostSwitch = await emitWithAck<void>((ack) =>
        p1.emit('room:set_watcher', { isWatcher: true }, ack),
      );
      expect(hostSwitch.ok).toBe(true);
      await p3BecomesHost;

      // Both take their seats back -> LOBBY restored (p3 remains host).
      await emitWithAck<void>((ack) => p1.emit('room:set_watcher', { isWatcher: false }, ack));
      const lobbyBack = waitForState(p3, (st) => st.phase === 'LOBBY');
      await emitWithAck<void>((ack) => p2.emit('room:set_watcher', { isWatcher: false }, ack));
      await lobbyBack;

      // Start game with 3/3 seated and allowLateJoin=false.
      const all = [p1, p2, p3];
      const clueRes = await Promise.all([
        ...all.map((s) => waitForState(s, (st) => st.phase === 'CLUE_SUBMISSION')),
        emitWithAck<void>((ack) => p3.emit('room:start_game', ack)),
      ]);
      const states = clueRes.slice(0, 3) as SanitizedGameState[];
      const tellerIdx = states.findIndex((st) => st.isStoryteller);
      const nonT = [0, 1, 2].filter((i) => i !== tellerIdx);

      // Watcher joins mid-game with signed-in JWT despite full table + allowLateJoin=false.
      const watcher = await openLocal({ accessToken: 'watcher-jwt' });
      const wJoin = await emitWithAck<SessionJoinResult>((ack) =>
        watcher.emit(
          'room:join',
          { roomCode: code, playerName: 'Spectra', avatar: 'moon', asSpectator: true },
          ack,
        ),
      );
      expect(wJoin.ok).toBe(true);
      if (!wJoin.ok) return;
      expect(wJoin.data.state.myHand).toEqual([]);
      expect(wJoin.data.state.storytellerCardId).toBeNull();
      expect(isWatcher(wJoin.data.state.players.find((p) => p.id === wJoin.data.playerId))).toBe(true);

      // Mid-game lobby switch is rejected.
      const midSwitch = await emitWithAck<void>((ack) =>
        watcher.emit('room:set_watcher', { isWatcher: false }, ack),
      );
      expect(midSwitch.ok).toBe(false);
      if (!midSwitch.ok) expect(midSwitch.code).toBe('INVALID_PHASE');

      // Public room list reports players and watchers separately.
      const listRes = await emitWithAck<PublicRoomSummary[]>((ack) =>
        watcher.emit('room:list_public', ack),
      );
      expect(listRes.ok).toBe(true);
      if (listRes.ok) {
        const entry = listRes.data.find((r) => r.roomCode === code);
        expect(entry?.playerCount).toBe(3);
        expect(entry?.watcherCount).toBe(1);
      }

      // Watcher with view key still gets storytellerCardId; normal watcher does not.
      const keyWatcher = await openLocal({ k: VIEW_KEY });
      const kwJoin = await emitWithAck<SessionJoinResult>((ack) =>
        keyWatcher.emit(
          'room:join',
          { roomCode: code, playerName: 'KeyWatch', avatar: 'star', asSpectator: true },
          ack,
        ),
      );
      expect(kwJoin.ok).toBe(true);

      const tellerCardId = states[tellerIdx]!.myHand[0]!;
      const watcherSubP = waitForState(watcher, (st) => st.phase === 'CARD_SUBMISSION');
      const keySubP = waitForState(keyWatcher, (st) => st.phase === 'CARD_SUBMISSION');
      const subPs = nonT.map((i) => waitForState(all[i]!, (st) => st.phase === 'CARD_SUBMISSION'));
      await emitWithAck<void>((ack) =>
        all[tellerIdx]!.emit('game:submit_clue', { cardId: tellerCardId, clue: 'Lantern glow' }, ack),
      );
      const [watcherSub, keySub, ...subStates] = await Promise.all([watcherSubP, keySubP, ...subPs]);
      expect(watcherSub.storytellerCardId).toBeNull();
      expect(watcherSub.myHand).toEqual([]);
      expect(watcherSub.revealedSubmissions).toEqual([]);
      expect(keySub.storytellerCardId).toBe(tellerCardId);

      // Finish the 1-round game and verify watcher is excluded from persistence.
      const revealP = waitForState(p3, (st) => st.phase === 'CARD_REVEAL');
      const votePs = nonT.map((i) => waitForState(all[i]!, (st) => st.phase === 'VOTING'));
      for (let k = 0; k < nonT.length; k += 1) {
        await emitWithAck<void>((ack) =>
          all[nonT[k]!]!.emit('game:submit_cards', { cardIds: subStates[k]!.myHand.slice(0, 2) }, ack),
        );
      }
      await revealP;
      await localClock.advance(50);
      const voteStates = await Promise.all(votePs);

      const roundResP = waitForState(p3, (st) => st.phase === 'ROUND_RESULTS');
      for (let k = 0; k < nonT.length; k += 1) {
        const choice = voteStates[k]!.revealedSubmissions.find(
          (s) => !voteStates[k]!.mySubmittedCardIds.includes(s.cardId),
        )!;
        await emitWithAck<void>((ack) =>
          all[nonT[k]!]!.emit('game:cast_vote', { submissionId: choice.submissionId }, ack),
        );
      }
      await roundResP;

      const endP = waitForState(p3, (st) => st.phase === 'GAME_RESULTS');
      await emitWithAck<void>((ack) => p3.emit('game:next_round', ack));
      await endP;

      expect(localPersisted).toHaveLength(1);
      const persistedSeated = localPersisted[0]!.state.players.filter(isSeated);
      expect(persistedSeated).toHaveLength(3);
      expect(localPersisted[0]!.userIdsByPlayerId.has(wJoin.data.playerId)).toBe(false);

      // Fill watcher cap to MAX_SPECTATORS and reject overflow with SPECTATORS_FULL.
      // Currently 2 watchers (watcher + keyWatcher).
      const extraWatchers: ClientSocket[] = [];
      for (let i = 3; i <= MAX_SPECTATORS; i += 1) {
        const ws = await openLocal();
        extraWatchers.push(ws);
        const r = await emitWithAck<SessionJoinResult>((ack) =>
          ws.emit(
            'room:join',
            { roomCode: code, playerName: `W${i}`, avatar: 'fox', asSpectator: true },
            ack,
          ),
        );
        expect(r.ok).toBe(true);
      }
      const overflowSocket = await openLocal();
      const overflow = await emitWithAck<SessionJoinResult>((ack) =>
        overflowSocket.emit(
          'room:join',
          { roomCode: code, playerName: 'Overflow', avatar: 'fox', asSpectator: true },
          ack,
        ),
      );
      expect(overflow.ok).toBe(false);
      if (!overflow.ok) expect(overflow.code).toBe('SPECTATORS_FULL');

      // When all seated human players leave, watchers do not keep the room alive and receive ROOM_EXPIRED.
      const closedNotice = new Promise<{ code?: string; message: string }>((resolve) => {
        watcher.once('room:error', resolve);
      });
      await emitWithAck<void>((ack) => p1.emit('room:leave', ack));
      await emitWithAck<void>((ack) => p2.emit('room:leave', ack));
      await emitWithAck<void>((ack) => p3.emit('room:leave', ack));
      const err = await closedNotice;
      expect(err.code).toBe('ROOM_EXPIRED');
      expect(localServer.roomManager.getActiveRoomCount()).toBe(0);
    } finally {
      for (const s of localSockets) {
        if (s.connected) s.disconnect();
      }
      await localServer.stop();
    }
  });

  it('reattaches a watcher via reconnectToken and prunes expired disconnected watchers mid-game without disrupting the round', async () => {
    const localClock = new ManualClock();
    const localSockets: ClientSocket[] = [];
    const localServer = createServer({
      clock: localClock,
      config: {
        port: 0,
        cardRevealDelayMs: 50,
        reconnectGraceMs: 500,
        hostGraceMs: 100,
        bots: { ai: { enabled: false, anthropicApiKey: undefined, geminiApiKey: undefined } },
      },
    });
    const started = await localServer.start(0);
    const openLocal = async () => {
      const s = await connectClient(started.url);
      localSockets.push(s);
      return s;
    };

    try {
      const host = await openLocal();
      const created = await emitWithAck<SessionJoinResult>((ack) =>
        host.emit('room:create', { playerName: 'Host', avatar: 'fox' }, ack),
      );
      if (!created.ok) throw new Error('create failed');
      const code = created.data.roomCode;

      await emitWithAck<void>((ack) => host.emit('host:add_bot', ack));
      await emitWithAck<void>((ack) => host.emit('host:add_bot', ack));
      const clueP = waitForState(host, (st) => st.phase === 'CLUE_SUBMISSION');
      await emitWithAck<void>((ack) => host.emit('room:start_game', ack));
      await clueP;

      const w1 = await openLocal();
      const wJoin = await emitWithAck<SessionJoinResult>((ack) =>
        w1.emit('room:join', { roomCode: code, playerName: 'Watch1', avatar: 'owl', asSpectator: true }, ack),
      );
      expect(wJoin.ok).toBe(true);
      if (!wJoin.ok) return;

      // Disconnect watcher and reconnect within grace period using reconnectToken.
      await disconnectAndWait(w1, localServer.io);
      const w1Re = await openLocal();
      const reJoin = await emitWithAck<SessionJoinResult>((ack) =>
        w1Re.emit(
          'room:join',
          {
            roomCode: code,
            playerName: 'Watch1',
            avatar: 'owl',
            reconnectToken: wJoin.data.reconnectToken,
          },
          ack,
        ),
      );
      expect(reJoin.ok).toBe(true);
      if (!reJoin.ok) return;
      expect(reJoin.data.playerId).toBe(wJoin.data.playerId);
      expect(isWatcher(reJoin.data.state.players.find((p) => p.id === reJoin.data.playerId))).toBe(true);

      // Disconnect again and let grace period expire mid-game -> pruned cleanly without aborting round.
      const hostSeesPruned = waitForState(
        host,
        (st) => !st.players.some((p) => p.id === wJoin.data.playerId),
      );
      await disconnectAndWait(w1Re, localServer.io);
      await localClock.advance(600);
      const stateAfterPrune = await hostSeesPruned;
      expect(stateAfterPrune.phase).toBe('CLUE_SUBMISSION');
      expect(stateAfterPrune.roundNumber).toBe(1);
    } finally {
      for (const s of localSockets) {
        if (s.connected) s.disconnect();
      }
      await localServer.stop();
    }
  });

  describe('Dev account', () => {
    const DEV_USER_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const REGULAR_USER_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    const DEV_JWT = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJkZXYifQ.dev_signature';
    const REGULAR_JWT = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJyZWd1bGFyIn0.regular_signature';
    const BAD_JWT = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJiYWQifQ.bad_signature';
    const VIEW_KEY = 'secret-view-key';

    async function createDevServer(persistedGames: PersistCompletedGameInput[] = []) {
      const localClock = new ManualClock();
      const persistence: GamePersistence = {
        isEnabled: () => true,
        persistCompletedGame: async (input) => {
          persistedGames.push(input);
        },
      };
      const localServer = createServer({
        clock: localClock,
        persistence,
        config: {
          port: 0,
          cardRevealDelayMs: 50,
          reconnectGraceMs: 30_000,
          hostGraceMs: 100,
          viewKey: VIEW_KEY,
          devUserIds: new Set([DEV_USER_ID]),
          bots: { ai: { enabled: false, anthropicApiKey: undefined, geminiApiKey: undefined } },
        },
        verifyAccessToken: async (token) => {
          if (token === DEV_JWT) return DEV_USER_ID;
          if (token === REGULAR_JWT) return REGULAR_USER_ID;
          return undefined;
        },
        premium: {
          isEnabled: () => false,
          isPremium: async () => false,
          startCheckout: async () => '',
          confirmTransaction: async () => undefined,
          confirmPending: async () => null,
        },
      });
      const started = await localServer.start(0);
      return { localServer, localClock, url: started.url };
    }

    it('grants isDev and storytellerCardId only to dev, keeps VIEW_KEY separate, and blocks non-dev actions', async () => {
      const { localServer, url } = await createDevServer();
      const sockets: ClientSocket[] = [];
      const openLocal = async (auth?: { accessToken?: string; k?: string }) => {
        const s = await connectClient(url, auth ? { auth } : {});
        sockets.push(s);
        return s;
      };

      try {
        const host = await openLocal({ accessToken: REGULAR_JWT });
        const dev = await openLocal({ accessToken: DEV_JWT });
        const viewKeyPlayer = await openLocal({ k: VIEW_KEY });

        const created = await emitWithAck<SessionJoinResult>((ack) =>
          host.emit('room:create', { playerName: 'Host', avatar: 'fox' }, ack),
        );
        expect(created.ok).toBe(true);
        if (!created.ok) return;
        expect(created.data.state.isDev).toBe(false);

        const devJoin = await emitWithAck<SessionJoinResult>((ack) =>
          dev.emit('room:join', { roomCode: created.data.roomCode, playerName: 'Dev', avatar: 'owl' }, ack),
        );
        const keyJoin = await emitWithAck<SessionJoinResult>((ack) =>
          viewKeyPlayer.emit(
            'room:join',
            { roomCode: created.data.roomCode, playerName: 'Keyed', avatar: 'cat' },
            ack,
          ),
        );
        expect(devJoin.ok && keyJoin.ok).toBe(true);
        if (!devJoin.ok || !keyJoin.ok) return;

        expect(devJoin.data.state.isDev).toBe(true);
        expect(keyJoin.data.state.isDev).toBe(false);
        expect(devJoin.data.state.players.every((p) => !('isDev' in p))).toBe(true);

        // Non-dev (regular user and VIEW_KEY holder) are rejected with NOT_DEV.
        for (const nonDev of [host, viewKeyPlayer]) {
          const denied = await emitWithAck<void>((ack) =>
            nonDev.emit('dev:action', { type: 'take_host' }, ack),
          );
          expect(denied.ok).toBe(false);
          if (!denied.ok) expect(denied.code).toBe('NOT_DEV');
        }

        // Start game and submit clue: both dev and VIEW_KEY holder see storytellerCardId, regular player does not.
        const clueStates = Promise.all([
          waitForState(host, (st) => st.phase === 'CLUE_SUBMISSION'),
          waitForState(dev, (st) => st.phase === 'CLUE_SUBMISSION'),
          waitForState(viewKeyPlayer, (st) => st.phase === 'CLUE_SUBMISSION'),
        ]);
        await emitWithAck<void>((ack) => host.emit('room:start_game', ack));
        const [hostClue, devClue, keyClue] = await clueStates;

        const byId = new Map([
          [created.data.playerId, { socket: host, state: hostClue }],
          [devJoin.data.playerId, { socket: dev, state: devClue }],
          [keyJoin.data.playerId, { socket: viewKeyPlayer, state: keyClue }],
        ]);
        const teller = byId.get(hostClue.storytellerId!)!;
        const tellerCard = teller.state.myHand[0]!;

        const subStates = Promise.all([
          waitForState(host, (st) => st.phase === 'CARD_SUBMISSION'),
          waitForState(dev, (st) => st.phase === 'CARD_SUBMISSION'),
          waitForState(viewKeyPlayer, (st) => st.phase === 'CARD_SUBMISSION'),
        ]);
        const clueRes = await emitWithAck<void>((ack) =>
          teller.socket.emit('game:submit_clue', { cardId: tellerCard, clue: 'Velvet lantern' }, ack),
        );
        expect(clueRes.ok).toBe(true);
        const [hostSub, devSub, keySub] = await subStates;

        expect(hostSub.isDev).toBe(false);
        expect(hostSub.storytellerCardId).toBeNull();
        expect(devSub.isDev).toBe(true);
        expect(devSub.storytellerCardId).toBe(tellerCard);
        expect(keySub.isDev).toBe(false);
        expect(keySub.storytellerCardId).toBe(tellerCard);
      } finally {
        for (const s of sockets) {
          if (s.connected) s.disconnect();
        }
        await localServer.stop();
      }
    });

    it('supports take_host, skip_phase across every phase, and end_game without persisting stats', async () => {
      const persisted: PersistCompletedGameInput[] = [];
      const { localServer, url } = await createDevServer(persisted);
      const sockets: ClientSocket[] = [];
      const openLocal = async (auth?: { accessToken?: string }) => {
        const s = await connectClient(url, auth ? { auth } : {});
        sockets.push(s);
        return s;
      };

      try {
        const host = await openLocal({ accessToken: REGULAR_JWT });
        const dev = await openLocal({ accessToken: DEV_JWT });
        const p3 = await openLocal();

        const created = await emitWithAck<SessionJoinResult>((ack) =>
          host.emit('room:create', { playerName: 'Host', avatar: 'fox' }, ack),
        );
        if (!created.ok) throw new Error('create failed');
        const code = created.data.roomCode;

        const devJoin = await emitWithAck<SessionJoinResult>((ack) =>
          dev.emit('room:join', { roomCode: code, playerName: 'Dev', avatar: 'owl' }, ack),
        );
        const p3Join = await emitWithAck<SessionJoinResult>((ack) =>
          p3.emit('room:join', { roomCode: code, playerName: 'P3', avatar: 'cat' }, ack),
        );
        if (!devJoin.ok || !p3Join.ok) throw new Error('join failed');

        // skip_phase and end_game reject in LOBBY.
        const skipInLobby = await emitWithAck<void>((ack) =>
          dev.emit('dev:action', { type: 'skip_phase' }, ack),
        );
        expect(skipInLobby.ok).toBe(false);
        if (!skipInLobby.ok) expect(skipInLobby.code).toBe('INVALID_PHASE');

        const endInLobby = await emitWithAck<void>((ack) =>
          dev.emit('dev:action', { type: 'end_game' }, ack),
        );
        expect(endInLobby.ok).toBe(false);
        if (!endInLobby.ok) expect(endInLobby.code).toBe('INVALID_PHASE');

        // take_host transfers host to dev and broadcasts to everyone.
        const hostSeesTransfer = waitForState(host, (st) => !st.isHost);
        const devSeesTransfer = waitForState(dev, (st) => st.isHost);
        const takeHostRes = await emitWithAck<void>((ack) =>
          dev.emit('dev:action', { type: 'take_host' }, ack),
        );
        expect(takeHostRes.ok).toBe(true);
        await Promise.all([hostSeesTransfer, devSeesTransfer]);

        // Start game as dev (now host), then step through every phase via skip_phase.
        const pClue = waitForState(host, (st) => st.phase === 'CLUE_SUBMISSION');
        expect((await emitWithAck<void>((ack) => dev.emit('room:start_game', ack))).ok).toBe(true);
        await pClue;

        for (const expectedPhase of [
          'CARD_SUBMISSION',
          'CARD_REVEAL',
          'VOTING',
          'ROUND_RESULTS',
          'CLUE_SUBMISSION',
        ] as const) {
          const nextStateP = waitForState(host, (st) => st.phase === expectedPhase);
          const skipRes = await emitWithAck<void>((ack) =>
            dev.emit('dev:action', { type: 'skip_phase' }, ack),
          );
          expect(skipRes.ok).toBe(true);
          const nextState = await nextStateP;
          expect(nextState.phase).toBe(expectedPhase);
        }

        // end_game jumps straight to GAME_RESULTS with MANUAL reason and does not persist to stats.
        const resultsP = waitForState(host, (st) => st.phase === 'GAME_RESULTS');
        const endRes = await emitWithAck<void>((ack) =>
          dev.emit('dev:action', { type: 'end_game' }, ack),
        );
        expect(endRes.ok).toBe(true);
        const results = await resultsP;
        expect(results.gameEndReason).toBe('MANUAL');

        await localServer.roomManager.drainPersistence();
        expect(persisted).toHaveLength(0);
      } finally {
        for (const s of sockets) {
          if (s.connected) s.disconnect();
        }
        await localServer.stop();
      }
    });

    it('lets dev kick players in lobby and mid-game without being host, while forbidding self-kick', async () => {
      const { localServer, url } = await createDevServer();
      const sockets: ClientSocket[] = [];
      const openLocal = async (auth?: { accessToken?: string }) => {
        const s = await connectClient(url, auth ? { auth } : {});
        sockets.push(s);
        return s;
      };

      try {
        const host = await openLocal({ accessToken: REGULAR_JWT });
        const dev = await openLocal({ accessToken: DEV_JWT });
        const p3 = await openLocal();
        const p4 = await openLocal();
        const p5 = await openLocal();

        const created = await emitWithAck<SessionJoinResult>((ack) =>
          host.emit('room:create', { playerName: 'Host', avatar: 'fox' }, ack),
        );
        if (!created.ok) throw new Error('create failed');
        const code = created.data.roomCode;

        const devJoin = await emitWithAck<SessionJoinResult>((ack) =>
          dev.emit('room:join', { roomCode: code, playerName: 'Dev', avatar: 'owl' }, ack),
        );
        const p3Join = await emitWithAck<SessionJoinResult>((ack) =>
          p3.emit('room:join', { roomCode: code, playerName: 'P3', avatar: 'cat' }, ack),
        );
        const p4Join = await emitWithAck<SessionJoinResult>((ack) =>
          p4.emit('room:join', { roomCode: code, playerName: 'P4', avatar: 'moon' }, ack),
        );
        const p5Join = await emitWithAck<SessionJoinResult>((ack) =>
          p5.emit('room:join', { roomCode: code, playerName: 'P5', avatar: 'star' }, ack),
        );
        if (!devJoin.ok || !p3Join.ok || !p4Join.ok || !p5Join.ok) throw new Error('join failed');

        // Self-kick is rejected.
        const selfKick = await emitWithAck<void>((ack) =>
          dev.emit('dev:action', { type: 'kick', targetPlayerId: devJoin.data.playerId }, ack),
        );
        expect(selfKick.ok).toBe(false);
        if (!selfKick.ok) expect(selfKick.code).toBe('CANNOT_KICK_SELF');

        // Lobby kick (dev is NOT host): p5 receives room:kicked.
        const p5Kicked = new Promise<{ roomId: string; reason: string }>((resolve) => {
          p5.once('room:kicked', resolve);
        });
        const hostSeesLobbyKick = waitForState(
          host,
          (st) => !st.players.some((p) => p.id === p5Join.data.playerId),
        );
        const lobbyKickRes = await emitWithAck<void>((ack) =>
          dev.emit('dev:action', { type: 'kick', targetPlayerId: p5Join.data.playerId }, ack),
        );
        expect(lobbyKickRes.ok).toBe(true);
        expect((await p5Kicked).roomId).toBe(created.data.roomId);
        await hostSeesLobbyKick;

        // Start game with 4 players (host, dev, p3, p4), then dev kicks p4 mid-game.
        const clueP = waitForState(dev, (st) => st.phase === 'CLUE_SUBMISSION');
        expect((await emitWithAck<void>((ack) => host.emit('room:start_game', ack))).ok).toBe(true);
        await clueP;

        const p4Kicked = new Promise<{ roomId: string; reason: string }>((resolve) => {
          p4.once('room:kicked', resolve);
        });
        const devSeesMidGameKick = waitForState(
          dev,
          (st) => !st.players.some((p) => p.id === p4Join.data.playerId),
        );
        const midKickRes = await emitWithAck<void>((ack) =>
          dev.emit('dev:action', { type: 'kick', targetPlayerId: p4Join.data.playerId }, ack),
        );
        expect(midKickRes.ok).toBe(true);
        expect((await p4Kicked).roomId).toBe(created.data.roomId);
        const afterMidKick = await devSeesMidGameKick;
        expect(afterMidKick.players).toHaveLength(3);
        expect(afterMidKick.phase).toBe('CLUE_SUBMISSION');
      } finally {
        for (const s of sockets) {
          if (s.connected) s.disconnect();
        }
        await localServer.stop();
      }
    });

    it('protects /api/dev/rooms and /api/dev/rooms/:roomId/close with 401/403 and lists/closes all rooms', async () => {
      const { localServer, url } = await createDevServer();
      const sockets: ClientSocket[] = [];
      const openLocal = async () => {
        const s = await connectClient(url);
        sockets.push(s);
        return s;
      };

      try {
        const p1 = await openLocal();
        const p2 = await openLocal();
        const p3 = await openLocal();

        const pub = await emitWithAck<SessionJoinResult>((ack) =>
          p1.emit(
            'room:create',
            {
              playerName: 'Alice',
              avatar: 'fox',
              settings: { roomName: 'Public Salon', visibility: 'public' },
            },
            ack,
          ),
        );
        const priv = await emitWithAck<SessionJoinResult>((ack) =>
          p2.emit(
            'room:create',
            {
              playerName: 'Bob',
              avatar: 'owl',
              settings: { roomName: 'Private Vault', visibility: 'private' },
            },
            ack,
          ),
        );
        if (!pub.ok || !priv.ok) throw new Error('create failed');
        await emitWithAck<SessionJoinResult>((ack) =>
          p3.emit('room:join', { roomCode: priv.data.roomCode, playerName: 'Cara', avatar: 'cat' }, ack),
        );

        // Auth checks on GET /api/dev/rooms.
        expect((await fetch(`${url}/api/dev/rooms`)).status).toBe(401);
        expect(
          (await fetch(`${url}/api/dev/rooms`, { headers: { Authorization: `Bearer ${BAD_JWT}` } }))
            .status,
        ).toBe(401);
        expect(
          (
            await fetch(`${url}/api/dev/rooms`, {
              headers: { Authorization: `Bearer ${REGULAR_JWT}` },
            })
          ).status,
        ).toBe(403);

        const roomsRes = await fetch(`${url}/api/dev/rooms`, {
          headers: { Authorization: `Bearer ${DEV_JWT}` },
        });
        expect(roomsRes.status).toBe(200);
        const rooms = (await roomsRes.json()) as DevRoomSummary[];
        expect(rooms).toHaveLength(2);

        const privSummary = rooms.find((r) => r.roomId === priv.data.roomId);
        expect(privSummary).toMatchObject({
          roomId: priv.data.roomId,
          roomCode: priv.data.roomCode,
          roomName: 'Private Vault',
          visibility: 'private',
          hostName: 'Bob',
          playerCount: 2,
          playerNames: ['Bob', 'Cara'],
        });

        // Auth checks on POST /api/dev/rooms/:roomId/close.
        expect(
          (await fetch(`${url}/api/dev/rooms/${priv.data.roomId}/close`, { method: 'POST' })).status,
        ).toBe(401);
        expect(
          (
            await fetch(`${url}/api/dev/rooms/${priv.data.roomId}/close`, {
              method: 'POST',
              headers: { Authorization: `Bearer ${REGULAR_JWT}` },
            })
          ).status,
        ).toBe(403);
        expect(
          (
            await fetch(`${url}/api/dev/rooms/nonexistent/close`, {
              method: 'POST',
              headers: { Authorization: `Bearer ${DEV_JWT}` },
            })
          ).status,
        ).toBe(404);

        // Close private room -> sockets receive a ROOM_GONE error and room is deleted.
        const p2Gone = new Promise<{ code?: string; message: string }>((resolve) => {
          p2.once('room:error', resolve);
        });
        const p3Gone = new Promise<{ code?: string; message: string }>((resolve) => {
          p3.once('room:error', resolve);
        });
        const closeRes = await fetch(`${url}/api/dev/rooms/${priv.data.roomId}/close`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${DEV_JWT}` },
        });
        expect(closeRes.status).toBe(200);

        const [err2, err3] = await Promise.all([p2Gone, p3Gone]);
        expect(isRoomGoneCode(err2.code)).toBe(true);
        expect(isRoomGoneCode(err3.code)).toBe(true);

        const remaining = (await (
          await fetch(`${url}/api/dev/rooms`, { headers: { Authorization: `Bearer ${DEV_JWT}` } })
        ).json()) as DevRoomSummary[];
        expect(remaining.map((r) => r.roomId)).toEqual([pub.data.roomId]);
      } finally {
        for (const s of sockets) {
          if (s.connected) s.disconnect();
        }
        await localServer.stop();
      }
    });
  });
});
