import { ZodError, type z } from 'zod';
import {
  castVoteSchema,
  chatMessageSchema,
  createRoomSchema,
  devActionSchema,
  joinRoomSchema,
  kickPlayerSchema,
  readySchema,
  removeBotSchema,
  setWatcherSchema,
  submitCardsSchema,
  submitClueSchema,
  updateProfileSchema,
  updateSettingsSchema,
  type AckResponse,
  type PublicRoomSummary,
  type RoomErrorCode,
  type SessionJoinResult,
  type SocketHandshakeAuth,
} from '@trickit/shared';
import { GameError } from '@trickit/game-engine';
import { getSocketClientIp, timingSafeTokenMatch } from '../http-security.js';
import {
  RATE_LIMIT_RULES,
  type RateLimitRule,
  type SlidingWindowRateLimiter,
} from '../rate-limiter.js';
import { captureServerException } from '../sentry.js';
import { RoomCommandError, type TypedSocket } from './types.js';

type AckCallback = (res: AckResponse<void>) => void;

/** Ack-only events: older clients still send a leading (ignored) payload, so take the callback wherever it is. */
function findAck(args: unknown[]): AckCallback | undefined {
  return args.find((arg): arg is AckCallback => typeof arg === 'function');
}

function safeAck<T>(ack: unknown, response: AckResponse<T>): void {
  if (typeof ack === 'function') {
    (ack as (res: AckResponse<T>) => void)(response);
  }
}

