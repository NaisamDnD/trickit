import { randomUUID } from 'node:crypto';
import {
  isLobbyPhase,
  isSeated,
  isWatcher,
  type ChatMessage,
  type DevRoomSummary,
  type PublicRoomSummary,
  type SessionJoinResult,
} from '@trickit/shared';
import {
  GameError,
  addBot,
  addPlayer,
  beginVoting,
  castVote,
  createGameState,
  endGame,
  getDevRoomSummary,
  getPlayerView,
  getPublicRoomSummary,
  handleTimeoutAction,
  kickPlayer,
  nextRound,
  playAgain,
  removeBot,
  removePlayer,
  setPlayerConnected,
  setPlayerReady,
  setPlayerWatcher,
  startGame,
  submitCards,
  submitClue,
  updatePlayerProfile,
  updateRoomSettings,
  type GameState,
} from '@trickit/game-engine';
import type { BotBrain } from './bot-brain.js';
import { pickBotName, pickPreferredBotAvatar } from './bots.js';
import { BotRunner } from './bots/runner.js';
import { systemClock, type ServerClock, type TimerHandle } from './clock.js';
import type { ServerConfig } from './config.js';
import { SlidingWindowRateLimiter } from './rate-limiter.js';
import { MatchRecorder } from './rooms/match-recorder.js';
import { PhaseScheduler } from './rooms/phase-scheduler.js';
import { SessionStore, type PlayerSession } from './rooms/session-store.js';
import {
  SocketGateway,
  type ParsedCreateRoom,
  type ParsedDevAction,
  type ParsedJoinRoom,
} from './rooms/socket-gateway.js';
import {
  RoomCommandError,
  generateRoomCode,
  resolveDistinctAvatar,
  socketRoomChannel,
  type OpsRoomSummary,
  type OpsStats,
  type RoomRecord,
  type TypedIO,
  type TypedSocket,
} from './rooms/types.js';
import { captureServerException } from './sentry.js';
import { isValidUuid, type GamePersistence } from './supabase.js';

export type { TypedIO, TypedSocket } from './rooms/types.js';

const REDACTED_ROOM_CODE = '[REDACTED]';

interface RoomManagerOptions {
  io: TypedIO;
  deckCardIds: string[];
  config: ServerConfig;
  persistence: GamePersistence;
  rateLimiter?: SlidingWindowRateLimiter;
  botBrain: BotBrain;
  clock?: ServerClock;
}

interface CommitOptions {
  touch?: 'always' | 'if-human-connected';
  resetRoom?: boolean;
  isNewRoom?: boolean;
}

function publicSummaryKey(state: GameState): string {
  const host = state.players.find((p) => p.isHost) ?? state.players[0];
  return JSON.stringify({
    ...getPublicRoomSummary(state),
    hostAvatar: host?.avatar ?? '',
    visibility: state.settings.visibility,
  });
}

export class RoomManager {
  private readonly io: TypedIO;
  private readonly deckCardIds: string[];
  private readonly config: ServerConfig;
  private readonly rateLimiter: SlidingWindowRateLimiter;
  private readonly botBrain: BotBrain;
  private readonly clock: ServerClock;

  private readonly sessions: SessionStore;
  private readonly phaseScheduler: PhaseScheduler;
  private readonly matchRecorder: MatchRecorder;
  private readonly botRunner: BotRunner;
  private readonly gateway: SocketGateway;

  private readonly roomsById = new Map<string, RoomRecord>();
  private readonly roomIdByCode = new Map<string, string>();
  private readonly startedAt: number;
  private cleanupTimer: TimerHandle | null = null;

