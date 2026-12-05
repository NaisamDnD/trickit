import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import type { Server, Socket } from 'socket.io';
import { ZodError, type ZodTypeAny, type z } from 'zod';
import {
  AVATAR_PRESETS,
  addBotSchema,
  castVoteSchema,
  chatMessageSchema,
  createRoomSchema,
  joinRoomSchema,
  kickPlayerSchema,
  nextRoundSchema,
  playAgainSchema,
  readySchema,
  removeBotSchema,
  submitCardsSchema,
  submitClueSchema,
  updateProfileSchema,
  updateSettingsSchema,
  type AckResponse,
  type ChatMessage,
  type ClientToServerEvents,
  type GamePhase,
  type PublicRoomSummary,
  type ServerToClientEvents,
  type SessionJoinResult,
} from '@lick-it/shared';
import {
  GameError,
  addBot,
  addPlayer,
  beginVoting,
  castVote,
  createGameState,
  getActivePlayers,
  getPlayerView,
  getPublicRoomSummary,
  getRequiredSubmissions,
  handleTimeoutAction,
  kickPlayer,
  nextRound,
  playAgain,
  removeBot,
  removePlayer,
  setPlayerConnected,
  setPlayerReady,
  startGame,
  submitCards,
  submitClue,
  updatePlayerProfile,
  updateRoomSettings,
  type GameState,
} from '@lick-it/game-engine';
import { BotBrain, type BotDecisionType } from './bot-brain.js';
import {
  computeStaggeredBotDelaysMs,
  pickBotName,
  pickPreferredBotAvatar,
  pickRandomItem,
} from './bots.js';
import type { ServerConfig } from './config.js';
import { RATE_LIMIT_RULES, SlidingWindowRateLimiter } from './rate-limiter.js';
import { isValidUuid, type GamePersistence } from './supabase.js';

const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ROOM_CODE_LENGTH = 6;
const MAX_CHAT_HISTORY = 100;

export type TypedIO = Server<ClientToServerEvents, ServerToClientEvents>;
export type TypedSocket = Socket<ClientToServerEvents, ServerToClientEvents>;

interface ManagedPlayerSession {
  playerId: string;
  reconnectToken: string;
  socketId: string | null;
  userId?: string;
  disconnectTimer?: ReturnType<typeof setTimeout>;
}

interface PendingBotTask {
  abortController: AbortController;
  delayTimer?: ReturnType<typeof setTimeout>;
  deadlineTimer?: ReturnType<typeof setTimeout>;
  cancelled: boolean;
  settled: boolean;
}

type BotDecisionPayload =
  | { phase: 'CLUE_SUBMISSION'; cardId: string; clue: string }
  | { phase: 'CARD_SUBMISSION'; cardIds: string[] }
  | { phase: 'VOTING'; cardId: string };

interface ManagedRoom {
  state: GameState;
  createdAt: number;
  lastActivityAt: number;
  playersById: Map<string, ManagedPlayerSession>;
  tokenToPlayerId: Map<string, string>;
  chatHistory: ChatMessage[];
  revealTimer?: ReturnType<typeof setTimeout>;
  turnTimer?: ReturnType<typeof setTimeout>;
  botTasks: Map<string, PendingBotTask>;
  botTimerPhaseKey: string | null;
  usedClues: Set<string>;
  gamePersisted: boolean;
}

export interface OpsRoomSummary {
  roomId: string;
  roomCode: string;
  roomName: string;
  visibility: 'public' | 'private';
  phase: GamePhase;
  playerCount: number;
  connectedCount: number;
  roundNumber: number;
  createdAt: number;
  lastActivityAt: number;
}

export interface OpsStats {
  activeRooms: number;
  connectedPlayers: number;
  gamesCompleted: number;
  uptimeSeconds: number;
  rooms: OpsRoomSummary[];
}

export interface RoomManagerOptions {
  io: TypedIO;
  deckCardIds: string[];
  config: ServerConfig;
  persistence: GamePersistence;
  rateLimiter?: SlidingWindowRateLimiter;
  botBrain?: BotBrain;
}

export function generateRoomCode(existingCodes: ReadonlySet<string>): string {
  for (let attempt = 0; attempt < 64; attempt += 1) {
    const bytes = randomBytes(ROOM_CODE_LENGTH);
    let code = '';
    for (let i = 0; i < ROOM_CODE_LENGTH; i += 1) {
      // Alphabet length is 32, which evenly divides 256 (zero modulo bias)
      code += ROOM_CODE_ALPHABET[bytes[i]! & 31]!;
    }
    if (!existingCodes.has(code)) {
      return code;
    }
  }
  throw new Error('Failed to generate a unique room code.');
}

function generateReconnectToken(): string {
  return randomBytes(24).toString('base64url');
}

function resolveDistinctAvatar(
  requestedAvatar: string,
  players: readonly { id: string; avatar: string }[],
  excludePlayerId?: string,
): string {
  const taken = new Set<string>();
  for (const player of players) {
    if (player.id !== excludePlayerId) {
      taken.add(player.avatar);
    }
  }
  if (!taken.has(requestedAvatar)) {
    return requestedAvatar;
  }
  const available = AVATAR_PRESETS.find((preset) => !taken.has(preset.id));
  return available ? available.id : requestedAvatar;
}

function toErrorResponse(err: unknown): { ok: false; error: string; code: string } {
  if (err instanceof GameError) {
    return { ok: false, error: err.message, code: err.code };
  }
  if (err instanceof ZodError) {
    return {
      ok: false,
      error: err.issues[0]?.message ?? 'Invalid request payload.',
      code: 'VALIDATION_ERROR',
    };
  }
  return {
    ok: false,
    error: 'An unexpected server error occurred.',
    code: 'INTERNAL_ERROR',
  };
}

function safeAck<T>(ack: unknown, response: AckResponse<T>): void {
  if (typeof ack === 'function') {
    (ack as (res: AckResponse<T>) => void)(response);
  }
}

function parsePayload<TSchema extends ZodTypeAny>(
  schema: TSchema,
  raw: unknown,
): z.output<TSchema> {
  return schema.parse(raw);
}

export class RoomManager {
  private readonly io: TypedIO;
  private readonly deckCardIds: string[];
  private readonly config: ServerConfig;
  private readonly persistence: GamePersistence;
  private readonly rateLimiter: SlidingWindowRateLimiter;
  private readonly botBrain: BotBrain;

  private readonly roomsById = new Map<string, ManagedRoom>();
  private readonly roomIdByCode = new Map<string, string>();
  private readonly socketToMembership = new Map<string, { roomId: string; playerId: string }>();

  private readonly startedAt = Date.now();
  private gamesCompleted = 0;
  private cleanupTimer: ReturnType<typeof setInterval> | null = null;

  constructor(options: RoomManagerOptions) {
    this.io = options.io;
    this.deckCardIds = [...options.deckCardIds];
    this.config = options.config;
    this.persistence = options.persistence;
    this.rateLimiter = options.rateLimiter ?? new SlidingWindowRateLimiter();
    this.botBrain =
      options.botBrain ??
      new BotBrain({
        descriptions: null,
        apiKey: options.config.anthropicApiKey,
        model: options.config.botAiModel,
        enabled: options.config.botAiEnabled,
        timeoutMs: options.config.botAiTimeoutMs,
        maxAiCallsPerRoom: options.config.botAiMaxCallsPerRoom,
      });

    this.cleanupTimer = setInterval(() => {
      this.sweepInactiveRooms();
      this.rateLimiter.cleanup();
    }, this.config.cleanupIntervalMs);
    this.cleanupTimer.unref();
  }