function toErrorResponse(err: unknown): { ok: false; error: string; code: RoomErrorCode } {
  if (err instanceof GameError || err instanceof RoomCommandError) {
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
  console.error('[socket-gateway] Unexpected error:', err);
  return {
    ok: false,
    error: 'An unexpected server error occurred.',
    code: 'INTERNAL_ERROR',
  };
}

export type ParsedCreateRoom = z.output<typeof createRoomSchema>;
export type ParsedJoinRoom = z.output<typeof joinRoomSchema>;
export type ParsedUpdateSettings = z.output<typeof updateSettingsSchema>;
export type ParsedReady = z.output<typeof readySchema>;
export type ParsedSetWatcher = z.output<typeof setWatcherSchema>;
export type ParsedKickPlayer = z.output<typeof kickPlayerSchema>;
export type ParsedRemoveBot = z.output<typeof removeBotSchema>;
export type ParsedUpdateProfile = z.output<typeof updateProfileSchema>;
export type ParsedSubmitClue = z.output<typeof submitClueSchema>;
export type ParsedSubmitCards = z.output<typeof submitCardsSchema>;
export type ParsedCastVote = z.output<typeof castVoteSchema>;
export type ParsedChatMessage = z.output<typeof chatMessageSchema>;
export type ParsedDevAction = z.output<typeof devActionSchema>;

export interface RoomCommandHandlers {
  getPlayerId(socketId: string): string | undefined;
  getPublicRooms(): PublicRoomSummary[];
  createRoom(socket: TypedSocket, payload: ParsedCreateRoom, clientIp: string): SessionJoinResult;
  joinRoom(socket: TypedSocket, payload: ParsedJoinRoom): SessionJoinResult;
  leaveRoom(socket: TypedSocket): void;
  updateSettings(socket: TypedSocket, payload: ParsedUpdateSettings): void;
  setReady(socket: TypedSocket, payload: ParsedReady): void;
  setWatcher(socket: TypedSocket, payload: ParsedSetWatcher): void;
  startGame(socket: TypedSocket): void;
  kickPlayer(socket: TypedSocket, payload: ParsedKickPlayer): void;
  addBot(socket: TypedSocket): void;
  removeBot(socket: TypedSocket, payload: ParsedRemoveBot): void;
  updateProfile(socket: TypedSocket, payload: ParsedUpdateProfile): void;
  submitClue(socket: TypedSocket, payload: ParsedSubmitClue): void;
  submitCards(socket: TypedSocket, payload: ParsedSubmitCards): void;
  castVote(socket: TypedSocket, payload: ParsedCastVote): void;
  nextRound(socket: TypedSocket): void;
  playAgain(socket: TypedSocket): void;
  sendChat(socket: TypedSocket, payload: ParsedChatMessage): void;
  devAction(socket: TypedSocket, payload: ParsedDevAction): void;
  disconnect(socket: TypedSocket): void;
}

export interface SocketGatewayOptions {
  rateLimiter: SlidingWindowRateLimiter;
  viewKey?: string;
  handlers: RoomCommandHandlers;
}

export class SocketGateway {
  private readonly rateLimiter: SlidingWindowRateLimiter;
  private readonly viewKey?: string;
  private readonly handlers: RoomCommandHandlers;

  constructor(options: SocketGatewayOptions) {
    this.rateLimiter = options.rateLimiter;
    this.viewKey = options.viewKey;
    this.handlers = options.handlers;
  }

  public attachSocket(socket: TypedSocket): void {
    // Evaluate the private view key once per connection so failed attempts are counted once per socket.
    socket.data.hasViewKey = this.resolveViewKeyGrant(socket);

    socket.on('room:create', (payload, ack) => {
      const clientIp = getSocketClientIp(socket);
      const rateErr = this.checkRateLimit(`room_create:${clientIp}`, RATE_LIMIT_RULES.roomCreate);
      if (rateErr) {
        safeAck(ack, rateErr);
        return;
      }
      try {
        const parsed = createRoomSchema.parse(payload);
        const result = this.handlers.createRoom(socket, parsed, clientIp);
        safeAck(ack, { ok: true, data: result });
      } catch (err) {
        safeAck(ack, toErrorResponse(err));
      }
    });

    socket.on('room:join', (payload, ack) => {
      const rateErr = this.checkRateLimit(
        `room_join:${getSocketClientIp(socket)}`,
        RATE_LIMIT_RULES.roomJoin,
      );
      if (rateErr) {
        safeAck(ack, rateErr);
        return;
      }
      try {
        const parsed = joinRoomSchema.parse(payload);
        const result = this.handlers.joinRoom(socket, parsed);
        safeAck(ack, { ok: true, data: result });
      } catch (err) {
        safeAck(ack, toErrorResponse(err));
      }
    });

    socket.on('room:leave', (ack) => {
      const rateErr = this.checkRateLimit(
        `room_leave:${getSocketClientIp(socket)}`,
        RATE_LIMIT_RULES.roomLeave,
      );
      if (rateErr) {
        safeAck(ack, rateErr);
        return;
      }
      try {
        this.handlers.leaveRoom(socket);
        safeAck(ack, { ok: true, data: undefined });
      } catch (err) {
        safeAck(ack, toErrorResponse(err));
      }
    });

    socket.on('room:list_public', (ack) => {
      const rateErr = this.checkRateLimit(
        `room_list_public:${getSocketClientIp(socket)}`,
        RATE_LIMIT_RULES.roomListPublic,
      );
      if (rateErr) {
        safeAck(ack, rateErr);
        return;
      }
      safeAck(ack, { ok: true, data: this.handlers.getPublicRooms() });
    });

    socket.on('room:update_settings', (payload, ack) => {
      this.handleInRoomCommand(socket, ack, 'game_action', RATE_LIMIT_RULES.gameAction, RATE_LIMIT_RULES.gameActionIp, () => {
        this.handlers.updateSettings(socket, updateSettingsSchema.parse(payload));
      });
    });

    socket.on('room:ready', (payload, ack) => {
      this.handleInRoomCommand(socket, ack, 'game_action', RATE_LIMIT_RULES.gameAction, RATE_LIMIT_RULES.gameActionIp, () => {
        this.handlers.setReady(socket, readySchema.parse(payload));
      });
    });

    socket.on('room:set_watcher', (payload, ack) => {
      this.handleInRoomCommand(socket, ack, 'game_action', RATE_LIMIT_RULES.gameAction, RATE_LIMIT_RULES.gameActionIp, () => {
        this.handlers.setWatcher(socket, setWatcherSchema.parse(payload));
      });
    });

    socket.on('room:start_game', (ack) => {
      this.handleInRoomCommand(socket, ack, 'game_action', RATE_LIMIT_RULES.gameAction, RATE_LIMIT_RULES.gameActionIp, () => {
        this.handlers.startGame(socket);
      });
    });

    socket.on('room:kick', (payload, ack) => {
      this.handleInRoomCommand(socket, ack, 'game_action', RATE_LIMIT_RULES.gameAction, RATE_LIMIT_RULES.gameActionIp, () => {
        this.handlers.kickPlayer(socket, kickPlayerSchema.parse(payload));
      });
    });

    socket.on('host:add_bot', (...args: unknown[]) => {
      this.handleInRoomCommand(socket, findAck(args), 'bot_manage', RATE_LIMIT_RULES.botManage, RATE_LIMIT_RULES.botManageIp, () => {
        this.handlers.addBot(socket);
      });
    });

    socket.on('host:remove_bot', (payload, ack) => {
      this.handleInRoomCommand(socket, ack, 'bot_manage', RATE_LIMIT_RULES.botManage, RATE_LIMIT_RULES.botManageIp, () => {
        this.handlers.removeBot(socket, removeBotSchema.parse(payload));
      });
    });

    socket.on('player:update_profile', (payload, ack) => {
      this.handleInRoomCommand(socket, ack, 'game_action', RATE_LIMIT_RULES.gameAction, RATE_LIMIT_RULES.gameActionIp, () => {
        this.handlers.updateProfile(socket, updateProfileSchema.parse(payload));
      });
    });

    socket.on('game:submit_clue', (payload, ack) => {
      this.handleInRoomCommand(socket, ack, 'game_action', RATE_LIMIT_RULES.gameAction, RATE_LIMIT_RULES.gameActionIp, () => {
        this.handlers.submitClue(socket, submitClueSchema.parse(payload));
      });
    });

    socket.on('game:submit_cards', (payload, ack) => {
      this.handleInRoomCommand(socket, ack, 'game_action', RATE_LIMIT_RULES.gameAction, RATE_LIMIT_RULES.gameActionIp, () => {
        this.handlers.submitCards(socket, submitCardsSchema.parse(payload));
      });
    });

    socket.on('game:cast_vote', (payload, ack) => {
      this.handleInRoomCommand(socket, ack, 'game_action', RATE_LIMIT_RULES.gameAction, RATE_LIMIT_RULES.gameActionIp, () => {
        this.handlers.castVote(socket, castVoteSchema.parse(payload));
      });
    });

    socket.on('game:next_round', (...args: unknown[]) => {
      this.handleInRoomCommand(socket, findAck(args), 'game_action', RATE_LIMIT_RULES.gameAction, RATE_LIMIT_RULES.gameActionIp, () => {
        this.handlers.nextRound(socket);
      });
    });

    socket.on('game:play_again', (...args: unknown[]) => {
      this.handleInRoomCommand(socket, findAck(args), 'game_action', RATE_LIMIT_RULES.gameAction, RATE_LIMIT_RULES.gameActionIp, () => {
        this.handlers.playAgain(socket);
      });
    });

    socket.on('chat:send', (payload, ack) => {
      this.handleInRoomCommand(socket, ack, 'chat', RATE_LIMIT_RULES.chat, RATE_LIMIT_RULES.chatIp, () => {
        this.handlers.sendChat(socket, chatMessageSchema.parse(payload));
      });
    });

    socket.on('dev:action', (payload, ack) => {
      this.handleInRoomCommand(socket, ack, 'game_action', RATE_LIMIT_RULES.gameAction, RATE_LIMIT_RULES.gameActionIp, () => {
        this.handlers.devAction(socket, devActionSchema.parse(payload));
      });
    });

    socket.on('disconnect', () => {
      this.handlers.disconnect(socket);
    });
  }

  private handleInRoomCommand(
    socket: TypedSocket,
    ack: AckCallback | undefined,
    category: string,
    playerRule: RateLimitRule,
    ipRule: RateLimitRule,
    run: () => void,
  ): void {
    const rateErr = this.checkInRoomRateLimit(socket, category, playerRule, ipRule);
    if (rateErr) {
      safeAck(ack, rateErr);
      return;
    }
    try {
      run();
      safeAck(ack, { ok: true, data: undefined });
    } catch (err) {
      safeAck(ack, toErrorResponse(err));
    }
  }

  private resolveViewKeyGrant(socket: TypedSocket): boolean {
    const expected = this.viewKey;
    const auth = socket.handshake.auth as Partial<Record<keyof SocketHandshakeAuth, unknown>> | undefined;
    const given = auth?.k;
    if (!expected || typeof given !== 'string' || given.length === 0) {
      return false;
    }

    const failureKey = `view_key_fail:${getSocketClientIp(socket)}`;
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
  ): { ok: false; error: string; code: RoomErrorCode } | null {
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
  ): { ok: false; error: string; code: RoomErrorCode } | null {
    const playerId = this.handlers.getPlayerId(socket.id);
    if (playerId) {
      const playerErr = this.checkRateLimit(`${category}:player:${playerId}`, playerRule);
      if (playerErr) {
        return playerErr;
      }
    }
    return this.checkRateLimit(`${category}:ip:${getSocketClientIp(socket)}`, ipRule);
  }
}