  constructor(options: RoomManagerOptions) {
    this.io = options.io;
    this.deckCardIds = [...options.deckCardIds];
    this.config = options.config;
    this.clock = options.clock ?? systemClock;
    this.startedAt = this.clock.now();
    this.rateLimiter = options.rateLimiter ?? new SlidingWindowRateLimiter(undefined, this.clock);
    this.botBrain = options.botBrain;

    const reportError = (err: unknown, message: string) => {
      captureServerException(err);
      console.error(message, err);
    };

    this.sessions = new SessionStore({
      clock: this.clock,
      reconnectGraceMs: this.config.reconnectGraceMs,
      hostGraceMs: this.config.hostGraceMs,
    });

    this.phaseScheduler = new PhaseScheduler({
      clock: this.clock,
      cardRevealDelayMs: this.config.cardRevealDelayMs,
      callbacks: {
        onRevealComplete: (roomId) => this.handleRevealComplete(roomId),
        onTurnTimeout: (roomId) => this.handleTurnTimeout(roomId),
      },
    });

    this.matchRecorder = new MatchRecorder({
      persistence: options.persistence,
      onError: reportError,
    });

    this.botRunner = new BotRunner({
      brain: this.botBrain,
      config: this.config.bots,
      clock: this.clock,
      rooms: {
        getState: (roomId) => this.roomsById.get(roomId)?.state,
        hasConnectedHuman: (roomId) => {
          const state = this.roomsById.get(roomId)?.state;
          return state ? this.sessions.hasConnectedHuman(roomId, state) : false;
        },
        applyState: (roomId, nextState) => {
          const liveRoom = this.roomsById.get(roomId);
          if (!liveRoom) {
            return;
          }
          this.commit(
            liveRoom,
            (room) => {
              room.state = nextState;
            },
            { touch: 'if-human-connected' },
          );
        },
      },
      onError: reportError,
    });

    this.gateway = new SocketGateway({
      rateLimiter: this.rateLimiter,
      viewKey: this.config.viewKey,
      handlers: {
        getPlayerId: (socketId) => this.sessions.getMembership(socketId)?.playerId,
        getPublicRooms: () => this.getPublicRooms(),
        createRoom: (socket, payload, clientIp) => this.createRoom(socket, payload, clientIp),
        joinRoom: (socket, payload) => this.joinRoom(socket, payload),
        leaveRoom: (socket) => this.leaveCurrentRoomIfAny(socket),
        updateSettings: (socket, payload) => {
          const { room, playerId } = this.requireMembership(socket);
          this.commit(room, (r) => {
            r.state = updateRoomSettings(r.state, playerId, payload);
          });
        },
        setReady: (socket, payload) => {
          const { room, playerId } = this.requireMembership(socket);
          this.commit(room, (r) => {
            r.state = setPlayerReady(r.state, playerId, payload.isReady);
          });
        },
        setWatcher: (socket, payload) => this.handleSetWatcher(socket, payload.isWatcher),
        startGame: (socket) => {
          const { room, playerId } = this.requireMembership(socket);
          this.commit(room, (r) => {
            r.state = startGame(r.state, playerId, { now: this.clock.now() });
            r.gamePersisted = false;
          });
        },
        kickPlayer: (socket, payload) => this.handleKickPlayer(socket, payload.targetPlayerId),
        addBot: (socket) => this.handleAddBot(socket),
        removeBot: (socket, payload) => this.handleRemoveBot(socket, payload.playerId),
        updateProfile: (socket, payload) => {
          const { room, playerId } = this.requireMembership(socket);
          this.commit(room, (r) => {
            const avatar =
              payload.avatar !== undefined
                ? resolveDistinctAvatar(payload.avatar, r.state.players, playerId)
                : undefined;
            r.state = updatePlayerProfile(r.state, playerId, {
              name: payload.playerName,
              avatar,
            });
          });
        },
        submitClue: (socket, payload) => {
          const { room, playerId } = this.requireMembership(socket);
          this.commit(room, (r) => {
            r.state = submitClue(r.state, playerId, payload.cardId, payload.clue, {
              now: this.clock.now(),
            });
          });
        },
        submitCards: (socket, payload) => {
          const { room, playerId } = this.requireMembership(socket);
          this.commit(room, (r) => {
            r.state = submitCards(r.state, playerId, payload.cardIds, {
              autoAdvanceReveal: false,
              now: this.clock.now(),
            });
          });
        },
        castVote: (socket, payload) => {
          const { room, playerId } = this.requireMembership(socket);
          this.commit(room, (r) => {
            r.state = castVote(r.state, playerId, payload.submissionId);
          });
        },
        nextRound: (socket) => {
          const { room, playerId } = this.requireMembership(socket);
          this.commit(room, (r) => {
            r.state = nextRound(r.state, playerId, { now: this.clock.now() });
          });
        },
        playAgain: (socket) => {
          const { room, playerId } = this.requireMembership(socket);
          this.commit(
            room,
            (r) => {
              const pruned = this.sessions.pruneExpiredGhosts(
                r.state.roomId,
                r.state,
                this.clock.now(),
              );
              r.state = playAgain(pruned.state, playerId, this.deckCardIds);
            },
            { resetRoom: true },
          );
        },
        sendChat: (socket, payload) => this.handleChatSend(socket, payload.text),
        devAction: (socket, payload) => this.handleDevAction(socket, payload),
        disconnect: (socket) => this.handleDisconnect(socket),
      },
    });

    this.cleanupTimer = this.clock.setInterval(() => {
      try {
        this.sweepInactiveRooms();
        this.rateLimiter.cleanup();
      } catch (err) {
        reportError(err, '[room-manager] Cleanup sweep failed:');
      }
    }, this.config.cleanupIntervalMs);
    this.cleanupTimer.unref?.();
  }