  private socketRoomChannel(roomId: string): string {
    return `room:${roomId}`;
  }

  private getClientIp(socket: TypedSocket): string {
    const forwarded = socket.handshake.headers['x-forwarded-for'];
    if (typeof forwarded === 'string' && forwarded.trim().length > 0) {
      return forwarded.split(',')[0]!.trim();
    }
    return socket.handshake.address || socket.id;
  }

  private extractAuthenticatedUserId(socket: TypedSocket): string | undefined {
    const auth = socket.handshake.auth as Record<string, unknown> | undefined;
    const candidate = auth?.userId;
    return isValidUuid(candidate) ? candidate : undefined;
  }

  private checkRateLimit(
    key: string,
    rule: { limit: number; windowMs: number },
  ): { ok: false; error: string; code: string } | null {
    const result = this.rateLimiter.consume(key, rule.limit, rule.windowMs);
    if (!result.allowed) {
      return {
        ok: false,
        error: 'Too many requests. Please wait a moment and try again.',
        code: 'RATE_LIMITED',
      };
    }
    return null;
  }

  public attachSocket(socket: TypedSocket): void {
    socket.on('room:create', (payload, ack) => {
      this.handleCreateRoom(socket, payload, ack);
    });

    socket.on('room:join', (payload, ack) => {
      this.handleJoinRoom(socket, payload, ack);
    });

    socket.on('room:leave', (ack) => {
      this.handleLeaveRoom(socket, ack);
    });

    socket.on('room:list_public', (ack) => {
      safeAck(ack, { ok: true, data: this.getPublicRooms() });
    });

    socket.on('room:update_settings', (payload, ack) => {
      this.handleRoomAction(socket, ack, () => {
        const parsed = parsePayload(updateSettingsSchema, payload);
        return (room, playerId) => {
          const prevVisibility = room.state.settings.visibility;
          room.state = updateRoomSettings(room.state, playerId, parsed);
          this.touchRoom(room);
          this.broadcastRoomState(room);
          if (
            prevVisibility === 'public' ||
            room.state.settings.visibility === 'public'
          ) {
            this.broadcastPublicRooms();
          }
        };
      });
    });

    socket.on('room:ready', (payload, ack) => {
      this.handleRoomAction(socket, ack, () => {
        const parsed = parsePayload(readySchema, payload);
        return (room, playerId) => {
          room.state = setPlayerReady(room.state, playerId, parsed.isReady);
          this.touchRoom(room);
          this.broadcastRoomState(room);
        };
      });
    });

    socket.on('room:start_game', (ack) => {
      this.handleRoomAction(socket, ack, () => {
        return (room, playerId) => {
          room.state = startGame(room.state, playerId);
          room.gamePersisted = false;
          this.touchRoom(room);
          this.schedulePhaseTimers(room);
          this.broadcastRoomState(room);
          if (room.state.settings.visibility === 'public') {
            this.broadcastPublicRooms();
          }
        };
      });
    });

    socket.on('room:kick', (payload, ack) => {
      this.handleKickPlayer(socket, payload, ack);
    });

    socket.on('host:add_bot', (payloadOrAck, maybeAck) => {
      const ack =
        typeof payloadOrAck === 'function'
          ? (payloadOrAck as (res: AckResponse<void>) => void)
          : maybeAck;
      const rawPayload = typeof payloadOrAck === 'function' ? {} : (payloadOrAck ?? {});
      this.handleAddBot(socket, rawPayload, ack);
    });

    socket.on('host:remove_bot', (payload, ack) => {
      this.handleRemoveBot(socket, payload, ack);
    });

    socket.on('player:update_profile', (payload, ack) => {
      this.handleRoomAction(socket, ack, () => {
        const parsed = parsePayload(updateProfileSchema, payload);
        return (room, playerId) => {
          const avatar =
            parsed.avatar !== undefined
              ? resolveDistinctAvatar(parsed.avatar, room.state.players, playerId)
              : undefined;
          room.state = updatePlayerProfile(room.state, playerId, {
            name: parsed.playerName,
            avatar,
          });
          this.touchRoom(room);
          this.broadcastRoomState(room);
          if (room.state.settings.visibility === 'public') {
            this.broadcastPublicRooms();
          }
        };
      });
    });

    socket.on('game:submit_clue', (payload, ack) => {
      this.handleRoomAction(socket, ack, () => {
        const parsed = parsePayload(submitClueSchema, payload);
        return (room, playerId) => {
          room.state = submitClue(room.state, playerId, parsed.cardId, parsed.clue);
          if (room.state.clue) {
            room.usedClues.add(room.state.clue);
          }
          this.touchRoom(room);
          this.schedulePhaseTimers(room);
          this.broadcastRoomState(room);
        };
      });
    });

    socket.on('game:submit_cards', (payload, ack) => {
      this.handleRoomAction(socket, ack, () => {
        const parsed = parsePayload(submitCardsSchema, payload);
        return (room, playerId) => {
          // Hold briefly in CARD_REVEAL before transitioning to VOTING
          room.state = submitCards(room.state, playerId, parsed.cardIds, {
            autoAdvanceReveal: false,
          });
          this.touchRoom(room);
          this.schedulePhaseTimers(room);
          this.broadcastRoomState(room);
        };
      });
    });

    socket.on('game:cast_vote', (payload, ack) => {
      this.handleRoomAction(socket, ack, () => {
        const parsed = parsePayload(castVoteSchema, payload);
        return (room, playerId) => {
          room.state = castVote(room.state, playerId, parsed.submissionId);
          this.touchRoom(room);
          this.schedulePhaseTimers(room);
          this.broadcastRoomState(room);
        };
      });
    });

    socket.on('game:next_round', (payloadOrAck, maybeAck) => {
      const ack = typeof payloadOrAck === 'function' ? payloadOrAck : maybeAck;
      const rawPayload = typeof payloadOrAck === 'function' ? {} : (payloadOrAck ?? {});

      this.handleRoomAction(socket, ack, () => {
        parsePayload(nextRoundSchema, rawPayload);
        return (room, playerId) => {
          room.state = nextRound(room.state, playerId);
          this.touchRoom(room);
          this.schedulePhaseTimers(room);
          this.broadcastRoomState(room);
          if (room.state.phase === 'GAME_RESULTS') {
            this.onGameCompleted(room);
          }
          if (room.state.settings.visibility === 'public') {
            this.broadcastPublicRooms();
          }
        };
      });
    });

    socket.on('game:play_again', (payloadOrAck, maybeAck) => {
      const ack = typeof payloadOrAck === 'function' ? payloadOrAck : maybeAck;
      const rawPayload = typeof payloadOrAck === 'function' ? {} : (payloadOrAck ?? {});

      this.handleRoomAction(socket, ack, () => {
        parsePayload(playAgainSchema, rawPayload);
        return (room, playerId) => {
          room.state = playAgain(room.state, playerId, this.deckCardIds);
          room.gamePersisted = false;
          this.clearRoomPhaseTimers(room);
          this.touchRoom(room);
          this.broadcastRoomState(room);
          if (room.state.settings.visibility === 'public') {
            this.broadcastPublicRooms();
          }
        };
      });
    });

    socket.on('chat:send', (payload, ack) => {
      this.handleChatSend(socket, payload, ack);
    });

    socket.on('disconnect', () => {
      this.handleDisconnect(socket);
    });
  }

