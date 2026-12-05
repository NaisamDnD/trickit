import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { io as ioClient, type Socket } from 'socket.io-client';
import {
  AVATAR_PRESETS,
  type AckResponse,
  type ClientToServerEvents,
  type PublicRoomSummary,
  type SanitizedGameState,
  type ServerToClientEvents,
  type SessionJoinResult,
} from '@lick-it/shared';
import { createServer, type ServerInstance } from './app.js';
import type { BotAnthropicClient } from './bot-brain.js';
import type { CardDescriptionsCatalog } from './cards.js';
import type { GamePersistence, PersistCompletedGameInput } from './supabase.js';

type ClientSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

function connectClient(url: string): Promise<ClientSocket> {
  return new Promise((resolve, reject) => {
    const socket: ClientSocket = ioClient(url, {
      transports: ['websocket'],
      forceNew: true,
      reconnection: false,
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

function waitForState(
  socket: ClientSocket,
  predicate: (state: SanitizedGameState) => boolean,
  timeoutMs = 5000,
): Promise<SanitizedGameState> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off('game:state', handler);
      reject(new Error(`Timed out waiting for matching game:state after ${timeoutMs}ms`));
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

function emitWithAck<T>(
  emitFn: (ack: (res: AckResponse<T>) => void) => void,
): Promise<AckResponse<T>> {
  return new Promise((resolve) => {
    emitFn((res) => resolve(res));
  });
}

describe('LICK IT Multiplayer Server Integration', () => {
  let server: ServerInstance;
  let baseUrl: string;
  const openSockets: ClientSocket[] = [];

  const trackSocket = async (): Promise<ClientSocket> => {
    const s = await connectClient(baseUrl);
    openSockets.push(s);
    return s;
  };

  beforeEach(async () => {
    server = createServer({
      config: {
        port: 0,
        cardRevealDelayMs: 50,
        reconnectGraceMs: 30_000,
        hostGraceMs: 100,
        turnAfkTimeoutMs: 60_000,
        opsAdminToken: 'test-ops-secret',
        supabaseUrl: undefined,
        supabaseServiceRoleKey: undefined,
        anthropicApiKey: undefined,
        botAiEnabled: false,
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
    expect(health.cardsLoaded).toBe(250);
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
    expect(opsData.cardsLoaded).toBe(250);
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

    // Public listing via REST
    const httpPublicRes = await fetch(`${baseUrl}/api/rooms/public`);
    expect(httpPublicRes.status).toBe(200);
    const httpBody = (await httpPublicRes.json()) as { rooms: PublicRoomSummary[] };
    expect(httpBody.rooms).toHaveLength(1);
    expect(httpBody.rooms[0]?.roomCode).toBe(r1.data.roomCode);
    expect(httpBody.rooms[0]?.roomName).toBe('Public Salon');

    // Public listing via Socket.IO
    const socketPublicRes = await emitWithAck<PublicRoomSummary[]>((ack) =>
      c3.emit('room:list_public', ack),
    );
    expect(socketPublicRes.ok).toBe(true);
    if (!socketPublicRes.ok) return;
    expect(socketPublicRes.data).toHaveLength(1);
    expect(socketPublicRes.data[0]?.roomCode).toBe(r1.data.roomCode);

    // Private room can still be joined directly by code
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

    // Start game
    const clueStatePromises = [p1, p2, p3].map((s) =>
      waitForState(s, (st) => st.phase === 'CLUE_SUBMISSION'),
    );
    const startRes = await emitWithAck<void>((ack) => p1.emit('room:start_game', ack));
    expect(startRes.ok).toBe(true);
    const [st1, st2, st3] = await Promise.all(clueStatePromises);

    // Verify 3-player hand size (7 cards) and strict private hand isolation
    expect(st1!.myHand).toHaveLength(7);
    expect(st2!.myHand).toHaveLength(7);
    expect(st3!.myHand).toHaveLength(7);

    const allDealt = [...st1!.myHand, ...st2!.myHand, ...st3!.myHand];
    expect(new Set(allDealt).size).toBe(21);

    // Ensure no player receives other players' private hands
    expect(st1!.players.every((p) => !('hand' in p))).toBe(true);
    expect(st1!.players.every((p) => p.handCount === 7)).toBe(true);

    // Identify storyteller & non-storytellers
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

    // Non-storyteller cannot submit a clue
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

    // Storyteller submits clue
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

    // Non-storyteller 1 submits 2 cards (3-player rule)
    const ns1Hand = latestState.get(ns1Socket)!.myHand;
    const ns1Cards = [ns1Hand[0]!, ns1Hand[1]!];
    const sub1Res = await emitWithAck<void>((ack) =>
      ns1Socket.emit('game:submit_cards', { cardIds: ns1Cards }, ack),
    );
    expect(sub1Res.ok).toBe(true);

    // Duplicate submission rejected
    const dupSubRes = await emitWithAck<void>((ack) =>
      ns1Socket.emit('game:submit_cards', { cardIds: [ns1Hand[2]!, ns1Hand[3]!] }, ack),
    );
    expect(dupSubRes.ok).toBe(false);
    if (!dupSubRes.ok) {
      expect(dupSubRes.code).toBe('ALREADY_SUBMITTED');
    }

    // Wait for CARD_REVEAL then auto-advance to VOTING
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
    // Owners MUST be hidden during CARD_REVEAL
    for (const sub of revealState.revealedSubmissions) {
      expect(sub.ownerId).toBeUndefined();
      expect(sub.isStoryteller).toBeUndefined();
      expect(sub.voterIds).toBeUndefined();
    }

    const [voteState1] = await Promise.all(votingPromises);
    expect(voteState1!.revealedSubmissions).toHaveLength(5);
    // Owners MUST remain hidden during VOTING
    for (const sub of voteState1!.revealedSubmissions) {
      expect(sub.ownerId).toBeUndefined();
      expect(sub.isStoryteller).toBeUndefined();
      expect(sub.voterIds).toBeUndefined();
    }

    // Locate storyteller's card and ns1's own card in revealedSubmissions
    const storytellerSub = voteState1!.revealedSubmissions.find(
      (s) => s.cardId === storytellerCard,
    )!;
    const ns1OwnSub = voteState1!.revealedSubmissions.find((s) =>
      ns1Cards.includes(s.cardId),
    )!;
    const ns2OwnSub = voteState1!.revealedSubmissions.find((s) =>
      ns2Cards.includes(s.cardId),
    )!;

    // Self-voting MUST be rejected
    const selfVoteRes = await emitWithAck<void>((ack) =>
      ns1Socket.emit('game:cast_vote', { submissionId: ns1OwnSub.submissionId }, ack),
    );
    expect(selfVoteRes.ok).toBe(false);
    if (!selfVoteRes.ok) {
      expect(selfVoteRes.code).toBe('CANNOT_VOTE_OWN_CARD');
    }

    // ns1 votes for storyteller card (+3), ns2 votes for ns1's decoy card (+1 bonus to ns1)
    // Outcome: SOME_GUESSED -> storyteller +3, ns1 +4 (3 + 1 decoy), ns2 +0
    const resultsPromises = [p1, p2, p3].map((s) =>
      waitForState(s, (st) => st.phase === 'ROUND_RESULTS'),
    );

    const v1 = await emitWithAck<void>((ack) =>
      ns1Socket.emit('game:cast_vote', { submissionId: storytellerSub.submissionId }, ack),
    );
    expect(v1.ok).toBe(true);

    // Duplicate vote rejected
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

    // Simulate page refresh / disconnect for Bob
    const p1SeesOffline = waitForState(
      p1,
      (st) => st.players.find((p) => p.id === j2.data.playerId)?.isConnected === false,
    );
    p2.disconnect();
    await p1SeesOffline;

    // Reconnect with persistent reconnectToken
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

    // Duplicate connection superseding: connect another tab with the rotated reconnectToken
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

    // Host can update botDifficulty in lobby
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

    // Add a bot so we can also verify bots are never claimed by name
    const botAdded = waitForState(p1, (st) => st.players.some((p) => p.isBot));
    const addBotRes = await emitWithAck<void>((ack) => p1.emit('host:add_bot', {}, ack));
    expect(addBotRes.ok).toBe(true);
    const stateWithBot = await botAdded;
    const botName = stateWithBot.players.find((p) => p.isBot)!.name;

    const p2CluePromise = waitForState(p2, (st) => st.phase === 'CLUE_SUBMISSION');
    const startRes = await emitWithAck<void>((ack) => p1.emit('room:start_game', ack));
    expect(startRes.ok).toBe(true);
    const p2BeforeDisconnect = await p2CluePromise;
    const savedHand = [...p2BeforeDisconnect.myHand];

    // Bob disconnects mid-game
    const p1SeesBobOffline = waitForState(
      p1,
      (st) => st.players.find((p) => p.id === j2.data.playerId)?.isConnected === false,
    );
    p2.disconnect();
    await p1SeesBobOffline;

    // 1. Unknown name without token still gets GAME_IN_PROGRESS
    const strangerSocket = await trackSocket();
    const strangerJoin = await emitWithAck<SessionJoinResult>((ack) =>
      strangerSocket.emit('room:join', { roomCode, playerName: 'Stranger', avatar: 'moon' }, ack),
    );
    expect(strangerJoin.ok).toBe(false);
    if (!strangerJoin.ok) {
      expect(strangerJoin.code).toBe('GAME_IN_PROGRESS');
    }

    // 2. Connected human's name without token still gets GAME_IN_PROGRESS
    const connectedJoin = await emitWithAck<SessionJoinResult>((ack) =>
      strangerSocket.emit('room:join', { roomCode, playerName: 'alice', avatar: 'moon' }, ack),
    );
    expect(connectedJoin.ok).toBe(false);
    if (!connectedJoin.ok) {
      expect(connectedJoin.code).toBe('GAME_IN_PROGRESS');
    }

    // 3. Bot's name without token still gets GAME_IN_PROGRESS
    const botNameJoin = await emitWithAck<SessionJoinResult>((ack) =>
      strangerSocket.emit('room:join', { roomCode, playerName: botName, avatar: 'moon' }, ack),
    );
    expect(botNameJoin.ok).toBe(false);
    if (!botNameJoin.ok) {
      expect(botNameJoin.code).toBe('GAME_IN_PROGRESS');
    }

    // 4. A disconnected player's name without their token is rejected: names are not credentials
    const impostor = await trackSocket();
    const impostorJoin = await emitWithAck<SessionJoinResult>((ack) =>
      impostor.emit('room:join', { roomCode, playerName: '  bOb  ', avatar: 'dragon' }, ack),
    );
    expect(impostorJoin.ok).toBe(false);
    if (!impostorJoin.ok) {
      expect(impostorJoin.code).toBe('GAME_IN_PROGRESS');
    }

    // 5. The real Bob, with his token, gets his seat and hand back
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

    host.disconnect();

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

    // Updating profile to an avatar already taken by another player resolves to an unused preset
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

    // Reconnecting player keeps their own assigned avatar even if sending 'fox'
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
        const s = await trackSocket();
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

      // Remaining players join simultaneously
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

      // Start game and wait for all N players to reach CLUE_SUBMISSION
      const clueStatePromises = sockets.map((s) =>
        waitForState(s, (st) => st.phase === 'CLUE_SUBMISSION'),
      );
      const startRes = await emitWithAck<void>((ack) =>
        hostSocket.emit('room:start_game', ack),
      );
      expect(startRes.ok).toBe(true);
      const clueStates = await Promise.all(clueStatePromises);

      // Verify card count = 6 per player and strict private hand isolation across all N players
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

      // Storyteller submits clue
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

      // All non-storytellers simultaneously submit 1 card via Promise.all
      const nonStorytellerIds = [...socketsByPlayerId.keys()].filter(
        (id) => id !== storytellerId,
      );
      expect(nonStorytellerIds).toHaveLength(playerCount - 1);

      const submittedCardByPlayer = new Map<string, string>();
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

      const votingStates = await Promise.all(votingPromises);
      const sampleVotingState = votingStates[0]!;

      // Verify revealed count = N and anonymous reveal during VOTING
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

      // Simultaneous voting via Promise.all:
      // - nonStorytellerIds[0] guesses storyteller's card (+3 base)
      // - all remaining (N - 2) non-storytellers vote for nonStorytellerIds[0]'s decoy card (+1 bonus each)
      // Expected outcome: SOME_GUESSED
      //   storyteller: +3
      //   nonStorytellerIds[0]: 3 + (N - 2)
      //   all other non-storytellers: 0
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

describe('LICK IT Server-Driven Bots Integration', () => {
  let server: ServerInstance;
  let baseUrl: string;
  const openSockets: ClientSocket[] = [];
  const persistedGames: PersistCompletedGameInput[] = [];

  const trackSocket = async (): Promise<ClientSocket> => {
    const s = await connectClient(baseUrl);
    openSockets.push(s);
    return s;
  };

  beforeEach(async () => {
    persistedGames.length = 0;
    const mockPersistence: GamePersistence = {
      isEnabled: () => true,
      persistCompletedGame: async (input) => {
        persistedGames.push(input);
      },
    };

    server = createServer({
      config: {
        port: 0,
        cardRevealDelayMs: 30,
        reconnectGraceMs: 30_000,
        hostGraceMs: 100,
        turnAfkTimeoutMs: 60_000,
        supabaseUrl: undefined,
        supabaseServiceRoleKey: undefined,
        anthropicApiKey: undefined,
        botAiEnabled: false,
      },
      botDelayMs: { min: 15, max: 40 },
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

    // Add 2 bots to reach MIN_PLAYERS (3) and fill the 3-seat room
    const bot1StatePromise = waitForState(host, (st) => st.players.length === 2);
    const add1 = await emitWithAck<void>((ack) => host.emit('host:add_bot', {}, ack));
    expect(add1.ok).toBe(true);
    const afterBot1 = await bot1StatePromise;
    expect(afterBot1.phase).toBe('WAITING_FOR_PLAYERS');

    const bot2StatePromise = waitForState(host, (st) => st.players.length === 3);
    const add2 = await emitWithAck<void>((ack) => host.emit('host:add_bot', {}, ack));
    expect(add2.ok).toBe(true);
    const lobbyState = await bot2StatePromise;
    expect(lobbyState.phase).toBe('LOBBY');

    // Distinct names, distinct avatars, bots flagged with isBot: true & ready & connected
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

    // Cannot exceed maxPlayers (3)
    const addOverflow = await emitWithAck<void>((ack) => host.emit('host:add_bot', {}, ack));
    expect(addOverflow.ok).toBe(false);
    if (!addOverflow.ok) {
      expect(addOverflow.code).toBe('ROOM_FULL');
    }

    // Start game
    const r1CluePromise = waitForState(
      host,
      (st) => st.roundNumber === 1 && st.phase === 'CLUE_SUBMISSION',
    );
    const startRes = await emitWithAck<void>((ack) => host.emit('room:start_game', ack));
    expect(startRes.ok).toBe(true);
    const r1Clue = await r1CluePromise;

    // Bots cannot be added or removed mid-game
    const midGameAdd = await emitWithAck<void>((ack) => host.emit('host:add_bot', {}, ack));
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

    // Helper to complete a full round (handles either human or bot storyteller)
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
        // Human submits clue; bots automatically submit 2 cards each and vote!
        const clueRes = await emitWithAck<void>((ack) =>
          host.emit(
            'game:submit_clue',
            { cardId: clueState.myHand[0]!, clue: `Host clue round ${roundNum}` },
            ack,
          ),
        );
        expect(clueRes.ok).toBe(true);
      } else {
        // Bot storyteller automatically submits clue -> wait for CARD_SUBMISSION
        const cardSubState = await waitForState(
          host,
          (st) => st.roundNumber === roundNum && st.phase === 'CARD_SUBMISSION',
          5000,
        );
        expect(cardSubState.clue).toBeTruthy();
        expect(cardSubState.requiredSubmissions).toBe(2);

        const votingPromise = waitForState(
          host,
          (st) => st.roundNumber === roundNum && st.phase === 'VOTING',
          5000,
        );

        // Human submits 2 cards (3-player rule); other bot submits automatically
        const chosenCards = [cardSubState.myHand[0]!, cardSubState.myHand[1]!];
        const subRes = await emitWithAck<void>((ack) =>
          host.emit('game:submit_cards', { cardIds: chosenCards }, ack),
        );
        expect(subRes.ok).toBe(true);

        const votingState = await votingPromise;
        expect(votingState.revealedSubmissions).toHaveLength(5);

        // Human votes for an eligible card (not own); other bot votes automatically
        const eligible = votingState.revealedSubmissions.find(
          (s) => !votingState.mySubmittedCardIds.includes(s.cardId),
        )!;
        const voteRes = await emitWithAck<void>((ack) =>
          host.emit('game:cast_vote', { submissionId: eligible.submissionId }, ack),
        );
        expect(voteRes.ok).toBe(true);
      }

      const roundResults = await resultsPromise;
      expect(roundResults.lastRoundSummary).not.toBeNull();
      expect(roundResults.revealedSubmissions).toHaveLength(5);
      // Verify no bot self-voted
      for (const sub of roundResults.lastRoundSummary!.revealedSubmissions) {
        expect(sub.voterIds).not.toContain(sub.ownerId);
      }
      return roundResults;
    };

    // Round 1 (human storyteller)
    const r1Results = await playRoundToResults(1, r1Clue);
    expect(r1Results.phase).toBe('ROUND_RESULTS');

    // Wait briefly beyond bot delay to verify bots NEVER auto-advance ROUND_RESULTS
    await new Promise((r) => setTimeout(r, 120));
    expect(latestState!.phase).toBe('ROUND_RESULTS');
    expect(latestState!.roundNumber).toBe(1);

    // Host advances to Round 2 (bot storyteller!)
    const r2CluePromise = waitForState(
      host,
      (st) => st.roundNumber === 2 && st.phase === 'CLUE_SUBMISSION',
    );
    const nextRes = await emitWithAck<void>((ack) => host.emit('game:next_round', {}, ack));
    expect(nextRes.ok).toBe(true);
    const r2Clue = await r2CluePromise;
    expect(r2Clue.isStoryteller).toBe(false);
    expect(r2Clue.players.find((p) => p.id === r2Clue.storytellerId)?.isBot).toBe(true);

    // Round 2 (bot storyteller submits clue, human + other bot submit & vote)
    const r2Results = await playRoundToResults(2, r2Clue);
    expect(r2Results.phase).toBe('ROUND_RESULTS');

    // Host advances to GAME_RESULTS (maxRounds = 2)
    const gameResultsPromise = waitForState(host, (st) => st.phase === 'GAME_RESULTS');
    const finishRes = await emitWithAck<void>((ack) => host.emit('game:next_round', {}, ack));
    expect(finishRes.ok).toBe(true);
    const gameResults = await gameResultsPromise;
    expect(gameResults.gameEndReason).toBe('MAX_ROUNDS');

    // Persistence must NOT include bot IDs in user/guest maps
    expect(persistedGames).toHaveLength(1);
    const persisted = persistedGames[0]!;
    for (const bot of bots) {
      expect(persisted.userIdsByPlayerId.has(bot.id)).toBe(false);
    }
    // Guests are persisted without any credential; their reconnect token never leaves the server
    expect(persisted.userIdsByPlayerId.has(created.data.playerId)).toBe(false);
    expect(JSON.stringify(persisted)).not.toContain('reconnect');

    // Bots never auto-reset GAME_RESULTS; host playAgain returns to LOBBY with bots ready
    await new Promise((r) => setTimeout(r, 100));
    expect(latestState!.phase).toBe('GAME_RESULTS');

    const rematchLobbyPromise = waitForState(host, (st) => st.phase === 'LOBBY');
    const rematchRes = await emitWithAck<void>((ack) => host.emit('game:play_again', {}, ack));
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

    // Host adds a bot before guest joins so bot has an earlier seat index than guest
    const botAddedState = waitForState(host, (st) => st.players.length === 2);
    const addBotRes = await emitWithAck<void>((ack) => host.emit('host:add_bot', {}, ack));
    expect(addBotRes.ok).toBe(true);
    const stateWithBot = await botAddedState;
    const botId = stateWithBot.players.find((p) => p.isBot)!.id;

    // Second human joins
    const joined = await emitWithAck<SessionJoinResult>((ack) =>
      guest.emit('room:join', { roomCode, playerName: 'GuestBob', avatar: 'owl' }, ack),
    );
    expect(joined.ok).toBe(true);
    if (!joined.ok) return;

    // Non-host cannot add or remove bots
    const guestAdd = await emitWithAck<void>((ack) => guest.emit('host:add_bot', {}, ack));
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

    // Host disconnects -> host MUST pass to GuestBob (human), never to the earlier-seated bot
    const guestBecomesHost = waitForState(
      guest,
      (st) => st.isHost === true && st.myPlayerId === joined.data.playerId,
    );
    host.disconnect();
    const afterTransfer = await guestBecomesHost;
    expect(afterTransfer.players.find((p) => p.id === botId)?.isHost).toBe(false);
    expect(afterTransfer.players.find((p) => p.id === joined.data.playerId)?.isHost).toBe(true);

    // New human host can remove the bot and add a fresh bot
    const removedState = waitForState(guest, (st) => !st.players.some((p) => p.id === botId));
    const remRes = await emitWithAck<void>((ack) =>
      guest.emit('host:remove_bot', { playerId: botId }, ack),
    );
    expect(remRes.ok).toBe(true);
    await removedState;

    const reAddedState = waitForState(guest, (st) => st.players.some((p) => p.isBot));
    const reAddRes = await emitWithAck<void>((ack) => guest.emit('host:add_bot', {}, ack));
    expect(reAddRes.ok).toBe(true);
    await reAddedState;

    // Now test room cleanup when the sole human leaves a room containing bots
    const soloHost = await trackSocket();
    const soloRoom = await emitWithAck<SessionJoinResult>((ack) =>
      soloHost.emit('room:create', { playerName: 'SoloHost', avatar: 'moon' }, ack),
    );
    expect(soloRoom.ok).toBe(true);
    if (!soloRoom.ok) return;

    await emitWithAck<void>((ack) => soloHost.emit('host:add_bot', {}, ack));
    await emitWithAck<void>((ack) => soloHost.emit('host:add_bot', {}, ack));
    const roomsBeforeLeave = server.roomManager.getActiveRoomCount();

    const leaveRes = await emitWithAck<void>((ack) => soloHost.emit('room:leave', ack));
    expect(leaveRes.ok).toBe(true);
    expect(server.roomManager.getActiveRoomCount()).toBe(roomsBeforeLeave - 1);
  });
});

describe('LICK IT Bot AI Timing & Deadline Guards', () => {
  const buildFullDescriptions = (cardIds: readonly string[]): CardDescriptionsCatalog => {
    const entries: Record<
      string,
      { description: string; mood: string; keywords: string[]; themes: string[] }
    > = {};
    for (const id of cardIds) {
      entries[id] = {
        description: `Dreamlike painted illustration for ${id} under a lantern sky.`,
        mood: 'quiet wonder',
        keywords: ['lantern', 'sky', id],
        themes: ['nostalgia', 'voyage', 'solitude'],
      };
    }
    return entries;
  };

  it('aborts a hanging AI call before the phase deadline and submits via heuristic fallback', async () => {
    const decoySignals: AbortSignal[] = [];
    const hangingClient: BotAnthropicClient = {
      messages: {
        parse: (params, options) =>
          new Promise((_resolve, reject) => {
            const signal = options?.signal;
            const content =
              typeof params.messages[0]?.content === 'string' ? params.messages[0].content : '';
            if (signal && content.includes('CHOOSE DECOY CARDS')) {
              decoySignals.push(signal);
            }
            if (signal) {
              signal.addEventListener('abort', () => {
                reject(new Error('aborted by deadline'));
              });
            }
          }),
      },
    };

    const tempCardsServer = createServer({
      config: { port: 0, botAiEnabled: false, anthropicApiKey: undefined },
    });
    const fullCatalog = buildFullDescriptions(tempCardsServer.cards.map((c) => c.id));
    await tempCardsServer.stop();

    const deadlineServer = createServer({
      config: {
        port: 0,
        cardRevealDelayMs: 500,
        reconnectGraceMs: 30_000,
        turnAfkTimeoutMs: 60_000,
        botDeadlineBufferMs: 14_750,
        botAiEnabled: true,
        anthropicApiKey: undefined,
        supabaseUrl: undefined,
        supabaseServiceRoleKey: undefined,
      },
      botDelayMs: { min: 40, max: 60 },
      cardDescriptions: fullCatalog,
      anthropicClient: hangingClient,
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

      await emitWithAck<void>((ack) => host.emit('host:add_bot', {}, ack));
      await emitWithAck<void>((ack) => host.emit('host:add_bot', {}, ack));

      const cluePromise = waitForState(host, (st) => st.phase === 'CLUE_SUBMISSION');
      await emitWithAck<void>((ack) => host.emit('room:start_game', ack));
      const clueState = await cluePromise;
      expect(clueState.isStoryteller).toBe(true);

      // Human submits clue; both bots enter CARD_SUBMISSION with a hanging AI client.
      // They should abort AI at ~250ms (turnAfkTimeoutMs 500 - buffer 250) and submit heuristics,
      // advancing to CARD_REVEAL well before the 500ms AFK timeout.
      const revealPromise = waitForState(host, (st) => st.phase === 'CARD_REVEAL', 2000);
      const startedAt = Date.now();
      const submitRes = await emitWithAck<void>((ack) =>
        host.emit(
          'game:submit_clue',
          { cardId: clueState.myHand[0]!, clue: 'Lanterns over quiet water' },
          ack,
        ),
      );
      expect(submitRes.ok).toBe(true);

      const revealState = await revealPromise;
      const elapsed = Date.now() - startedAt;

      expect(revealState.revealedSubmissions).toHaveLength(5);
      expect(decoySignals).toHaveLength(2);
      expect(decoySignals.every((s) => s.aborted)).toBe(true);
      // Should have acted around the deadline cutoff (~250ms), not at 40ms or AFK timeout (500ms)
      expect(elapsed).toBeGreaterThanOrEqual(180);
      expect(elapsed).toBeLessThan(480);
    } finally {
      host.disconnect();
      await deadlineServer.stop();
    }
  });

  it('waits until max(AI finished, chosen delay) when AI resolves faster than the thinking delay', async () => {
    let parseCalls = 0;
    const fastClient: BotAnthropicClient = {
      messages: {
        parse: async (params) => {
          parseCalls += 1;
          // Extract first two card IDs mentioned in the prompt so AI returns valid IDs immediately
          const content =
            typeof params.messages[0]?.content === 'string' ? params.messages[0].content : '';
          const matches = [...content.matchAll(/- (\d+):/g)].map((m) => m[1]!);
          if (content.includes('CHOOSE DECOY CARDS')) {
            return {
              stop_reason: 'end_turn',
              parsed_output: { cardIds: matches.slice(0, 2) },
            };
          }
          if (content.includes('VOTE FOR THE STORYTELLER')) {
            return {
              stop_reason: 'end_turn',
              parsed_output: { cardId: matches[0]! },
            };
          }
          return {
            stop_reason: 'end_turn',
            parsed_output: { cardId: matches[0]!, clue: 'Mocked AI clue' },
          };
        },
      },
    };

    const tempCardsServer = createServer({
      config: { port: 0, botAiEnabled: false, anthropicApiKey: undefined },
    });
    const fullCatalog = buildFullDescriptions(tempCardsServer.cards.map((c) => c.id));
    await tempCardsServer.stop();

    const pacedServer = createServer({
      config: {
        port: 0,
        cardRevealDelayMs: 500,
        reconnectGraceMs: 30_000,
        turnAfkTimeoutMs: 10_000,
        botDeadlineBufferMs: 1_000,
        botAiEnabled: true,
        anthropicApiKey: undefined,
        supabaseUrl: undefined,
        supabaseServiceRoleKey: undefined,
      },
      botDelayMs: { min: 140, max: 160 },
      cardDescriptions: fullCatalog,
      anthropicClient: fastClient,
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
      await emitWithAck<void>((ack) => host.emit('host:add_bot', {}, ack));
      await emitWithAck<void>((ack) => host.emit('host:add_bot', {}, ack));

      const cluePromise = waitForState(host, (st) => st.phase === 'CLUE_SUBMISSION');
      await emitWithAck<void>((ack) => host.emit('room:start_game', ack));
      const clueState = await cluePromise;

      const revealPromise = waitForState(host, (st) => st.phase === 'CARD_REVEAL', 2000);
      const startedAt = Date.now();
      await emitWithAck<void>((ack) =>
        host.emit(
          'game:submit_clue',
          { cardId: clueState.myHand[0]!, clue: 'Distant harbor' },
          ack,
        ),
      );

      await revealPromise;
      const elapsed = Date.now() - startedAt;

      expect(parseCalls).toBe(2);
      // Even though AI returned in ~1ms, bots must wait for their chosen thinking delay (>= 140ms)
      expect(elapsed).toBeGreaterThanOrEqual(125);
    } finally {
      host.disconnect();
      await pacedServer.stop();
    }
  });
});

describe('Storyteller card visibility', () => {
  it("sends the storyteller's card only to a connection presenting the view key", async () => {
    const server = createServer({
      config: { port: 0, botAiEnabled: false, anthropicApiKey: undefined, viewKey: 'test-view-key' },
    });
    const { url } = await server.start(0);
    const keyed: ClientSocket = ioClient(url, { transports: ['websocket'], forceNew: true, reconnection: false, auth: { k: 'test-view-key' } });
    const wrongKey: ClientSocket = ioClient(url, { transports: ['websocket'], forceNew: true, reconnection: false, auth: { k: 'nope' } });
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
  let url: string;
  const sockets: ClientSocket[] = [];
  const persisted: PersistCompletedGameInput[] = [];

  const open = (opts: Parameters<typeof ioClient>[1] = {}): Promise<ClientSocket> =>
    new Promise((resolve, reject) => {
      const s: ClientSocket = ioClient(url, { transports: ['websocket'], forceNew: true, reconnection: false, ...opts });
      sockets.push(s);
      s.once('connect', () => resolve(s));
      s.once('connect_error', reject);
    });

  const VALID_JWT = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMTExIn0.signature';

  beforeEach(async () => {
    server = createServer({
      config: {
        port: 0,
        botAiEnabled: false,
        anthropicApiKey: undefined,
        turnAfkTimeoutMs: 60_000,
        maxActiveRoomsPerIp: 20,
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

    const room = server.roomManager as unknown as {
      roomsById: Map<string, { playersById: Map<string, { userId?: string }> }>;
    };
    const sessions = [...room.roomsById.values()][0]!.playersById;
    expect(sessions.get(ids[0]!)?.userId).toBe('11111111-1111-4111-8111-111111111111');
    expect(sessions.get(ids[1]!)?.userId).toBeUndefined();
    expect(sessions.get(ids[2]!)?.userId).toBeUndefined();
  });
});