  public attachSocket(socket: TypedSocket): void {
    this.gateway.attachSocket(socket);
  }

  /**
   * Single post-mutation pipeline for every room state transition.
   * Return `false` from `mutate` to treat the transition as a no-op.
   */
  private commit(
    room: RoomRecord,
    mutate: (room: RoomRecord) => boolean | void,
    options: CommitOptions = {},
  ): boolean {
    const roomId = room.state.roomId;
    const prevPhase = room.state.phase;
    const prevVisibility = room.state.settings.visibility;
    const prevPublicKey = options.isNewRoom ? null : publicSummaryKey(room.state);

    const applied = mutate(room);
    if (applied === false) {
      return true;
    }

    if (prevPhase !== 'GAME_RESULTS' && room.state.phase === 'GAME_RESULTS') {
      this.matchRecorder.recordIfCompleted(
        room,
        this.sessions.getHumanUserIds(roomId, room.state),
      );
      room.state = this.sessions.pruneExpiredGhosts(roomId, room.state, this.clock.now()).state;
    }

    if (options.resetRoom) {
      room.gamePersisted = false;
      this.botBrain.clearRoom(roomId);
      this.phaseScheduler.clearRoom(roomId);
      this.botRunner.clearRoom(roomId);
    }

    if (!this.sessions.hasLiveHuman(roomId, room.state)) {
      this.notifyRoomClosed(room, 'This table closed because all players left.');
      this.deleteRoom(room);
      if (prevVisibility === 'public') {
        this.broadcastPublicRooms();
      }
      return false;
    }

    const hostCheck = this.sessions.ensureConnectedHost(roomId, room.state);
    if (hostCheck.changed) {
      room.state = hostCheck.state;
    }

    const touch = options.touch ?? 'always';
    if (touch === 'always' || this.sessions.hasConnectedHuman(roomId, room.state)) {
      room.lastActivityAt = this.clock.now();
    }

    this.phaseScheduler.sync(roomId, room.state);
    this.botRunner.syncRoom(roomId);

    this.broadcastRoomState(room);

    const nextVisibility = room.state.settings.visibility;
    const isOrWasPublic = prevVisibility === 'public' || nextVisibility === 'public';
    if (isOrWasPublic && publicSummaryKey(room.state) !== prevPublicKey) {
      this.broadcastPublicRooms();
    }

    return true;
  }

  private extractAuthenticatedUserId(socket: TypedSocket): string | undefined {
    const userId = socket.data.userId;
    return isValidUuid(userId) ? userId : undefined;
  }

  private countActiveRoomsForIp(ip: string): number {
    let count = 0;
    for (const room of this.roomsById.values()) {
      if (room.creatorIp === ip) {
        count += 1;
      }
    }
    return count;
  }

  private requireMembership(socket: TypedSocket): {
    room: RoomRecord;
    roomId: string;
    playerId: string;
  } {
    const membership = this.sessions.getMembership(socket.id);
    if (!membership) {
      throw new GameError('NOT_IN_ROOM', 'You are not currently in a room.');
    }
    const room = this.roomsById.get(membership.roomId);
    if (!room) {
      this.sessions.deleteMembership(socket.id);
      throw new GameError('ROOM_NOT_FOUND', 'Room no longer exists.');
    }
    return { room, roomId: membership.roomId, playerId: membership.playerId };
  }

