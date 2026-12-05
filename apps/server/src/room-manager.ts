import { randomBytes, randomUUID } from 'node:crypto';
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
import type { BotBrain, BotDecisionType } from './bot-brain.js';
import {
  computeStaggeredBotDelaysMs,
  pickBotName,
  pickPreferredBotAvatar,
  pickRandomItem,
} from './bots.js';
import type { ServerConfig } from './config.js';
import {
  RATE_LIMIT_RULES,
  SlidingWindowRateLimiter,
  getClientIpFromHeaders,
  timingSafeTokenMatch,
  type RateLimitRule,
} from './rate-limiter.js';
import { captureServerException } from './sentry.js';
import { isValidUuid, type GamePersistence } from './supabase.js';

const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ROOM_CODE_LENGTH = 6;
const MIN_BOT_AI_REMAINING_MS = 100;
const REDACTED_ROOM_CODE = '[REDACTED]';

export type TypedIO = Server<ClientToServerEvents, ServerToClientEvents>;
export type TypedSocket = Socket<ClientToServerEvents, ServerToClientEvents>;

interface ManagedPlayerSession {
  playerId: string;
  reconnectToken: string;
  socketId: string | null;
  userId?: string;
  disconnectTimer?: ReturnType<typeof setTimeout>;
  graceExpired: boolean;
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
  creatorIp: string;
  createdAt: number;
  lastActivityAt: number;
  playersById: Map<string, ManagedPlayerSession>;
  tokenToPlayerId: Map<string, string>;
  hostTransferTimer?: ReturnType<typeof setTimeout>;
  revealTimer?: ReturnType<typeof setTimeout>;
  turnTimer?: ReturnType<typeof setTimeout>;
  turnTimerKey: string | null;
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
  botBrain: BotBrain;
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
  captureServerException(err);
  console.error('[room-manager] Unexpected error:', err);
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
  private readonly inflightPersistence = new Set<Promise<void>>();

  private readonly startedAt = Date.now();
  private gamesCompleted = 0;
  private cleanupTimer: ReturnType<typeof setInterval> | null = null;

  constructor(options: RoomManagerOptions) {
    this.io = options.io;
    this.deckCardIds = [...options.deckCardIds];
    this.config = options.config;
    this.persistence = options.persistence;
    this.rateLimiter = options.rateLimiter ?? new SlidingWindowRateLimiter();
    this.botBrain = options.botBrain;

    this.cleanupTimer = setInterval(() => {
      try {
        this.sweepInactiveRooms();
        this.rateLimiter.cleanup();
      } catch (err) {
        captureServerException(err);
        console.error('[room-manager] Cleanup sweep failed:', err);
      }
    }, this.config.cleanupIntervalMs);
    this.cleanupTimer.unref();
  }

  private socketRoomChannel(roomId: string): string {
    return `room:${roomId}`;
  }

  private getClientIp(socket: TypedSocket): string {
    return getClientIpFromHeaders(
      socket.handshake.headers,
      socket.handshake.address,
      socket.id,
    );
  }

  private extractAuthenticatedUserId(socket: TypedSocket): string | undefined {
    // Set by the connection middleware only after the Supabase access token was verified.
    const userId: unknown = socket.data.userId;
    return isValidUuid(userId) ? userId : undefined;
  }

  private resolveViewKeyGrant(socket: TypedSocket): boolean {
    const expected = this.config.viewKey;
    const auth = socket.handshake.auth as Record<string, unknown> | undefined;
    const given = auth?.k;
    if (!expected || typeof given !== 'string' || given.length === 0) {
      return false;
    }

    const failureKey = `view_key_fail:${this.getClientIp(socket)}`;
    if (
      this.rateLimiter.isLimited(
        failureKey,
        RATE_LIMIT_RULES.viewKeyFailed.limit,
        RATE_LIMIT_RULES.viewKeyFailed.windowMs,
      )
    ) {
      return false;
    }

    if (timingSafeTokenMatch(expected, given)) {
      return true;
    }

    this.rateLimiter.consume(
      failureKey,
      RATE_LIMIT_RULES.viewKeyFailed.limit,
      RATE_LIMIT_RULES.viewKeyFailed.windowMs,
    );
    return false;
  }