  private handleCreateRoom(
    socket: TypedSocket,
    rawPayload: unknown,
    ack: (res: AckResponse<SessionJoinResult>) => void,
  ): void {
    const rateErr = this.checkRateLimit(
      `room_create:${this.getClientIp(socket)}`,
      RATE_LIMIT_RULES.roomCreate,
    );
    if (rateErr) {
      safeAck(ack, rateErr);
      return;
    }

    try {
      const parsed = parsePayload(createRoomSchema, rawPayload);

      // Leave any previously joined room cleanly
      this.leaveCurrentRoomIfAny(socket);

      const roomId = randomUUID();
      const roomCode = generateRoomCode(new Set(this.roomIdByCode.keys()));
      const playerId = randomUUID();
      const reconnectToken = generateReconnectToken();
      const userId = this.extractAuthenticatedUserId(socket);

      const state = createGameState({
        roomId,
        roomCode,
        host: {
          id: playerId,
          name: parsed.playerName,
          avatar: parsed.avatar,
        },
        settings: parsed.settings,
        deckCardIds: this.deckCardIds,
      });

      const now = Date.now();
      const session: ManagedPlayerSession = {
        playerId,
        reconnectToken,
        socketId: socket.id,
        userId,
      };

      const room: ManagedRoom = {
        state,
        createdAt: now,
        lastActivityAt: now,
        playersById: new Map([[playerId, session]]),
        tokenToPlayerId: new Map([[reconnectToken, playerId]]),
        chatHistory: [],
        botTasks: new Map(),
        botTimerPhaseKey: null,
        usedClues: new Set(),
        gamePersisted: false,
      };

      this.roomsById.set(roomId, room);
      this.roomIdByCode.set(roomCode, roomId);
      this.socketToMembership.set(socket.id, { roomId, playerId });
      void socket.join(this.socketRoomChannel(roomId));

      const sanitized = this.viewFor(room, playerId, socket);

      socket.emit('player:session', {
        playerId,
        reconnectToken,
        roomId,
        roomCode,
      });

      this.broadcastRoomState(room);
      if (room.state.settings.visibility === 'public') {
        this.broadcastPublicRooms();
      }

      safeAck(ack, {
        ok: true,
        data: {
          roomId,
          roomCode,
          playerId,
          reconnectToken,
          state: sanitized,
        },
      });
    } catch (err) {
      safeAck(ack, toErrorResponse(err));
    }
  }

  private handleJoinRoom(
    socket: TypedSocket,
    rawPayload: unknown,
    ack: (res: AckResponse<SessionJoinResult>) => void,
  ): void {
    const rateErr = this.checkRateLimit(
      `room_join:${this.getClientIp(socket)}`,
      RATE_LIMIT_RULES.roomJoin,
    );
    if (rateErr) {
      safeAck(ack, rateErr);
      return;
    }

    try {
      const parsed = parsePayload(joinRoomSchema, rawPayload);
      const roomId = this.roomIdByCode.get(parsed.roomCode);
      if (!roomId) {
        safeAck(ack, {
          ok: false,
          error: `Room ${parsed.roomCode} was not found.`,
          code: 'ROOM_NOT_FOUND',
        });
        return;
      }

      const room = this.roomsById.get(roomId);
      if (!room) {
        this.roomIdByCode.delete(parsed.roomCode);
        safeAck(ack, {
          ok: false,
          error: `Room ${parsed.roomCode} was not found.`,
          code: 'ROOM_NOT_FOUND',
        });
        return;
      }

      // Check reconnection via persistent playerToken
      if (parsed.reconnectToken) {
        const existingPlayerId = room.tokenToPlayerId.get(parsed.reconnectToken);
        const existingSession = existingPlayerId
          ? room.playersById.get(existingPlayerId)
          : undefined;
        const playerExistsInState =
          existingPlayerId !== undefined &&
          room.state.players.some((p) => p.id === existingPlayerId);

        if (existingPlayerId && existingSession && playerExistsInState) {
          this.reattachPlayerSession(socket, room, existingPlayerId, existingSession, ack);
          return;
        }
      }

      // Rejoin a started game without a valid token (e.g. new device / cleared storage)
      // if exactly one disconnected, non-bot seat matches the requested name.
      const isMidGame =
        room.state.phase !== 'WAITING_FOR_PLAYERS' &&
        room.state.phase !== 'LOBBY' &&
        room.state.phase !== 'GAME_RESULTS';

      if (isMidGame) {
        const normalizedName = parsed.playerName.trim().toLowerCase();
        const matchingSeats = room.state.players.filter(
          (p) =>
            !p.isBot &&
            !p.isConnected &&
            p.name.trim().toLowerCase() === normalizedName,
        );

        if (matchingSeats.length === 1) {
          const matchedPlayer = matchingSeats[0]!;
          const existingSession = room.playersById.get(matchedPlayer.id);
          if (existingSession) {
            room.tokenToPlayerId.delete(existingSession.reconnectToken);
            const rotatedToken = generateReconnectToken();
            existingSession.reconnectToken = rotatedToken;
            room.tokenToPlayerId.set(rotatedToken, matchedPlayer.id);

            this.reattachPlayerSession(socket, room, matchedPlayer.id, existingSession, ack);
            return;
          }
        }
      }

      // Fresh join flow
      this.leaveCurrentRoomIfAny(socket);

      const playerId = randomUUID();
      const reconnectToken = generateReconnectToken();
      const userId = this.extractAuthenticatedUserId(socket);

      room.state = addPlayer(room.state, {
        id: playerId,
        name: parsed.playerName,
        avatar: resolveDistinctAvatar(parsed.avatar, room.state.players),
      });

      const session: ManagedPlayerSession = {
        playerId,
        reconnectToken,
        socketId: socket.id,
        userId,
      };

      room.playersById.set(playerId, session);
      room.tokenToPlayerId.set(reconnectToken, playerId);
      this.socketToMembership.set(socket.id, { roomId, playerId });
      void socket.join(this.socketRoomChannel(roomId));
      this.touchRoom(room);

      const sanitized = this.viewFor(room, playerId, socket);

      socket.emit('player:session', {
        playerId,
        reconnectToken,
        roomId,
        roomCode: room.state.roomCode,
      });

      this.broadcastRoomState(room);
      if (room.state.settings.visibility === 'public') {
        this.broadcastPublicRooms();
      }

      safeAck(ack, {
        ok: true,
        data: {
          roomId,
          roomCode: room.state.roomCode,
          playerId,
          reconnectToken,
          state: sanitized,
        },
      });
    } catch (err) {
      safeAck(ack, toErrorResponse(err));
    }
  }