  private createRoom(
    socket: TypedSocket,
    parsed: ParsedCreateRoom,
    clientIp: string,
  ): SessionJoinResult {
    if (this.roomsById.size >= this.config.maxActiveRooms) {
      throw new RoomCommandError(
        'SERVER_ROOM_LIMIT',
        'The realm is currently at full capacity. Please try again shortly.',
      );
    }
    if (this.countActiveRoomsForIp(clientIp) >= this.config.maxActiveRoomsPerIp) {
      throw new RoomCommandError(
        'TOO_MANY_ROOMS',
        'Too many active rooms from your network. Close an existing table first.',
      );
    }

    this.leaveCurrentRoomIfAny(socket);

    const roomId = randomUUID();
    const roomCode = generateRoomCode(new Set(this.roomIdByCode.keys()));
    const playerId = randomUUID();
    const userId = this.extractAuthenticatedUserId(socket);

    const state = createGameState({
      roomId,
      roomCode,
      host: {
        id: playerId,
        name: parsed.playerName,
        avatar: parsed.avatar,
        isPremium: Boolean(userId && socket.data.isPremium),
      },
      settings: parsed.settings,
      deckCardIds: this.deckCardIds,
    });

    const now = this.clock.now();
    const room: RoomRecord = {
      state,
      creatorIp: clientIp,
      createdAt: now,
      lastActivityAt: now,
      gamePersisted: false,
    };

    const session = this.sessions.registerPlayer(roomId, socket.id, userId, playerId);
    this.roomsById.set(roomId, room);
    this.roomIdByCode.set(roomCode, roomId);
    void socket.join(socketRoomChannel(roomId));

    socket.emit('player:session', {
      playerId,
      reconnectToken: session.reconnectToken,
      roomId,
      roomCode,
    });

    this.commit(room, () => true, { isNewRoom: true });

    return {
      roomId,
      roomCode,
      playerId,
      reconnectToken: session.reconnectToken,
      state: this.viewFor(room, playerId, socket),
    };
  }

  private joinRoom(socket: TypedSocket, parsed: ParsedJoinRoom): SessionJoinResult {
    const roomId = this.roomIdByCode.get(parsed.roomCode);
    const room = roomId ? this.roomsById.get(roomId) : undefined;
    if (!roomId || !room) {
      this.roomIdByCode.delete(parsed.roomCode);
      throw new GameError('ROOM_NOT_FOUND', `Room ${parsed.roomCode} was not found.`);
    }

    const verifiedUserId = this.extractAuthenticatedUserId(socket);
    const existingSession = this.sessions.findReattachTarget(
      roomId,
      room.state,
      socket,
      parsed.reconnectToken,
      verifiedUserId,
    );
    if (existingSession) {
      return this.reattachPlayerSession(socket, room, existingSession, verifiedUserId);
    }

    this.leaveCurrentRoomIfAny(socket);

    const liveRoom = this.roomsById.get(roomId);
    if (!liveRoom) {
      throw new GameError('ROOM_NOT_FOUND', `Room ${parsed.roomCode} was not found.`);
    }

    const playerId = randomUUID();
    const nextState = addPlayer(liveRoom.state, {
      id: playerId,
      name: parsed.playerName,
      avatar: resolveDistinctAvatar(parsed.avatar, liveRoom.state.players),
      isPremium: Boolean(verifiedUserId && socket.data.isPremium),
      asSpectator: parsed.asSpectator,
    });

    const session = this.sessions.registerPlayer(roomId, socket.id, verifiedUserId, playerId);
    void socket.join(socketRoomChannel(roomId));

    socket.emit('player:session', {
      playerId,
      reconnectToken: session.reconnectToken,
      roomId,
      roomCode: liveRoom.state.roomCode,
    });

    this.commit(
      liveRoom,
      (r) => {
        r.state = nextState;
      },
      { touch: parsed.asSpectator ? 'if-human-connected' : 'always' },
    );

    return {
      roomId,
      roomCode: liveRoom.state.roomCode,
      playerId,
      reconnectToken: session.reconnectToken,
      state: this.viewFor(liveRoom, playerId, socket),
    };
  }