  private checkRateLimit(
    key: string,
    rule: RateLimitRule,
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

  private checkInRoomRateLimit(
    socket: TypedSocket,
    category: string,
    playerRule: RateLimitRule,
    ipRule: RateLimitRule,
  ): { ok: false; error: string; code: string } | null {
    const membership = this.socketToMembership.get(socket.id);
    if (membership) {
      const playerErr = this.checkRateLimit(
        `${category}:player:${membership.playerId}`,
        playerRule,
      );
      if (playerErr) {
        return playerErr;
      }
    }
    return this.checkRateLimit(`${category}:ip:${this.getClientIp(socket)}`, ipRule);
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

  public attachSocket(socket: TypedSocket): void {
    // Evaluate the private view key once per connection so failed attempts are counted once per socket.
    socket.data.hasViewKey = this.resolveViewKeyGrant(socket);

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
      const rateErr = this.checkRateLimit(
        `room_list_public:${this.getClientIp(socket)}`,
        RATE_LIMIT_RULES.roomListPublic,
      );
      if (rateErr) {
        safeAck(ack, rateErr);
        return;
      }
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
          const beforePlayer = room.state.players.find((p) => p.id === playerId);
          const wasHost = beforePlayer?.isHost === true;
          const prevName = beforePlayer?.name;
          const prevAvatar = beforePlayer?.avatar;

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

          const afterPlayer = room.state.players.find((p) => p.id === playerId);
          const hostProfileChanged =
            wasHost &&
            (afterPlayer?.name !== prevName || afterPlayer?.avatar !== prevAvatar);
          if (room.state.settings.visibility === 'public' && hostProfileChanged) {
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
          const wasPublic = room.state.settings.visibility === 'public';
          room.state = nextRound(room.state, playerId);
          this.touchRoom(room);
          this.schedulePhaseTimers(room);

          if (room.state.phase === 'GAME_RESULTS') {
            const roomSurvived = this.handleEnteredGameResults(room);
            if (!roomSurvived) {
              if (wasPublic) {
                this.broadcastPublicRooms();
              }
              return;
            }
          }

          this.broadcastRoomState(room);
          if (wasPublic) {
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
          this.pruneExpiredGhosts(room);
          room.state = playAgain(room.state, playerId, this.deckCardIds);
          room.gamePersisted = false;
          room.usedClues.clear();
          this.botBrain.clearRoom(room.state.roomId);
          this.clearRoomPhaseTimers(room);
          this.ensureConnectedHost(room);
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
    const clientIp = this.getClientIp(socket);
    const rateErr = this.checkRateLimit(
      `room_create:${clientIp}`,
      RATE_LIMIT_RULES.roomCreate,
    );
    if (rateErr) {
      safeAck(ack, rateErr);
      return;
    }

    try {
      const parsed = parsePayload(createRoomSchema, rawPayload);

      if (this.roomsById.size >= this.config.maxActiveRooms) {
        safeAck(ack, {
          ok: false,
          error: 'The realm is currently at full capacity. Please try again shortly.',
          code: 'SERVER_ROOM_LIMIT',
        });
        return;
      }

      if (this.countActiveRoomsForIp(clientIp) >= this.config.maxActiveRoomsPerIp) {
        safeAck(ack, {
          ok: false,
          error: 'Too many active rooms from your network. Close an existing table first.',
          code: 'TOO_MANY_ROOMS',
        });
        return;
      }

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
        graceExpired: false,
      };

      const room: ManagedRoom = {
        state,
        creatorIp: clientIp,
        createdAt: now,
        lastActivityAt: now,
        playersById: new Map([[playerId, session]]),
        tokenToPlayerId: new Map([[reconnectToken, playerId]]),
        turnTimerKey: null,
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

      // 1. Reconnection via persistent reconnectToken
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

      // 2. Same verified signed-in account already seated in this room -> reattach instead of duplicating
      const verifiedUserId = this.extractAuthenticatedUserId(socket);
      if (verifiedUserId) {
        for (const [existingPlayerId, existingSession] of room.playersById.entries()) {
          if (
            existingSession.userId === verifiedUserId &&
            room.state.players.some((p) => p.id === existingPlayerId)
          ) {
            this.reattachPlayerSession(socket, room, existingPlayerId, existingSession, ack);
            return;
          }
        }
      }

      // 3. Same socket re-joining its current room -> reattach cleanly instead of leaving/deleting the room
      const currentMembership = this.socketToMembership.get(socket.id);
      if (currentMembership && currentMembership.roomId === roomId) {
        const existingSession = room.playersById.get(currentMembership.playerId);
        if (
          existingSession &&
          room.state.players.some((p) => p.id === currentMembership.playerId)
        ) {
          this.reattachPlayerSession(
            socket,
            room,
            currentMembership.playerId,
            existingSession,
            ack,
          );
          return;
        }
      }

      // Fresh join flow
      this.leaveCurrentRoomIfAny(socket);

      // Re-verify the target room still exists after leaving any previous room
      const liveRoom = this.roomsById.get(roomId);
      if (!liveRoom) {
        safeAck(ack, {
          ok: false,
          error: `Room ${parsed.roomCode} was not found.`,
          code: 'ROOM_NOT_FOUND',
        });
        return;
      }

      const playerId = randomUUID();
      const reconnectToken = generateReconnectToken();

      liveRoom.state = addPlayer(liveRoom.state, {
        id: playerId,
        name: parsed.playerName,
        avatar: resolveDistinctAvatar(parsed.avatar, liveRoom.state.players),
      });

      const session: ManagedPlayerSession = {
        playerId,
        reconnectToken,
        socketId: socket.id,
        userId: verifiedUserId,
        graceExpired: false,
      };

      liveRoom.playersById.set(playerId, session);
      liveRoom.tokenToPlayerId.set(reconnectToken, playerId);
      this.socketToMembership.set(socket.id, { roomId, playerId });
      void socket.join(this.socketRoomChannel(roomId));
      this.ensureConnectedHost(liveRoom);
      this.syncBotTimers(liveRoom);
      this.touchRoom(liveRoom);

      const sanitized = this.viewFor(liveRoom, playerId, socket);

      socket.emit('player:session', {
        playerId,
        reconnectToken,
        roomId,
        roomCode: liveRoom.state.roomCode,
      });

      this.broadcastRoomState(liveRoom);
      if (liveRoom.state.settings.visibility === 'public') {
        this.broadcastPublicRooms();
      }

      safeAck(ack, {
        ok: true,
        data: {
          roomId,
          roomCode: liveRoom.state.roomCode,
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

    // If this socket was in a different room or seat, leave it first
    const currentMembership = this.socketToMembership.get(socket.id);
    if (
      currentMembership &&
      (currentMembership.roomId !== roomId ||
        currentMembership.playerId !== existingPlayerId)
    ) {
      this.leaveCurrentRoomIfAny(socket);
      if (!this.roomsById.has(roomId)) {
        safeAck(ack, {
          ok: false,
          error: `Room ${room.state.roomCode} was not found.`,
          code: 'ROOM_NOT_FOUND',
        });
        return;
      }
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

    // Rotate reconnectToken on every reattach so leaked/old tokens cannot be reused
    const oldToken = existingSession.reconnectToken;
    const newToken = generateReconnectToken();
    room.tokenToPlayerId.delete(oldToken);
    existingSession.reconnectToken = newToken;
    room.tokenToPlayerId.set(newToken, existingPlayerId);

    existingSession.socketId = socket.id;
    existingSession.graceExpired = false;
    // Unconditionally sync account binding with the reattaching socket (clears userId on sign-out)
    existingSession.userId = this.extractAuthenticatedUserId(socket);

    this.socketToMembership.set(socket.id, {
      roomId,
      playerId: existingPlayerId,
    });
    void socket.join(this.socketRoomChannel(roomId));

    room.state = setPlayerConnected(room.state, existingPlayerId, true);
    const hostChanged = this.ensureConnectedHost(room);
    this.syncBotTimers(room);
    this.touchRoom(room);

    const sanitized = this.viewFor(room, existingPlayerId, socket);

    socket.emit('player:session', {
      playerId: existingPlayerId,
      reconnectToken: newToken,
      roomId,
      roomCode: room.state.roomCode,
    });

    this.broadcastRoomState(room);
    if (hostChanged && room.state.settings.visibility === 'public') {
      this.broadcastPublicRooms();
    }

    safeAck(ack, {
      ok: true,
      data: {
        roomId,
        roomCode: room.state.roomCode,
        playerId: existingPlayerId,
        reconnectToken: newToken,
        state: sanitized,
      },
    });
  }

  private handleLeaveRoom(
    socket: TypedSocket,
    ack?: (res: AckResponse<void>) => void,
  ): void {
    const rateErr = this.checkRateLimit(
      `room_leave:${this.getClientIp(socket)}`,
      RATE_LIMIT_RULES.roomLeave,
    );
    if (rateErr) {
      safeAck(ack, rateErr);
      return;
    }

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
    const rateErr = this.checkInRoomRateLimit(
      socket,
      'game_action',
      RATE_LIMIT_RULES.gameAction,
      RATE_LIMIT_RULES.gameActionIp,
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
      const targetWasHost =
        room.state.players.find((p) => p.id === parsed.targetPlayerId)?.isHost === true;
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

      if (targetWasHost) {
        this.clearHostTransferTimer(room);
      }

      if (!this.hasLiveHuman(room)) {
        this.deleteRoom(room);
      } else {
        this.ensureConnectedHost(room);
        this.touchRoom(room);
        this.schedulePhaseTimers(room);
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
    const rateErr = this.checkInRoomRateLimit(
      socket,
      'bot_manage',
      RATE_LIMIT_RULES.botManage,
      RATE_LIMIT_RULES.botManageIp,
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
    const rateErr = this.checkInRoomRateLimit(
      socket,
      'bot_manage',
      RATE_LIMIT_RULES.botManage,
      RATE_LIMIT_RULES.botManageIp,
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
    const rateErr = this.checkInRoomRateLimit(
      socket,
      'chat',
      RATE_LIMIT_RULES.chat,
      RATE_LIMIT_RULES.chatIp,
    );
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
    const rateErr = this.checkInRoomRateLimit(
      socket,
      'game_action',
      RATE_LIMIT_RULES.gameAction,
      RATE_LIMIT_RULES.gameActionIp,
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
    const prevPhase = room.state.phase;
    const leaverWasHost =
      room.state.players.find((p) => p.id === membership.playerId)?.isHost === true;

    if (room.state.players.some((p) => p.id === membership.playerId)) {
      room.state = removePlayer(room.state, membership.playerId);
    }

    if (session) {
      room.playersById.delete(membership.playerId);
      room.tokenToPlayerId.delete(session.reconnectToken);
    }

    if (leaverWasHost) {
      this.clearHostTransferTimer(room);
    }

    if (prevPhase !== 'GAME_RESULTS' && room.state.phase === 'GAME_RESULTS') {
      const roomSurvived = this.handleEnteredGameResults(room);
      if (roomSurvived) {
        this.touchRoom(room);
        this.clearRoomPhaseTimers(room);
        this.broadcastRoomState(room);
      }
    } else if (!this.hasLiveHuman(room)) {
      this.deleteRoom(room);
    } else {
      this.ensureConnectedHost(room);
      this.touchRoom(room);
      this.schedulePhaseTimers(room);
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
    this.touchRoom(room);

    // Pause bot timers / abort in-flight AI immediately when no humans are connected.
    if (!this.hasConnectedHumanPlayers(room)) {
      this.clearBotTimers(room);
    }

    // Give a disconnecting host a short grace period to refresh before transferring host.
    const disconnectedPlayer = room.state.players.find((p) => p.id === membership.playerId);
    if (disconnectedPlayer?.isHost) {
      this.scheduleHostTransfer(room);
    }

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

  private clearHostTransferTimer(room: ManagedRoom): void {
    if (room.hostTransferTimer) {
      clearTimeout(room.hostTransferTimer);
      room.hostTransferTimer = undefined;
    }
  }

  private scheduleHostTransfer(room: ManagedRoom): void {
    this.clearHostTransferTimer(room);
    const roomId = room.state.roomId;
    const delayMs = Math.min(this.config.hostGraceMs, this.config.reconnectGraceMs);

    room.hostTransferTimer = setTimeout(() => {
      room.hostTransferTimer = undefined;
      const liveRoom = this.roomsById.get(roomId);
      if (!liveRoom) {
        return;
      }
      if (this.ensureConnectedHost(liveRoom)) {
        this.touchRoom(liveRoom);
        this.broadcastRoomState(liveRoom);
        if (liveRoom.state.settings.visibility === 'public') {
          this.broadcastPublicRooms();
        }
      }
    }, delayMs);
    room.hostTransferTimer.unref();
  }

  /**
   * Ensures the room's host is a connected non-spectator human whenever one is available,
   * unless the current non-spectator human host is within their short refresh grace window.
   */
  private ensureConnectedHost(room: ManagedRoom): boolean {
    const currentHost = room.state.players.find((p) => p.isHost);

    if (
      currentHost &&
      !currentHost.isBot &&
      !currentHost.isSpectator &&
      currentHost.isConnected
    ) {
      this.clearHostTransferTimer(room);
      return false;
    }

    // Let a recently dropped host keep their crown during the short host-grace window.
    if (
      currentHost &&
      !currentHost.isBot &&
      !currentHost.isSpectator &&
      room.hostTransferTimer !== undefined
    ) {
      return false;
    }

    const nextHost = room.state.players.find(
      (p) => !p.isBot && !p.isSpectator && p.isConnected,
    );
    if (!nextHost) {
      return false;
    }

    if (currentHost && currentHost.id !== nextHost.id) {
      currentHost.isHost = false;
    }
    nextHost.isHost = true;
    nextHost.isReady = true;
    this.clearHostTransferTimer(room);
    return true;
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

    session.graceExpired = true;

    const wasPublic = room.state.settings.visibility === 'public';
    const expiredPlayer = room.state.players.find((p) => p.id === playerId);
    if (expiredPlayer?.isHost) {
      this.clearHostTransferTimer(room);
    }

    // If no live (connected or in-grace) humans remain, delete the room regardless of phase.
    if (!this.hasLiveHuman(room)) {
      this.deleteRoom(room);
      if (wasPublic) {
        this.broadcastPublicRooms();
      }
      return;
    }

    const isPreOrPostGame =
      room.state.phase === 'WAITING_FOR_PLAYERS' ||
      room.state.phase === 'LOBBY' ||
      room.state.phase === 'GAME_RESULTS';

    // During an active game, keep the player's seat/hand so scoring stays intact
    // and AFK timeouts auto-play for them; still ensure host moves off an expired host.
    if (!isPreOrPostGame) {
      if (this.ensureConnectedHost(room)) {
        this.touchRoom(room);
        this.broadcastRoomState(room);
        if (wasPublic) {
          this.broadcastPublicRooms();
        }
      }
      return;
    }

    if (room.state.players.some((p) => p.id === playerId)) {
      room.state = removePlayer(room.state, playerId);
    }
    room.playersById.delete(playerId);
    room.tokenToPlayerId.delete(session.reconnectToken);

    if (!this.hasLiveHuman(room)) {
      this.deleteRoom(room);
    } else {
      this.ensureConnectedHost(room);
      this.touchRoom(room);
      this.broadcastRoomState(room);
    }

    if (wasPublic) {
      this.broadcastPublicRooms();
    }
  }

  private pruneExpiredGhosts(room: ManagedRoom): boolean {
    let removedAny = false;
    for (const [playerId, session] of [...room.playersById.entries()]) {
      if (session.socketId === null && session.graceExpired) {
        if (session.disconnectTimer) {
          clearTimeout(session.disconnectTimer);
          session.disconnectTimer = undefined;
        }
        room.playersById.delete(playerId);
        room.tokenToPlayerId.delete(session.reconnectToken);
        if (room.state.players.some((p) => p.id === playerId)) {
          room.state = removePlayer(room.state, playerId);
        }
        removedAny = true;
      }
    }
    return removedAny;
  }

  /**
   * Handles side effects of entering GAME_RESULTS: persists the game, removes expired ghost
   * players, ensures a connected host, and deletes the room if no live humans remain.
   * Returns true if the room still exists, false if it was deleted.
   */
  private handleEnteredGameResults(room: ManagedRoom): boolean {
    this.onGameCompleted(room);
    this.pruneExpiredGhosts(room);

    if (!this.hasLiveHuman(room)) {
      this.deleteRoom(room);
      return false;
    }

    this.ensureConnectedHost(room);
    return true;
  }

  private hasConnectedHumanPlayers(room: ManagedRoom): boolean {
    for (const session of room.playersById.values()) {
      if (session.socketId !== null) {
        return true;
      }
    }
    return false;
  }

  /**
   * Single room-liveness predicate: true when at least one human is connected or within
   * their reconnect grace window. Expired mid-game ghosts and bots never keep a room alive.
   */
  private hasLiveHuman(room: ManagedRoom): boolean {
    for (const session of room.playersById.values()) {
      if (session.socketId !== null || session.disconnectTimer !== undefined) {
        return true;
      }
    }
    return false;
  }

  private schedulePhaseTimers(room: ManagedRoom): void {
    const roomId = room.state.roomId;

    if (room.state.phase === 'CARD_REVEAL') {
      this.clearTurnTimer(room);
      if (!room.revealTimer) {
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
            captureServerException(err);
            console.error('[room-manager] Failed to advance CARD_REVEAL to VOTING:', err);
          }
        }, this.config.cardRevealDelayMs);
        room.revealTimer.unref();
      }
    } else if (
      room.state.phase === 'CLUE_SUBMISSION' ||
      room.state.phase === 'CARD_SUBMISSION' ||
      room.state.phase === 'VOTING'
    ) {
      this.clearRevealTimer(room);

      const nextTurnTimerKey = `${room.state.roundNumber}:${room.state.phase}:${room.state.phaseDeadlineAt ?? 'none'}`;
      if (!room.turnTimer || room.turnTimerKey !== nextTurnTimerKey) {
        this.clearTurnTimer(room);
        room.turnTimerKey = nextTurnTimerKey;

        // Honor phaseDeadlineAt without clamping below the deadline shown to clients.
        const delayMs =
          room.state.phaseDeadlineAt !== null
            ? Math.max(0, room.state.phaseDeadlineAt - Date.now())
            : this.config.turnAfkTimeoutMs;

        room.turnTimer = setTimeout(() => {
          room.turnTimer = undefined;
          room.turnTimerKey = null;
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
            captureServerException(err);
            console.error('[room-manager] Failed to execute AFK timeout action:', err);
          }
        }, delayMs);
        room.turnTimer.unref();
      }
    } else {
      this.clearRevealAndTurnTimers(room);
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

    if (!isBotActionPhase || !this.hasConnectedHumanPlayers(room)) {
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
      deadlineCutoffMs = Math.max(
        0,
        room.state.phaseDeadlineAt - now - this.config.botDeadlineBufferMs,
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
        const choice = this.botBrain.chooseClueFallback(handSnapshot, usedCluesSnapshot, difficulty);
        return { phase: 'CLUE_SUBMISSION', cardId: choice.cardId, clue: choice.clue };
      }
      if (expectedPhase === 'CARD_SUBMISSION') {
        const cardIds = this.botBrain.chooseDecoysFallback(
          handSnapshot,
          clueSnapshot,
          requiredCount,
          difficulty,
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

    // If too little time remains before the bot deadline, skip AI and commit the sync fallback.
    if (deadlineCutoffMs !== null && deadlineCutoffMs <= MIN_BOT_AI_REMAINING_MS) {
      if (this.botBrain.isAiEnabled() && this.botBrain.hasDescriptions()) {
        this.botBrain.logDecision(bot.name, decisionType, 0, 'fallback:deadline');
      }
      const fallbackDelayMs = Math.max(0, Math.min(chosenDelayMs, deadlineCutoffMs));
      task.delayTimer = setTimeout(() => {
        task.delayTimer = undefined;
        commit(computeSyncFallback());
      }, fallbackDelayMs);
      task.delayTimer.unref();
      return;
    }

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

    const aiTimeoutMs =
      deadlineCutoffMs !== null
        ? Math.min(this.config.botAiTimeoutMs, deadlineCutoffMs)
        : this.config.botAiTimeoutMs;

    const decisionPromise: Promise<BotDecisionPayload> = (async () => {
      if (expectedPhase === 'CLUE_SUBMISSION') {
        const choice = await this.botBrain.chooseClue({
          hand: handSnapshot,
          usedClues: usedCluesSnapshot,
          difficulty,
          botName: bot.name,
          roomId,
          signal: task.abortController.signal,
          timeoutMs: aiTimeoutMs,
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
          timeoutMs: aiTimeoutMs,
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
        timeoutMs: aiTimeoutMs,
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
        captureServerException(err);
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

    // Do not advance gameplay with bots while no human is connected.
    if (!this.hasConnectedHumanPlayers(liveRoom)) {
      return;
    }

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
          : this.botBrain.chooseClueFallback(
              bot.hand,
              this.collectUsedClues(liveRoom),
              liveRoom.state.settings.botDifficulty,
            );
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
          : this.botBrain.chooseDecoysFallback(
              bot.hand,
              liveRoom.state.clue ?? '',
              required,
              liveRoom.state.settings.botDifficulty,
            );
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
      captureServerException(err);
      console.error(
        `[room-manager] Bot action failed (room=${roomId}, bot=${botId}, phase=${expectedPhase}, round=${expectedRound}):`,
        err,
      );
    }
  }

  private clearRevealTimer(room: ManagedRoom): void {
    if (room.revealTimer) {
      clearTimeout(room.revealTimer);
      room.revealTimer = undefined;
    }
  }

  private clearTurnTimer(room: ManagedRoom): void {
    if (room.turnTimer) {
      clearTimeout(room.turnTimer);
      room.turnTimer = undefined;
    }
    room.turnTimerKey = null;
  }

  private clearRevealAndTurnTimers(room: ManagedRoom): void {
    this.clearRevealTimer(room);
    this.clearTurnTimer(room);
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
    // Skip persisting games aborted by departures before any round finished.
    if (
      room.state.gameEndReason === 'NOT_ENOUGH_PLAYERS' &&
      room.state.roundHistory.length < 1
    ) {
      return;
    }
    room.gamePersisted = true;
    this.gamesCompleted += 1;

    if (!this.persistence.isEnabled()) {
      return;
    }

    const botIds = new Set(room.state.players.filter((p) => p.isBot).map((p) => p.id));
    const userIdsByPlayerId = new Map<string, string>();

    for (const session of room.playersById.values()) {
      if (botIds.has(session.playerId)) {
        continue;
      }
      if (session.userId) {
        userIdsByPlayerId.set(session.playerId, session.userId);
      }
    }

    // Track in-flight persistence so graceful shutdown can drain it without blocking gameplay.
    const persistPromise = Promise.resolve(
      this.persistence.persistCompletedGame({
        state: room.state,
        userIdsByPlayerId,
      }),
    )
      .catch((err) => {
        captureServerException(err);
        console.error('[room-manager] Failed to persist completed game:', err);
      })
      .finally(() => {
        this.inflightPersistence.delete(persistPromise);
      });
    this.inflightPersistence.add(persistPromise);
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
    return getPlayerView(room.state, playerId, {
      includeStorytellerCard: socket.data.hasViewKey === true,
    });
  }

  private broadcastPublicRooms(): void {
    this.io.emit('room:public_list', this.getPublicRooms());
  }

  private touchRoom(room: ManagedRoom): void {
    room.lastActivityAt = Date.now();
  }

  private deleteRoom(room: ManagedRoom): void {
    this.clearRoomPhaseTimers(room);
    this.clearHostTransferTimer(room);
    this.botBrain.clearRoom(room.state.roomId);
    const channel = this.socketRoomChannel(room.state.roomId);
    for (const session of room.playersById.values()) {
      if (session.disconnectTimer) {
        clearTimeout(session.disconnectTimer);
        session.disconnectTimer = undefined;
      }
      if (session.socketId) {
        this.socketToMembership.delete(session.socketId);
        const socket = this.io.sockets.sockets.get(session.socketId);
        if (socket) {
          void socket.leave(channel);
        }
      }
    }
    this.roomsById.delete(room.state.roomId);
    this.roomIdByCode.delete(room.state.roomCode);
  }

  public notifyServerRestarting(): void {
    for (const room of this.roomsById.values()) {
      for (const session of room.playersById.values()) {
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

  public async drainPersistence(timeoutMs = 5_000): Promise<void> {
    if (this.inflightPersistence.size === 0) {
      return;
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        Promise.allSettled([...this.inflightPersistence]),
        new Promise<void>((resolve) => {
          timer = setTimeout(resolve, timeoutMs);
          timer.unref();
        }),
      ]);
    } finally {
      if (timer) {
        clearTimeout(timer);
      }
    }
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
        const channel = this.socketRoomChannel(room.state.roomId);
        for (const session of room.playersById.values()) {
          if (!session.socketId) {
            continue;
          }
          const socket = this.io.sockets.sockets.get(session.socketId);
          if (socket) {
            socket.emit('room:error', {
              code: 'ROOM_EXPIRED',
              message: 'This table closed due to inactivity.',
            });
            void socket.leave(channel);
          }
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