  private reattachPlayerSession(
    socket: TypedSocket,
    room: ManagedRoom,
    existingPlayerId: string,
    existingSession: ManagedPlayerSession,
    ack: (res: AckResponse<SessionJoinResult>) => void,
  ): void {
    const roomId = room.state.roomId;

    // If this socket was in a different room, leave it first
    const currentMembership = this.socketToMembership.get(socket.id);
    if (
      currentMembership &&
      (currentMembership.roomId !== roomId ||
        currentMembership.playerId !== existingPlayerId)
    ) {
      this.leaveCurrentRoomIfAny(socket);
    }

    // Cancel pending disconnect grace timer
    if (existingSession.disconnectTimer) {
      clearTimeout(existingSession.disconnectTimer);
      existingSession.disconnectTimer = undefined;
    }

    // Supersede duplicate socket cleanly if another socket is still bound
    if (existingSession.socketId && existingSession.socketId !== socket.id) {
      const oldSocketId = existingSession.socketId;
      this.socketToMembership.delete(oldSocketId);
      const oldSocket = this.io.sockets.sockets.get(oldSocketId);
      if (oldSocket) {
        oldSocket.emit('room:error', {
          code: 'SESSION_SUPERSEDED',
          message: 'Your session was opened in another tab or window.',
        });
        void oldSocket.leave(this.socketRoomChannel(roomId));
        oldSocket.disconnect(true);
      }
    }

    existingSession.socketId = socket.id;
    const userId = this.extractAuthenticatedUserId(socket);
    if (userId) {
      existingSession.userId = userId;
    }

    this.socketToMembership.set(socket.id, {
      roomId,
      playerId: existingPlayerId,
    });
    void socket.join(this.socketRoomChannel(roomId));

    room.state = setPlayerConnected(room.state, existingPlayerId, true);
    this.touchRoom(room);

    const sanitized = this.viewFor(room, existingPlayerId, socket);

    socket.emit('player:session', {
      playerId: existingPlayerId,
      reconnectToken: existingSession.reconnectToken,
      roomId,
      roomCode: room.state.roomCode,
    });

    this.broadcastRoomState(room);

    safeAck(ack, {
      ok: true,
      data: {
        roomId,
        roomCode: room.state.roomCode,
        playerId: existingPlayerId,
        reconnectToken: existingSession.reconnectToken,
        state: sanitized,
      },
    });
  }

  private handleLeaveRoom(
    socket: TypedSocket,
    ack?: (res: AckResponse<void>) => void,
  ): void {
    try {
      this.leaveCurrentRoomIfAny(socket);
      safeAck(ack, { ok: true, data: undefined });
    } catch (err) {
      safeAck(ack, toErrorResponse(err));
    }
  }

  private handleKickPlayer(
    socket: TypedSocket,
    rawPayload: unknown,
    ack?: (res: AckResponse<void>) => void,
  ): void {
    const rateErr = this.checkRateLimit(
      `game_action:${socket.id}`,
      RATE_LIMIT_RULES.gameAction,
    );
    if (rateErr) {
      safeAck(ack, rateErr);
      return;
    }

    try {
      const membership = this.requireMembership(socket);
      const parsed = parsePayload(kickPlayerSchema, rawPayload);
      const { room, playerId } = membership;

      const isKickablePhase =
        room.state.phase === 'WAITING_FOR_PLAYERS' ||
        room.state.phase === 'LOBBY' ||
        room.state.phase === 'GAME_RESULTS';
      if (!isKickablePhase) {
        throw new GameError(
          'INVALID_PHASE',
          'Players can only be kicked while in the lobby.',
        );
      }

      const targetSession = room.playersById.get(parsed.targetPlayerId);
      room.state = kickPlayer(room.state, playerId, parsed.targetPlayerId);
      this.clearSingleBotTimer(room, parsed.targetPlayerId);

      if (targetSession) {
        if (targetSession.disconnectTimer) {
          clearTimeout(targetSession.disconnectTimer);
          targetSession.disconnectTimer = undefined;
        }
        room.playersById.delete(parsed.targetPlayerId);
        room.tokenToPlayerId.delete(targetSession.reconnectToken);

        if (targetSession.socketId) {
          this.socketToMembership.delete(targetSession.socketId);
          const targetSocket = this.io.sockets.sockets.get(targetSession.socketId);
          if (targetSocket) {
            targetSocket.emit('room:kicked', {
              roomId: room.state.roomId,
              reason: 'You were removed from the room by the host.',
            });
            void targetSocket.leave(this.socketRoomChannel(room.state.roomId));
          }
        }
      }

      if (!this.hasHumanPlayers(room)) {
        this.deleteRoom(room);
      } else {
        this.touchRoom(room);
        this.broadcastRoomState(room);
      }
      if (room.state.settings.visibility === 'public') {
        this.broadcastPublicRooms();
      }

      safeAck(ack, { ok: true, data: undefined });
    } catch (err) {
      safeAck(ack, toErrorResponse(err));
    }
  }

  private handleAddBot(
    socket: TypedSocket,
    rawPayload: unknown,
    ack?: (res: AckResponse<void>) => void,
  ): void {
    const rateErr = this.checkRateLimit(
      `bot_manage:${socket.id}`,
      RATE_LIMIT_RULES.botManage,
    );
    if (rateErr) {
      safeAck(ack, rateErr);
      return;
    }

    try {
      const { room, playerId } = this.requireMembership(socket);
      parsePayload(addBotSchema, rawPayload);

      const botName = pickBotName(room.state.players.map((p) => p.name));
      const preferredAvatar = pickPreferredBotAvatar(room.state.players);
      const botAvatar = resolveDistinctAvatar(preferredAvatar, room.state.players);

      room.state = addBot(room.state, playerId, {
        id: randomUUID(),
        name: botName,
        avatar: botAvatar,
      });

      this.touchRoom(room);
      this.broadcastRoomState(room);
      if (room.state.settings.visibility === 'public') {
        this.broadcastPublicRooms();
      }

      safeAck(ack, { ok: true, data: undefined });
    } catch (err) {
      safeAck(ack, toErrorResponse(err));
    }
  }

  private handleRemoveBot(
    socket: TypedSocket,
    rawPayload: unknown,
    ack?: (res: AckResponse<void>) => void,
  ): void {
    const rateErr = this.checkRateLimit(
      `bot_manage:${socket.id}`,
      RATE_LIMIT_RULES.botManage,
    );
    if (rateErr) {
      safeAck(ack, rateErr);
      return;
    }

    try {
      const { room, playerId } = this.requireMembership(socket);
      const parsed = parsePayload(removeBotSchema, rawPayload);

      room.state = removeBot(room.state, playerId, parsed.playerId);
      this.clearSingleBotTimer(room, parsed.playerId);

      this.touchRoom(room);
      this.broadcastRoomState(room);
      if (room.state.settings.visibility === 'public') {
        this.broadcastPublicRooms();
      }

      safeAck(ack, { ok: true, data: undefined });
    } catch (err) {
      safeAck(ack, toErrorResponse(err));
    }
  }