  private reattachPlayerSession(
    socket: TypedSocket,
    room: RoomRecord,
    existingSession: PlayerSession,
    verifiedUserId: string | undefined,
  ): SessionJoinResult {
    const roomId = room.state.roomId;
    const current = this.sessions.getMembership(socket.id);
    if (current && (current.roomId !== roomId || current.playerId !== existingSession.playerId)) {
      this.leaveCurrentRoomIfAny(socket);
      if (!this.roomsById.has(roomId)) {
        throw new GameError('ROOM_NOT_FOUND', `Room ${room.state.roomCode} was not found.`);
      }
    }

    const newToken = this.sessions.reattachSession(
      roomId,
      socket.id,
      existingSession,
      verifiedUserId,
      (oldSocketId) => {
        const oldSocket = this.io.sockets.sockets.get(oldSocketId);
        if (oldSocket) {
          oldSocket.emit('room:error', {
            code: 'SESSION_SUPERSEDED',
            message: 'Your session was opened in another tab or window.',
          });
          void oldSocket.leave(socketRoomChannel(roomId));
          oldSocket.disconnect(true);
        }
      },
    );

    void socket.join(socketRoomChannel(roomId));

    socket.emit('player:session', {
      playerId: existingSession.playerId,
      reconnectToken: newToken,
      roomId,
      roomCode: room.state.roomCode,
    });

    this.commit(room, (r) => {
      r.state = setPlayerConnected(r.state, existingSession.playerId, true);
    });

    return {
      roomId,
      roomCode: room.state.roomCode,
      playerId: existingSession.playerId,
      reconnectToken: newToken,
      state: this.viewFor(room, existingSession.playerId, socket),
    };
  }

  private leaveCurrentRoomIfAny(socket: TypedSocket): void {
    const membership = this.sessions.detachSocket(socket.id);
    if (!membership) {
      return;
    }

    void socket.leave(socketRoomChannel(membership.roomId));

    const room = this.roomsById.get(membership.roomId);
    if (!room) {
      return;
    }

    const leaverWasHost =
      room.state.players.find((p) => p.id === membership.playerId)?.isHost === true;

    this.commit(room, (r) => {
      this.sessions.removePlayerSession(membership.roomId, membership.playerId);
      if (r.state.players.some((p) => p.id === membership.playerId)) {
        r.state = removePlayer(r.state, membership.playerId, { now: this.clock.now() });
      }
      if (leaverWasHost) {
        this.sessions.clearHostTransferTimer(membership.roomId);
      }
    });
  }

  private handleSetWatcher(socket: TypedSocket, watching: boolean): void {
    const { room, roomId, playerId } = this.requireMembership(socket);
    const switcherWasHost =
      room.state.players.find((p) => p.id === playerId)?.isHost === true;
    this.commit(room, (r) => {
      r.state = setPlayerWatcher(r.state, playerId, watching);
      if (switcherWasHost && watching) {
        this.sessions.clearHostTransferTimer(roomId);
      }
    });
  }

  private handleKickPlayer(socket: TypedSocket, targetPlayerId: string): void {
    const { room, playerId } = this.requireMembership(socket);
    this.kickPlayerFromRoom(room, playerId, targetPlayerId, { asDev: false });
  }

  private kickPlayerFromRoom(
    room: RoomRecord,
    actorId: string,
    targetPlayerId: string,
    options: { asDev: boolean },
  ): void {
    const roomId = room.state.roomId;
    if (!options.asDev) {
      const isKickablePhase =
        isLobbyPhase(room.state.phase) || room.state.phase === 'GAME_RESULTS';
      if (!isKickablePhase) {
        throw new GameError('INVALID_PHASE', 'Players can only be kicked while in the lobby.');
      }
    } else if (actorId === targetPlayerId) {
      throw new GameError('CANNOT_KICK_SELF', 'You cannot kick yourself.');
    }

    const targetWasHost =
      room.state.players.find((p) => p.id === targetPlayerId)?.isHost === true;

    this.commit(room, (r) => {
      r.state = options.asDev
        ? removePlayer(r.state, targetPlayerId, { now: this.clock.now() })
        : kickPlayer(r.state, actorId, targetPlayerId, { now: this.clock.now() });
      this.botRunner.clearBot(roomId, targetPlayerId);

      const kickedSocketId = this.sessions.removePlayerSession(roomId, targetPlayerId);
      if (kickedSocketId) {
        const targetSocket = this.io.sockets.sockets.get(kickedSocketId);
        if (targetSocket) {
          targetSocket.emit('room:kicked', {
            roomId,
            reason: options.asDev
              ? 'You were removed from the room.'
              : 'You were removed from the room by the host.',
          });
          void targetSocket.leave(socketRoomChannel(roomId));
        }
      }

      if (targetWasHost) {
        this.sessions.clearHostTransferTimer(roomId);
      }
    });
  }

