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
        turnAfkTimeoutMs: 60_000,
        opsAdminToken: 'test-ops-secret',
        supabaseUrl: undefined,
        supabaseServiceRoleKey: undefined,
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
    expect(rejoined.data.state.myHand).toEqual(savedHand);
    expect(rejoined.data.state.phase).toBe('CLUE_SUBMISSION');

    // Duplicate connection superseding: connect another tab with the SAME reconnectToken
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
          reconnectToken: j2.data.reconnectToken,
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