  private handleChatSend(
    socket: TypedSocket,
    rawPayload: unknown,
    ack?: (res: AckResponse<void>) => void,
  ): void {
    const rateErr = this.checkRateLimit(`chat:${socket.id}`, RATE_LIMIT_RULES.chat);
    if (rateErr) {
      safeAck(ack, rateErr);
      return;
    }

    try {
      const { room, playerId } = this.requireMembership(socket);
      const parsed = parsePayload(chatMessageSchema, rawPayload);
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
        text: parsed.text,
        timestamp: Date.now(),
      };

      room.chatHistory.push(message);
      if (room.chatHistory.length > MAX_CHAT_HISTORY) {
        room.chatHistory.shift();
      }

      this.touchRoom(room);
      this.io.to(this.socketRoomChannel(room.state.roomId)).emit('chat:message', message);

      safeAck(ack, { ok: true, data: undefined });
    } catch (err) {
      safeAck(ack, toErrorResponse(err));
    }
  }

  private handleRoomAction(
    socket: TypedSocket,
    ack: ((res: AckResponse<void>) => void) | undefined,
    buildHandler: () => (room: ManagedRoom, playerId: string) => void,
  ): void {
    const rateErr = this.checkRateLimit(
      `game_action:${socket.id}`,
      RATE_LIMIT_RULES.gameAction,
    );
    if (rateErr) {
      safeAck(ack, rateErr);
      return;
    }

    try {
      const { room, playerId } = this.requireMembership(socket);
      const action = buildHandler();
      action(room, playerId);
      safeAck(ack, { ok: true, data: undefined });
    } catch (err) {
      safeAck(ack, toErrorResponse(err));
    }
  }

  private requireMembership(socket: TypedSocket): {
    room: ManagedRoom;
    roomId: string;
    playerId: string;
  } {
    const membership = this.socketToMembership.get(socket.id);
    if (!membership) {
      throw new GameError('NOT_IN_ROOM', 'You are not currently in a room.');
    }
    const room = this.roomsById.get(membership.roomId);
    if (!room) {
      this.socketToMembership.delete(socket.id);
      throw new GameError('ROOM_NOT_FOUND', 'Room no longer exists.');
    }
    return { room, roomId: membership.roomId, playerId: membership.playerId };
  }

  private leaveCurrentRoomIfAny(socket: TypedSocket): void {
    const membership = this.socketToMembership.get(socket.id);
    if (!membership) {
      return;
    }

    this.socketToMembership.delete(socket.id);
    void socket.leave(this.socketRoomChannel(membership.roomId));

    const room = this.roomsById.get(membership.roomId);
    if (!room) {
      return;
    }

    const session = room.playersById.get(membership.playerId);
    if (session?.disconnectTimer) {
      clearTimeout(session.disconnectTimer);
      session.disconnectTimer = undefined;
    }

    const wasPublic = room.state.settings.visibility === 'public';

    if (room.state.players.some((p) => p.id === membership.playerId)) {
      room.state = removePlayer(room.state, membership.playerId);
    }

    if (session) {
      room.playersById.delete(membership.playerId);
      room.tokenToPlayerId.delete(session.reconnectToken);
    }

    if (!this.hasHumanPlayers(room)) {
      this.deleteRoom(room);
    } else {
      this.touchRoom(room);
      this.broadcastRoomState(room);
    }

    if (wasPublic) {
      this.broadcastPublicRooms();
    }
  }

  private handleDisconnect(socket: TypedSocket): void {
    const membership = this.socketToMembership.get(socket.id);
    if (!membership) {
      return;
    }

    this.socketToMembership.delete(socket.id);

    const room = this.roomsById.get(membership.roomId);
    if (!room) {
      return;
    }

    const session = room.playersById.get(membership.playerId);
    if (!session || session.socketId !== socket.id) {
      // Socket was already superseded or player was removed
      return;
    }

    session.socketId = null;

    if (!room.state.players.some((p) => p.id === membership.playerId)) {
      return;
    }

    room.state = setPlayerConnected(room.state, membership.playerId, false);
    this.transferHostIfDisconnected(room, membership.playerId);
    this.touchRoom(room);
    this.broadcastRoomState(room);

    // Start disconnect grace timer — preserves hand & progress during grace window
    if (session.disconnectTimer) {
      clearTimeout(session.disconnectTimer);
    }

    session.disconnectTimer = setTimeout(() => {
      session.disconnectTimer = undefined;
      this.handleGracePeriodExpired(membership.roomId, membership.playerId);
    }, this.config.reconnectGraceMs);
    session.disconnectTimer.unref();
  }

  private transferHostIfDisconnected(room: ManagedRoom, disconnectedPlayerId: string): void {
    const disconnected = room.state.players.find((p) => p.id === disconnectedPlayerId);
    if (!disconnected || !disconnected.isHost) {
      return;
    }

    const nextHost =
      room.state.players.find(
        (p) => p.id !== disconnectedPlayerId && !p.isBot && p.isConnected && !p.isSpectator,
      ) ??
      room.state.players.find(
        (p) => p.id !== disconnectedPlayerId && !p.isBot && p.isConnected,
      );

    if (!nextHost) {
      return;
    }

    disconnected.isHost = false;
    nextHost.isHost = true;
    nextHost.isReady = true;
  }

  private handleGracePeriodExpired(roomId: string, playerId: string): void {
    const room = this.roomsById.get(roomId);
    if (!room) {
      return;
    }

    const session = room.playersById.get(playerId);
    if (!session || session.socketId !== null) {
      // Player reconnected in time
      return;
    }

    const isPreOrPostGame =
      room.state.phase === 'WAITING_FOR_PLAYERS' ||
      room.state.phase === 'LOBBY' ||
      room.state.phase === 'GAME_RESULTS';

    // During an active game, preserve the player's seat/hand so scoring stays intact
    // and AFK timeouts auto-play for them; remove only in lobby/post-game.
    // However, if no human sessions remain connected or within grace, bots must not keep the room alive.
    if (!isPreOrPostGame) {
      if (!this.hasLiveHumanSession(room)) {
        const wasPublic = room.state.settings.visibility === 'public';
        this.deleteRoom(room);
        if (wasPublic) {
          this.broadcastPublicRooms();
        }
      }
      return;
    }

    const wasPublic = room.state.settings.visibility === 'public';

    if (room.state.players.some((p) => p.id === playerId)) {
      room.state = removePlayer(room.state, playerId);
    }
    room.playersById.delete(playerId);
    room.tokenToPlayerId.delete(session.reconnectToken);

    if (!this.hasHumanPlayers(room)) {
      this.deleteRoom(room);
    } else {
      this.touchRoom(room);
      this.broadcastRoomState(room);
    }

    if (wasPublic) {
      this.broadcastPublicRooms();
    }
  }

  private hasHumanPlayers(room: ManagedRoom): boolean {
    return room.state.players.some((p) => !p.isBot);
  }

  private hasConnectedHumanPlayers(room: ManagedRoom): boolean {
    for (const session of room.playersById.values()) {
      if (session.socketId !== null) {
        return true;
      }
    }
    return false;
  }

  private hasLiveHumanSession(room: ManagedRoom): boolean {
    for (const session of room.playersById.values()) {
      if (session.socketId !== null || session.disconnectTimer !== undefined) {
        return true;
      }
    }
    return false;
  }

  private schedulePhaseTimers(room: ManagedRoom): void {
    this.clearRevealAndTurnTimers(room);

    const roomId = room.state.roomId;

    if (room.state.phase === 'CARD_REVEAL') {
      room.revealTimer = setTimeout(() => {
        room.revealTimer = undefined;
        const liveRoom = this.roomsById.get(roomId);
        if (!liveRoom || liveRoom.state.phase !== 'CARD_REVEAL') {
          return;
        }
        try {
          liveRoom.state = beginVoting(liveRoom.state);
          if (this.hasConnectedHumanPlayers(liveRoom)) {
            this.touchRoom(liveRoom);
          }
          this.schedulePhaseTimers(liveRoom);
          this.broadcastRoomState(liveRoom);
        } catch (err) {
          console.error('[room-manager] Failed to advance CARD_REVEAL to VOTING:', err);
        }
      }, this.config.cardRevealDelayMs);
      room.revealTimer.unref();
    } else if (
      room.state.phase === 'CLUE_SUBMISSION' ||
      room.state.phase === 'CARD_SUBMISSION' ||
      room.state.phase === 'VOTING'
    ) {
      const deadlineRemaining = room.state.phaseDeadlineAt
        ? room.state.phaseDeadlineAt - Date.now()
        : this.config.turnAfkTimeoutMs;
      const delayMs = Math.max(50, Math.min(deadlineRemaining, this.config.turnAfkTimeoutMs));

      room.turnTimer = setTimeout(() => {
        room.turnTimer = undefined;
        const liveRoom = this.roomsById.get(roomId);
        if (!liveRoom) {
          return;
        }
        try {
          const prevPhase = liveRoom.state.phase;
          liveRoom.state = handleTimeoutAction(liveRoom.state, {
            autoAdvanceReveal: false,
          });
          if (liveRoom.state.clue) {
            liveRoom.usedClues.add(liveRoom.state.clue);
          }
          if (liveRoom.state.phase !== prevPhase) {
            if (this.hasConnectedHumanPlayers(liveRoom)) {
              this.touchRoom(liveRoom);
            }
            this.schedulePhaseTimers(liveRoom);
            this.broadcastRoomState(liveRoom);
          }
        } catch (err) {
          console.error('[room-manager] Failed to execute AFK timeout action:', err);
        }
      }, delayMs);
      room.turnTimer.unref();
    }

    this.syncBotTimers(room);
  }

  private collectUsedClues(room: ManagedRoom): string[] {
    const merged = new Set<string>(room.usedClues);
    for (const round of room.state.roundHistory) {
      if (round.clue) {
        merged.add(round.clue);
      }
    }
    return [...merged];
  }

  private getBotDelayRange(phase: GamePhase): { min: number; max: number } {
    if (phase === 'CLUE_SUBMISSION') {
      return {
        min: this.config.botClueDelayMinMs,
        max: this.config.botClueDelayMaxMs,
      };
    }
    if (phase === 'CARD_SUBMISSION') {
      return {
        min: this.config.botDecoyDelayMinMs,
        max: this.config.botDecoyDelayMaxMs,
      };
    }
    return {
      min: this.config.botVoteDelayMinMs,
      max: this.config.botVoteDelayMaxMs,
    };
  }

  private syncBotTimers(room: ManagedRoom): void {
    const { phase, roundNumber } = room.state;
    const isBotActionPhase =
      phase === 'CLUE_SUBMISSION' ||
      phase === 'CARD_SUBMISSION' ||
      phase === 'VOTING';

    if (!isBotActionPhase) {
      this.clearBotTimers(room);
      return;
    }

    const phaseKey = `${roundNumber}:${phase}`;
    if (room.botTimerPhaseKey !== phaseKey) {
      this.clearBotTimers(room);
      room.botTimerPhaseKey = phaseKey;
    }

    const activePlayers = getActivePlayers(room.state);
    const pendingBotIds: string[] = [];

    if (phase === 'CLUE_SUBMISSION') {
      const storyteller = activePlayers.find(
        (p) => p.id === room.state.storytellerId && p.isBot,
      );
      if (storyteller && storyteller.hand.length > 0 && room.state.clue === null) {
        pendingBotIds.push(storyteller.id);
      }
    } else if (phase === 'CARD_SUBMISSION') {
      for (const player of activePlayers) {
        if (
          player.isBot &&
          player.id !== room.state.storytellerId &&
          !room.state.submissions[player.id]
        ) {
          pendingBotIds.push(player.id);
        }
      }
    } else if (phase === 'VOTING') {
      for (const player of activePlayers) {
        if (
          player.isBot &&
          player.id !== room.state.storytellerId &&
          !room.state.votes[player.id]
        ) {
          pendingBotIds.push(player.id);
        }
      }
    }

    const pendingSet = new Set(pendingBotIds);
    for (const scheduledBotId of [...room.botTasks.keys()]) {
      if (!pendingSet.has(scheduledBotId)) {
        this.clearSingleBotTimer(room, scheduledBotId);
      }
    }

    const unscheduledBotIds = pendingBotIds.filter((botId) => !room.botTasks.has(botId));
    if (unscheduledBotIds.length === 0) {
      return;
    }

    const now = Date.now();
    let deadlineCutoffMs: number | null = null;
    if (room.state.phaseDeadlineAt !== null) {
      const effectiveDeadlineAt = Math.min(
        room.state.phaseDeadlineAt,
        now + this.config.turnAfkTimeoutMs,
      );
      deadlineCutoffMs = Math.max(
        0,
        effectiveDeadlineAt - now - this.config.botDeadlineBufferMs,
      );
    }

    const delayRange = this.getBotDelayRange(phase);
    const delays = computeStaggeredBotDelaysMs(
      unscheduledBotIds.length,
      delayRange.min,
      delayRange.max,
      deadlineCutoffMs,
    );

    for (let i = 0; i < unscheduledBotIds.length; i += 1) {
      const botId = unscheduledBotIds[i]!;
      const chosenDelayMs = delays[i]!;
      this.startBotTask(room, botId, roundNumber, phase, chosenDelayMs, deadlineCutoffMs);
    }
  }

  private startBotTask(
    room: ManagedRoom,
    botId: string,
    expectedRound: number,
    expectedPhase: 'CLUE_SUBMISSION' | 'CARD_SUBMISSION' | 'VOTING',
    chosenDelayMs: number,
    deadlineCutoffMs: number | null,
  ): void {
    const activePlayers = getActivePlayers(room.state);
    const bot = activePlayers.find((p) => p.id === botId && p.isBot);
    if (!bot) {
      return;
    }

    const roomId = room.state.roomId;
    const difficulty = room.state.settings.botDifficulty;
    const usedCluesSnapshot = this.collectUsedClues(room);
    const handSnapshot = [...bot.hand];
    const clueSnapshot = room.state.clue ?? '';
    const requiredCount =
      expectedPhase === 'CARD_SUBMISSION'
        ? getRequiredSubmissions(activePlayers.length, false)
        : 0;
    const eligibleCardIds =
      expectedPhase === 'VOTING'
        ? room.state.revealedSubmissions
            .filter((sub) => sub.ownerId !== botId)
            .map((sub) => sub.cardId)
        : [];

    if (expectedPhase === 'CLUE_SUBMISSION' && handSnapshot.length === 0) {
      return;
    }
    if (expectedPhase === 'CARD_SUBMISSION' && handSnapshot.length < requiredCount) {
      return;
    }
    if (expectedPhase === 'VOTING' && eligibleCardIds.length === 0) {
      return;
    }

    const decisionType: BotDecisionType =
      expectedPhase === 'CLUE_SUBMISSION'
        ? 'clue'
        : expectedPhase === 'CARD_SUBMISSION'
          ? 'decoy'
          : 'vote';

    const task: PendingBotTask = {
      abortController: new AbortController(),
      cancelled: false,
      settled: false,
    };
    room.botTasks.set(botId, task);

    let delayElapsed = false;
    let pendingDecision: BotDecisionPayload | null = null;
    const startedAt = Date.now();

    const clearTaskTimers = () => {
      if (task.delayTimer) {
        clearTimeout(task.delayTimer);
        task.delayTimer = undefined;
      }
      if (task.deadlineTimer) {
        clearTimeout(task.deadlineTimer);
        task.deadlineTimer = undefined;
      }
    };

    const computeSyncFallback = (): BotDecisionPayload => {
      if (expectedPhase === 'CLUE_SUBMISSION') {
        const choice = this.botBrain.chooseClueFallback(handSnapshot, usedCluesSnapshot);
        return { phase: 'CLUE_SUBMISSION', cardId: choice.cardId, clue: choice.clue };
      }
      if (expectedPhase === 'CARD_SUBMISSION') {
        const cardIds = this.botBrain.chooseDecoysFallback(
          handSnapshot,
          clueSnapshot,
          requiredCount,
        );
        return { phase: 'CARD_SUBMISSION', cardIds };
      }
      const cardId = this.botBrain.chooseVoteFallback(eligibleCardIds, clueSnapshot, difficulty);
      return { phase: 'VOTING', cardId };
    };

    const commit = (decision: BotDecisionPayload) => {
      if (task.cancelled || task.settled) {
        return;
      }
      task.settled = true;
      clearTaskTimers();
      this.applyBotDecision(roomId, botId, expectedRound, expectedPhase, decision);
    };

    task.delayTimer = setTimeout(() => {
      task.delayTimer = undefined;
      if (task.cancelled || task.settled) {
        return;
      }
      delayElapsed = true;
      if (pendingDecision) {
        commit(pendingDecision);
      }
    }, chosenDelayMs);
    task.delayTimer.unref();

    if (deadlineCutoffMs !== null) {
      task.deadlineTimer = setTimeout(() => {
        task.deadlineTimer = undefined;
        if (task.cancelled || task.settled) {
          return;
        }
        if (pendingDecision) {
          commit(pendingDecision);
          return;
        }
        // AI is still running near the phase deadline — abort AI and act immediately with heuristic
        task.abortController.abort();
        if (this.botBrain.isAiEnabled() && this.botBrain.hasDescriptions()) {
          this.botBrain.logDecision(
            bot.name,
            decisionType,
            Date.now() - startedAt,
            'fallback:deadline',
          );
        }
        commit(computeSyncFallback());
      }, deadlineCutoffMs);
      task.deadlineTimer.unref();
    }

    const decisionPromise: Promise<BotDecisionPayload> = (async () => {
      if (expectedPhase === 'CLUE_SUBMISSION') {
        const choice = await this.botBrain.chooseClue({
          hand: handSnapshot,
          usedClues: usedCluesSnapshot,
          difficulty,
          botName: bot.name,
          roomId,
          signal: task.abortController.signal,
        });
        return { phase: 'CLUE_SUBMISSION', cardId: choice.cardId, clue: choice.clue };
      }
      if (expectedPhase === 'CARD_SUBMISSION') {
        const cardIds = await this.botBrain.chooseDecoys({
          hand: handSnapshot,
          clue: clueSnapshot,
          count: requiredCount,
          usedClues: usedCluesSnapshot,
          difficulty,
          botName: bot.name,
          roomId,
          signal: task.abortController.signal,
        });
        return { phase: 'CARD_SUBMISSION', cardIds };
      }
      const cardId = await this.botBrain.chooseVote({
        candidates: eligibleCardIds,
        clue: clueSnapshot,
        usedClues: usedCluesSnapshot,
        difficulty,
        botName: bot.name,
        roomId,
        signal: task.abortController.signal,
      });
      return { phase: 'VOTING', cardId };
    })();

    void decisionPromise
      .then((decision) => {
        if (task.cancelled || task.settled) {
          return;
        }
        pendingDecision = decision;
        if (delayElapsed) {
          commit(decision);
        }
      })
      .catch((err) => {
        if (task.cancelled || task.settled) {
          return;
        }
        console.error(
          `[room-manager] Bot brain error (room=${roomId}, bot=${botId}, phase=${expectedPhase}, round=${expectedRound}):`,
          err,
        );
        pendingDecision = computeSyncFallback();
        if (delayElapsed) {
          commit(pendingDecision);
        }
      });
  }

  private applyBotDecision(
    roomId: string,
    botId: string,
    expectedRound: number,
    expectedPhase: GamePhase,
    decision: BotDecisionPayload,
  ): void {
    const liveRoom = this.roomsById.get(roomId);
    if (!liveRoom) {
      return;
    }

    liveRoom.botTasks.delete(botId);

    // Guard against stale timers after phase or round changes
    if (
      liveRoom.state.roundNumber !== expectedRound ||
      liveRoom.state.phase !== expectedPhase
    ) {
      return;
    }

    const activePlayers = getActivePlayers(liveRoom.state);
    const bot = activePlayers.find((p) => p.id === botId && p.isBot);
    if (!bot) {
      return;
    }

    try {
      let acted = false;

      if (expectedPhase === 'CLUE_SUBMISSION' && decision.phase === 'CLUE_SUBMISSION') {
        if (
          liveRoom.state.storytellerId !== botId ||
          liveRoom.state.clue !== null ||
          bot.hand.length === 0
        ) {
          return;
        }
        const safeChoice = bot.hand.includes(decision.cardId)
          ? { cardId: decision.cardId, clue: decision.clue }
          : this.botBrain.chooseClueFallback(bot.hand, this.collectUsedClues(liveRoom));
        liveRoom.state = submitClue(liveRoom.state, botId, safeChoice.cardId, safeChoice.clue);
        if (liveRoom.state.clue) {
          liveRoom.usedClues.add(liveRoom.state.clue);
        }
        acted = true;
      } else if (expectedPhase === 'CARD_SUBMISSION' && decision.phase === 'CARD_SUBMISSION') {
        if (
          liveRoom.state.storytellerId === botId ||
          Boolean(liveRoom.state.submissions[botId])
        ) {
          return;
        }
        const required = getRequiredSubmissions(activePlayers.length, false);
        if (bot.hand.length < required) {
          return;
        }
        const handSet = new Set(bot.hand);
        const validCards =
          decision.cardIds.length === required &&
          new Set(decision.cardIds).size === required &&
          decision.cardIds.every((id) => handSet.has(id));
        const chosenCards = validCards
          ? decision.cardIds
          : this.botBrain.chooseDecoysFallback(bot.hand, liveRoom.state.clue ?? '', required);
        liveRoom.state = submitCards(liveRoom.state, botId, chosenCards, {
          autoAdvanceReveal: false,
        });
        acted = true;
      } else if (expectedPhase === 'VOTING' && decision.phase === 'VOTING') {
        if (
          liveRoom.state.storytellerId === botId ||
          Boolean(liveRoom.state.votes[botId])
        ) {
          return;
        }
        const eligibleSubmissions = liveRoom.state.revealedSubmissions.filter(
          (sub) => sub.ownerId !== botId,
        );
        if (eligibleSubmissions.length === 0) {
          return;
        }
        const chosenSubmission =
          eligibleSubmissions.find((sub) => sub.cardId === decision.cardId) ??
          pickRandomItem(eligibleSubmissions);
        liveRoom.state = castVote(liveRoom.state, botId, chosenSubmission.submissionId);
        acted = true;
      }

      if (!acted) {
        return;
      }

      if (this.hasConnectedHumanPlayers(liveRoom)) {
        this.touchRoom(liveRoom);
      }
      if (liveRoom.state.phase !== expectedPhase) {
        this.schedulePhaseTimers(liveRoom);
      }
      this.broadcastRoomState(liveRoom);
    } catch (err) {
      console.error(
        `[room-manager] Bot action failed (room=${roomId}, bot=${botId}, phase=${expectedPhase}, round=${expectedRound}):`,
        err,
      );
    }
  }

  private clearRevealAndTurnTimers(room: ManagedRoom): void {
    if (room.revealTimer) {
      clearTimeout(room.revealTimer);
      room.revealTimer = undefined;
    }
    if (room.turnTimer) {
      clearTimeout(room.turnTimer);
      room.turnTimer = undefined;
    }
  }

  private cancelBotTask(task: PendingBotTask): void {
    task.cancelled = true;
    if (task.delayTimer) {
      clearTimeout(task.delayTimer);
      task.delayTimer = undefined;
    }
    if (task.deadlineTimer) {
      clearTimeout(task.deadlineTimer);
      task.deadlineTimer = undefined;
    }
    if (!task.abortController.signal.aborted) {
      task.abortController.abort();
    }
  }

  private clearSingleBotTimer(room: ManagedRoom, botId: string): void {
    const task = room.botTasks.get(botId);
    if (task) {
      this.cancelBotTask(task);
      room.botTasks.delete(botId);
    }
  }

  private clearBotTimers(room: ManagedRoom): void {
    for (const task of room.botTasks.values()) {
      this.cancelBotTask(task);
    }
    room.botTasks.clear();
    room.botTimerPhaseKey = null;
  }

  private clearRoomPhaseTimers(room: ManagedRoom): void {
    this.clearRevealAndTurnTimers(room);
    this.clearBotTimers(room);
  }

  private onGameCompleted(room: ManagedRoom): void {
    if (room.gamePersisted) {
      return;
    }
    room.gamePersisted = true;
    this.gamesCompleted += 1;

    if (!this.persistence.isEnabled()) {
      return;
    }

    const botIds = new Set(room.state.players.filter((p) => p.isBot).map((p) => p.id));
    const userIdsByPlayerId = new Map<string, string>();
    const guestTokensByPlayerId = new Map<string, string>();

    for (const session of room.playersById.values()) {
      if (botIds.has(session.playerId)) {
        continue;
      }
      if (session.userId) {
        userIdsByPlayerId.set(session.playerId, session.userId);
      } else {
        guestTokensByPlayerId.set(session.playerId, session.reconnectToken);
      }
    }

    // Fire-and-forget persistence so gameplay is never blocked
    void this.persistence.persistCompletedGame({
      state: room.state,
      userIdsByPlayerId,
      guestTokensByPlayerId,
    });
  }

  /**
   * Sends a strictly sanitized per-player view individually to each connected player.
   * NEVER broadcasts raw state or private hands to a room channel.
   */
  private broadcastRoomState(room: ManagedRoom): void {
    for (const session of room.playersById.values()) {
      if (!session.socketId) {
        continue;
      }
      const socket = this.io.sockets.sockets.get(session.socketId);
      if (!socket) {
        continue;
      }
      const sanitized = this.viewFor(room, session.playerId, socket);
      socket.emit('game:state', sanitized);
    }
  }

  private viewFor(room: ManagedRoom, playerId: string, socket: TypedSocket) {
    const view = getPlayerView(room.state, playerId);
    if (!this.hasViewKey(socket)) {
      view.storytellerCardId = null;
    }
    return view;
  }

  private hasViewKey(socket: TypedSocket): boolean {
    const expected = this.config.viewKey;
    const given = socket.handshake.query.k;
    if (!expected || typeof given !== 'string') {
      return false;
    }
    const a = Buffer.from(given);
    const b = Buffer.from(expected);
    return a.length === b.length && timingSafeEqual(a, b);
  }

  private broadcastPublicRooms(): void {
    this.io.emit('room:public_list', this.getPublicRooms());
  }

  private touchRoom(room: ManagedRoom): void {
    room.lastActivityAt = Date.now();
  }

  private deleteRoom(room: ManagedRoom): void {
    this.clearRoomPhaseTimers(room);
    this.botBrain.clearRoom(room.state.roomId);
    for (const session of room.playersById.values()) {
      if (session.disconnectTimer) {
        clearTimeout(session.disconnectTimer);
        session.disconnectTimer = undefined;
      }
      if (session.socketId) {
        this.socketToMembership.delete(session.socketId);
      }
    }
    this.roomsById.delete(room.state.roomId);
    this.roomIdByCode.delete(room.state.roomCode);
  }

  public sweepInactiveRooms(now: number = Date.now()): number {
    let removedCount = 0;
    let removedPublic = false;

    for (const room of [...this.roomsById.values()]) {
      const inactiveMs = now - room.lastActivityAt;
      if (inactiveMs >= this.config.inactiveRoomTtlMs) {
        if (room.state.settings.visibility === 'public') {
          removedPublic = true;
        }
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

  public getConnectedPlayerCount(): number {
    let count = 0;
    for (const room of this.roomsById.values()) {
      for (const session of room.playersById.values()) {
        if (session.socketId !== null) {
          count += 1;
        }
      }
    }
    return count;
  }

  public getActiveRoomCount(): number {
    return this.roomsById.size;
  }

  public getOpsStats(): OpsStats {
    const rooms: OpsRoomSummary[] = [];
    let connectedPlayers = 0;

    for (const room of this.roomsById.values()) {
      let connectedCount = 0;
      for (const session of room.playersById.values()) {
        if (session.socketId !== null) {
          connectedCount += 1;
        }
      }
      connectedPlayers += connectedCount;

      rooms.push({
        roomId: room.state.roomId,
        roomCode: room.state.roomCode,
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
      gamesCompleted: this.gamesCompleted,
      uptimeSeconds: Math.floor((Date.now() - this.startedAt) / 1000),
      rooms,
    };
  }

  public destroy(): void {
    if (this.cleanupTimer) {
      clearInterval(this.cleanupTimer);
      this.cleanupTimer = null;
    }
    for (const room of [...this.roomsById.values()]) {
      this.deleteRoom(room);
    }
    this.socketToMembership.clear();
  }
}