  private handleDevAction(socket: TypedSocket, action: ParsedDevAction): void {
    if (socket.data.isDev !== true) {
      throw new GameError('NOT_DEV', 'Only dev accounts can perform this action.');
    }
    const { room, roomId, playerId } = this.requireMembership(socket);

    switch (action.type) {
      case 'take_host': {
        const player = room.state.players.find((p) => p.id === playerId);
        if (!player) {
          throw new GameError('PLAYER_NOT_FOUND', 'Player not found in room.');
        }
        if (!isSeated(player)) {
          throw new GameError('SPECTATOR_CANNOT_ACT', 'Spectators cannot take host.');
        }
        this.commit(room, (r) => {
          r.state = this.sessions.transferHost(roomId, r.state, playerId);
        });
        return;
      }
      case 'skip_phase': {
        if (room.state.phase === 'CARD_REVEAL') {
          this.advanceReveal(room, 'always');
          return;
        }
        if (room.state.phase === 'ROUND_RESULTS') {
          this.commit(room, (r) => {
            r.state = nextRound(r.state, undefined, { now: this.clock.now() });
          });
          return;
        }
        if (!this.advanceTurnTimeout(room, 'always')) {
          throw new GameError('INVALID_PHASE', 'No active phase to skip.');
        }
        return;
      }
      case 'end_game': {
        this.commit(room, (r) => {
          r.state = endGame(r.state);
        });
        return;
      }
      case 'kick': {
        this.kickPlayerFromRoom(room, playerId, action.targetPlayerId, { asDev: true });
        return;
      }
    }
  }

  private handleAddBot(socket: TypedSocket): void {
    const { room, playerId } = this.requireMembership(socket);
    this.commit(room, (r) => {
      r.state = addBot(r.state, playerId, {
        id: randomUUID(),
        name: pickBotName(r.state.players.map((p) => p.name)),
        avatar: pickPreferredBotAvatar(r.state.players),
      });
    });
  }

  private handleRemoveBot(socket: TypedSocket, botPlayerId: string): void {
    const { room, roomId, playerId } = this.requireMembership(socket);
    this.commit(room, (r) => {
      r.state = removeBot(r.state, playerId, botPlayerId);
      this.botRunner.clearBot(roomId, botPlayerId);
    });
  }

  private handleChatSend(socket: TypedSocket, text: string): void {
    const { room, playerId } = this.requireMembership(socket);
    const player = room.state.players.find((p) => p.id === playerId);
    if (!player) {
      throw new GameError('PLAYER_NOT_FOUND', 'Player not found in room.');
    }

    const message: ChatMessage = {
      id: randomUUID(),
      roomId: room.state.roomId,
      playerId: player.id,
      playerName: player.name,
      avatar: player.avatar,
      text,
      timestamp: this.clock.now(),
    };

    if (!isWatcher(player)) {
      room.lastActivityAt = this.clock.now();
    }
    this.io.to(socketRoomChannel(room.state.roomId)).emit('chat:message', message);
  }

  private handleDisconnect(socket: TypedSocket): void {
    const membership = this.sessions.markDisconnected(socket.id, (roomId, playerId) => {
      this.handleGracePeriodExpired(roomId, playerId);
    });
    if (!membership) {
      return;
    }

    const room = this.roomsById.get(membership.roomId);
    if (!room || !room.state.players.some((p) => p.id === membership.playerId)) {
      return;
    }

    this.commit(room, (r) => {
      r.state = setPlayerConnected(r.state, membership.playerId, false);
      const disconnectedPlayer = r.state.players.find((p) => p.id === membership.playerId);
      if (disconnectedPlayer?.isHost) {
        this.sessions.scheduleHostTransfer(membership.roomId, () => {
          this.handleHostTransferTimeout(membership.roomId);
        });
      }
    });
  }

  private handleHostTransferTimeout(roomId: string): void {
    const room = this.roomsById.get(roomId);
    if (!room) {
      return;
    }
    this.commit(room, (r) => {
      const { state, changed } = this.sessions.ensureConnectedHost(roomId, r.state);
      if (!changed) {
        return false;
      }
      r.state = state;
      return true;
    });
  }

  private handleGracePeriodExpired(roomId: string, playerId: string): void {
    const room = this.roomsById.get(roomId);
    if (!room) {
      return;
    }
    if (!this.sessions.markGraceExpired(roomId, playerId)) {
      return;
    }

    this.commit(room, (r) => {
      const expiredPlayer = r.state.players.find((p) => p.id === playerId);
      if (expiredPlayer?.isHost) {
        this.sessions.clearHostTransferTimer(roomId);
      }

      if (!this.sessions.hasLiveHuman(roomId, r.state)) {
        return true;
      }

      const isPreOrPostGame = isLobbyPhase(r.state.phase) || r.state.phase === 'GAME_RESULTS';
      const isExpiredWatcher = Boolean(expiredPlayer && isWatcher(expiredPlayer));
      if (!isPreOrPostGame && !isExpiredWatcher) {
        // Keep mid-game ghost seat so scoring stays intact; still move host off an expired host.
        const { state, changed } = this.sessions.ensureConnectedHost(roomId, r.state);
        if (!changed) {
          return false;
        }
        r.state = state;
        return true;
      }

      if (r.state.players.some((p) => p.id === playerId)) {
        r.state = removePlayer(r.state, playerId, { now: this.clock.now() });
      }
      this.sessions.removePlayerSession(roomId, playerId);
      return true;
    });
  }

  private advanceReveal(room: RoomRecord, touch: CommitOptions['touch']): void {
    this.commit(
      room,
      (r) => {
        r.state = beginVoting(r.state, { now: this.clock.now() });
      },
      { touch },
    );
  }

  private advanceTurnTimeout(room: RoomRecord, touch: CommitOptions['touch']): boolean {
    let advanced = false;
    this.commit(
      room,
      (r) => {
        const nextState = handleTimeoutAction(r.state, {
          autoAdvanceReveal: false,
          now: this.clock.now(),
        });
        if (nextState.phase === r.state.phase) {
          return false;
        }
        r.state = nextState;
        advanced = true;
        return true;
      },
      { touch },
    );
    return advanced;
  }

  private handleRevealComplete(roomId: string): void {
    const room = this.roomsById.get(roomId);
    if (!room || room.state.phase !== 'CARD_REVEAL') {
      return;
    }
    try {
      this.advanceReveal(room, 'if-human-connected');
    } catch (err) {
      captureServerException(err);
      console.error('[room-manager] Failed to advance CARD_REVEAL to VOTING:', err);
    }
  }

  private handleTurnTimeout(roomId: string): void {
    const room = this.roomsById.get(roomId);
    if (!room) {
      return;
    }
    try {
      this.advanceTurnTimeout(room, 'if-human-connected');
    } catch (err) {
      captureServerException(err);
      console.error('[room-manager] Failed to execute AFK timeout action:', err);
    }
  }

  private broadcastRoomState(room: RoomRecord): void {
    for (const session of this.sessions.getRoomSessions(room.state.roomId)) {
      if (!session.socketId) {
        continue;
      }
      const socket = this.io.sockets.sockets.get(session.socketId);
      if (!socket) {
        continue;
      }
      socket.emit('game:state', this.viewFor(room, session.playerId, socket));
    }
  }

  private canSeeStorytellerCard(socket: TypedSocket): boolean {
    return socket.data.hasViewKey === true || socket.data.isDev === true;
  }

  private viewFor(room: RoomRecord, playerId: string, socket: TypedSocket) {
    return getPlayerView(room.state, playerId, {
      includeStorytellerCard: this.canSeeStorytellerCard(socket),
      isDev: socket.data.isDev === true,
    });
  }

  private broadcastPublicRooms(): void {
    this.io.emit('room:public_list', this.getPublicRooms());
  }

  private notifyRoomClosed(room: RoomRecord, message: string): void {
    const channel = socketRoomChannel(room.state.roomId);
    for (const session of this.sessions.getRoomSessions(room.state.roomId)) {
      if (!session.socketId) {
        continue;
      }
      const socket = this.io.sockets.sockets.get(session.socketId);
      if (socket) {
        socket.emit('room:error', {
          code: 'ROOM_EXPIRED',
          message,
        });
        void socket.leave(channel);
      }
    }
  }

  private deleteRoom(room: RoomRecord): void {
    const roomId = room.state.roomId;
    this.phaseScheduler.clearRoom(roomId);
    this.botRunner.clearRoom(roomId);
    this.botBrain.clearRoom(roomId);

    const channel = socketRoomChannel(roomId);
    for (const socketId of this.sessions.clearRoom(roomId)) {
      const socket = this.io.sockets.sockets.get(socketId);
      if (socket) {
        void socket.leave(channel);
      }
    }

    this.roomsById.delete(roomId);
    this.roomIdByCode.delete(room.state.roomCode);
  }

  public notifyServerRestarting(): void {
    for (const room of this.roomsById.values()) {
      for (const session of this.sessions.getRoomSessions(room.state.roomId)) {
        if (!session.socketId) {
          continue;
        }
        const socket = this.io.sockets.sockets.get(session.socketId);
        if (socket) {
          socket.emit('room:error', {
            code: 'SERVER_RESTARTING',
            message: 'The server is restarting. Please rejoin or start a new table shortly.',
          });
        }
      }
    }
  }

  public drainPersistence(timeoutMs = 5_000): Promise<void> {
    return this.matchRecorder.drain(timeoutMs);
  }

  public sweepInactiveRooms(now: number = this.clock.now()): number {
    let removedCount = 0;
    let removedPublic = false;

    for (const room of [...this.roomsById.values()]) {
      if (now - room.lastActivityAt >= this.config.inactiveRoomTtlMs) {
        if (room.state.settings.visibility === 'public') {
          removedPublic = true;
        }
        this.notifyRoomClosed(room, 'This table closed due to inactivity.');
        this.deleteRoom(room);
        removedCount += 1;
      }
    }

    if (removedPublic) {
      this.broadcastPublicRooms();
    }

    return removedCount;
  }

  public getPublicRooms(): PublicRoomSummary[] {
    const publicRooms: PublicRoomSummary[] = [];
    for (const room of this.roomsById.values()) {
      if (room.state.settings.visibility === 'public') {
        publicRooms.push(getPublicRoomSummary(room.state));
      }
    }
    return publicRooms;
  }

  public getDevRooms(): DevRoomSummary[] {
    const rooms: DevRoomSummary[] = [];
    for (const room of this.roomsById.values()) {
      rooms.push(getDevRoomSummary(room.state));
    }
    return rooms;
  }

  public closeRoom(roomId: string): boolean {
    const room = this.roomsById.get(roomId);
    if (!room) {
      return false;
    }
    const wasPublic = room.state.settings.visibility === 'public';
    this.notifyRoomClosed(room, 'This room was closed.');
    this.deleteRoom(room);
    if (wasPublic) {
      this.broadcastPublicRooms();
    }
    return true;
  }

  public getConnectedPlayerCount(): number {
    return this.sessions.getTotalConnectedCount();
  }

  public getActiveRoomCount(): number {
    return this.roomsById.size;
  }

  public getOpsStats(): OpsStats {
    const rooms: OpsRoomSummary[] = [];
    let connectedPlayers = 0;

    for (const room of this.roomsById.values()) {
      const connectedCount = this.sessions.getRoomConnectedCount(room.state.roomId);
      connectedPlayers += connectedCount;

      rooms.push({
        roomId: room.state.roomId,
        roomCode:
          room.state.settings.visibility === 'private'
            ? REDACTED_ROOM_CODE
            : room.state.roomCode,
        roomName: room.state.settings.roomName,
        visibility: room.state.settings.visibility,
        phase: room.state.phase,
        playerCount: room.state.players.length,
        connectedCount,
        roundNumber: room.state.roundNumber,
        createdAt: room.createdAt,
        lastActivityAt: room.lastActivityAt,
      });
    }

    return {
      activeRooms: this.roomsById.size,
      connectedPlayers,
      gamesCompleted: this.matchRecorder.getGamesCompleted(),
      uptimeSeconds: Math.floor((this.clock.now() - this.startedAt) / 1000),
      rooms,
    };
  }

  public destroy(): void {
    if (this.cleanupTimer) {
      this.clock.clearInterval(this.cleanupTimer);
      this.cleanupTimer = null;
    }
    for (const room of [...this.roomsById.values()]) {
      this.deleteRoom(room);
    }
    this.phaseScheduler.clearAll();
    this.sessions.clearAll();
  }
}
