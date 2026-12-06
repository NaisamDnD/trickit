import { createServer as createHttpServer, type Server as HttpServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import cors from 'cors';
import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import helmet from 'helmet';
import { Server as SocketIOServer } from 'socket.io';
import type {
  CardAsset,
  ClientToServerEvents,
  ServerToClientEvents,
  SocketData,
  SocketHandshakeAuth,
} from '@lick-it/shared';
import { BotBrain, type BotAnthropicClient } from './bot-brain.js';
import {
  loadCardDeck,
  loadCardDescriptions,
  type CardDescriptionsCatalog,
} from './cards.js';
import { loadConfig, type ServerConfig } from './config.js';
import {
  RATE_LIMIT_RULES,
  SlidingWindowRateLimiter,
  createHttpRateLimitMiddleware,
  getClientIpFromHeaders,
  timingSafeTokenMatch,
} from './rate-limiter.js';
import { createPremiumService, PremiumError, type PremiumService } from './premium.js';
import { RoomManager, type TypedIO } from './room-manager.js';
import { setupSentryExpressErrorHandler } from './sentry.js';
import {
  createAccessTokenVerifier,
  createGamePersistence,
  type AccessTokenVerifier,
  type GamePersistence,
} from './supabase.js';

const MAX_HTTP_BUFFER_SIZE_BYTES = 16 * 1024;
const MAX_ACCESS_TOKEN_LENGTH = 4096;
const JWT_SHAPE_REGEX = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const DEFAULT_VERIFY_ACCESS_TOKEN_TIMEOUT_MS = 5_000;
const SHUTDOWN_PERSISTENCE_DRAIN_MS = 5_000;

export interface CreateServerOptions {
  config?: Partial<ServerConfig>;
  cards?: CardAsset[];
  cardDescriptions?: CardDescriptionsCatalog | null;
  botBrain?: BotBrain;
  anthropicClient?: BotAnthropicClient;
  persistence?: GamePersistence;
  verifyAccessToken?: AccessTokenVerifier;
  verifyAccessTokenTimeoutMs?: number;
  premium?: PremiumService;
  botDelayMs?: { min: number; max: number };
}

export interface ServerInstance {
  app: Express;
  httpServer: HttpServer;
  io: TypedIO;
  roomManager: RoomManager;
  botBrain: BotBrain;
  config: ServerConfig;
  cards: CardAsset[];
  cardDescriptionsCount: number;
  start: (port?: number) => Promise<{ port: number; url: string }>;
  stop: () => Promise<void>;
}

function isJwtShaped(token: string): boolean {
  return (
    token.length > 0 &&
    token.length <= MAX_ACCESS_TOKEN_LENGTH &&
    JWT_SHAPE_REGEX.test(token)
  );
}

export function createServer(options: CreateServerOptions = {}): ServerInstance {
  const botDelayOverride = options.botDelayMs
    ? {
        min: Math.max(0, options.botDelayMs.min),
        max: Math.max(options.botDelayMs.min, options.botDelayMs.max),
      }
    : undefined;

  const configOverrides: Partial<ServerConfig> = {
    ...options.config,
    ...(botDelayOverride
      ? {
          botDelayMinMs: botDelayOverride.min,
          botDelayMaxMs: botDelayOverride.max,
          botClueDelayMinMs: botDelayOverride.min,
          botClueDelayMaxMs: botDelayOverride.max,
          botDecoyDelayMinMs: botDelayOverride.min,
          botDecoyDelayMaxMs: botDelayOverride.max,
          botVoteDelayMinMs: botDelayOverride.min,
          botVoteDelayMaxMs: botDelayOverride.max,
        }
      : {}),
  };
  const config = loadConfig(configOverrides);
  const cards = options.cards ?? loadCardDeck(config.cardManifestPath);
  const cardDescriptions =
    options.cardDescriptions !== undefined
      ? options.cardDescriptions
      : loadCardDescriptions(config.cardManifestPath, config.cardDescriptionsPath);
  const cardDescriptionsCount = cardDescriptions ? Object.keys(cardDescriptions).length : 0;
  const botBrain =
    options.botBrain ??
    new BotBrain({
      descriptions: cardDescriptions,
      apiKey: config.anthropicApiKey,
      model: config.botAiModel,
      geminiApiKey: config.geminiApiKey,
      geminiModel: config.geminiModel,
      enabled: config.botAiEnabled,
      timeoutMs: config.botAiTimeoutMs,
      maxAiCallsPerRoom: config.botAiMaxCallsPerRoom,
      client: options.anthropicClient,
    });
  const persistence = options.persistence ?? createGamePersistence(config);
  const rateLimiter = new SlidingWindowRateLimiter();

  const app = express();
  app.disable('x-powered-by');
  app.use(helmet());

  // The app uses no cookies; never enable credentials alongside wildcard or reflected origins.
  const corsOriginOption = config.corsOrigins.includes('*') ? '*' : config.corsOrigins;
  const corsMiddleware = cors({
    origin: corsOriginOption,
    credentials: false,
  });

  // Never send CORS headers on /ops endpoints.
  app.use((req, res, next) => {
    if (req.path === '/ops' || req.path.startsWith('/ops/')) {
      next();
      return;
    }
    corsMiddleware(req, res, next);
  });
  app.use(express.json({ limit: '64kb' }));

  const httpServer = createHttpServer(app);
  const io: TypedIO = new SocketIOServer<ClientToServerEvents, ServerToClientEvents, never, SocketData>(
    httpServer,
    {
      cors: {
        origin: corsOriginOption,
        credentials: false,
      },
      maxHttpBufferSize: MAX_HTTP_BUFFER_SIZE_BYTES,
      pingInterval: 25_000,
      pingTimeout: 20_000,
    },
  );

  const roomManager = new RoomManager({
    io,
    deckCardIds: cards.map((card) => card.id),
    config,
    persistence,
    rateLimiter,
    botBrain,
  });

  const verifyAccessToken = options.verifyAccessToken ?? createAccessTokenVerifier(config);
  const verifyTimeoutMs = Math.max(
    1,
    options.verifyAccessTokenTimeoutMs ?? DEFAULT_VERIFY_ACCESS_TOKEN_TIMEOUT_MS,
  );
  const premium = options.premium ?? createPremiumService(config);
  const activeSocketsByIp = new Map<string, number>();

  io.use((socket, next) => {
    const ip = getClientIpFromHeaders(
      socket.handshake.headers,
      socket.handshake.address,
      socket.id,
    );

    const connectRate = rateLimiter.consume(
      `socket_connect:${ip}`,
      RATE_LIMIT_RULES.socketConnect.limit,
      RATE_LIMIT_RULES.socketConnect.windowMs,
    );
    if (!connectRate.allowed) {
      next(new Error('RATE_LIMITED'));
      return;
    }

    const activeCount = activeSocketsByIp.get(ip) ?? 0;
    if (activeCount >= config.maxConcurrentSocketsPerIp) {
      next(new Error('TOO_MANY_CONNECTIONS'));
      return;
    }

    activeSocketsByIp.set(ip, activeCount + 1);
    let released = false;
    const releaseIpSlot = () => {
      if (released) {
        return;
      }
      released = true;
      const current = activeSocketsByIp.get(ip) ?? 0;
      if (current <= 1) {
        activeSocketsByIp.delete(ip);
      } else {
        activeSocketsByIp.set(ip, current - 1);
      }
    };
    socket.once('disconnect', releaseIpSlot);
    socket.conn.once('close', releaseIpSlot);

    // A signed-in player proves who they are with their Supabase JWT; malformed or bad tokens play as a guest.
    const accessToken = (
      socket.handshake.auth as Partial<Record<keyof SocketHandshakeAuth, unknown>> | undefined
    )?.accessToken;
    if (typeof accessToken !== 'string' || !isJwtShaped(accessToken)) {
      next();
      return;
    }

    let timeoutId: ReturnType<typeof setTimeout> | undefined;
    const timeoutPromise = new Promise<undefined>((resolve) => {
      timeoutId = setTimeout(() => resolve(undefined), verifyTimeoutMs);
      timeoutId.unref();
    });

    const verifyWithPremium = verifyAccessToken(accessToken).then(async (userId) => ({
      userId,
      isPremium: userId ? await premium.isPremium(userId) : false,
    }));
    Promise.race([verifyWithPremium, timeoutPromise])
      .then(
        (result) => {
          socket.data.userId = result?.userId;
          socket.data.isPremium = result?.isPremium;
        },
        () => {
          socket.data.userId = undefined;
        },
      )
      .finally(() => {
        if (timeoutId) {
          clearTimeout(timeoutId);
        }
        next();
      });
  });

  io.on('connection', (socket) => {
    roomManager.attachSocket(socket);
  });

  const startedAt = Date.now();
  const httpRateLimit = createHttpRateLimitMiddleware(
    rateLimiter,
    RATE_LIMIT_RULES.httpApi,
  );

  app.get('/health', (_req, res) => {
    res.json({
      status: 'ok',
      uptime: Math.floor((Date.now() - startedAt) / 1000),
      rooms: roomManager.getActiveRoomCount(),
      players: roomManager.getConnectedPlayerCount(),
      cardsLoaded: cards.length,
    });
  });

  app.get('/api/rooms/public', httpRateLimit, (_req, res) => {
    const rooms = roomManager.getPublicRooms();
    res.json({ rooms });
  });

  const requireUserId = async (req: Request): Promise<string> => {
    const token = req.header('authorization')?.replace(/^Bearer\s+/i, '') ?? '';
    const userId = isJwtShaped(token) ? await verifyAccessToken(token) : undefined;
    if (!userId) throw new PremiumError(401, 'Sign in to get premium.');
    return userId;
  };

  const sendPremiumError = (res: Response, err: unknown) => {
    const status = err instanceof PremiumError ? err.status : 500;
    res.status(status).json({ error: err instanceof PremiumError ? err.message : 'Payment failed.' });
  };

  app.post('/api/premium/checkout', httpRateLimit, async (req, res) => {
    try {
      res.json({ url: await premium.startCheckout(await requireUserId(req)) });
    } catch (err) {
      sendPremiumError(res, err);
    }
  });

  app.post('/api/premium/confirm', httpRateLimit, async (req, res) => {
    try {
      res.json({ premiumUntil: await premium.confirmPending(await requireUserId(req)) });
    } catch (err) {
      sendPremiumError(res, err);
    }
  });

  // The body is only a hint: the transaction is re-read from BML with our API key before anything is granted.
  app.post('/api/premium/webhook', httpRateLimit, async (req, res) => {
    const body = (req.body ?? {}) as { transactionId?: unknown; id?: unknown };
    const transactionId = body.transactionId ?? body.id;
    if (typeof transactionId === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(transactionId)) {
      await premium.confirmTransaction(transactionId).catch(() => undefined);
    }
    res.json({ ok: true });
  });

  app.get('/ops/stats', httpRateLimit, (req, res) => {
    if (!config.opsAdminToken) {
      res.status(404).json({
        error: 'Not found.',
        code: 'NOT_FOUND',
      });
      return;
    }

    const provided = req.header('x-ops-token') ?? '';
    if (!timingSafeTokenMatch(config.opsAdminToken, provided)) {
      res.status(401).json({
        error: 'Unauthorized: invalid or missing x-ops-token header.',
        code: 'UNAUTHORIZED',
      });
      return;
    }

    res.json({
      ...roomManager.getOpsStats(),
      cardsLoaded: cards.length,
      supabaseEnabled: persistence.isEnabled(),
    });
  });

  setupSentryExpressErrorHandler(app);

  // Return clean JSON error responses with no stack traces.
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const errObj = err as { status?: unknown; statusCode?: unknown; type?: unknown } | null;
    const status =
      typeof errObj?.status === 'number'
        ? errObj.status
        : typeof errObj?.statusCode === 'number'
          ? errObj.statusCode
          : 500;

    if (status >= 400 && status < 500) {
      const errType = typeof errObj?.type === 'string' ? errObj.type : '';
      const code =
        errType === 'entity.parse.failed'
          ? 'INVALID_JSON'
          : errType === 'entity.too.large'
            ? 'PAYLOAD_TOO_LARGE'
            : 'BAD_REQUEST';
      const error =
        code === 'INVALID_JSON'
          ? 'Invalid JSON request body.'
          : code === 'PAYLOAD_TOO_LARGE'
            ? 'Request payload too large.'
            : 'Bad request.';
      res.status(status).json({ error, code });
      return;
    }

    console.error('[server] Unhandled HTTP error:', err);
    res.status(500).json({
      error: 'An unexpected server error occurred.',
      code: 'INTERNAL_ERROR',
    });
  });

  const start = async (port: number = config.port): Promise<{ port: number; url: string }> => {
    await new Promise<void>((resolve, reject) => {
      const onError = (err: Error) => {
        httpServer.off('listening', onListening);
        reject(err);
      };
      const onListening = () => {
        httpServer.off('error', onError);
        resolve();
      };
      httpServer.once('error', onError);
      httpServer.once('listening', onListening);
      httpServer.listen(port);
    });

    const address = httpServer.address() as AddressInfo | null;
    const boundPort = address?.port ?? port;
    return {
      port: boundPort,
      url: `http://127.0.0.1:${boundPort}`,
    };
  };

  const stop = async (): Promise<void> => {
    const hadConnectedPlayers = roomManager.getConnectedPlayerCount() > 0;
    roomManager.notifyServerRestarting();
    if (hadConnectedPlayers) {
      // Allow outgoing SERVER_RESTARTING frames to flush before sockets are torn down.
      await new Promise<void>((resolve) => setTimeout(resolve, 25));
    }
    await roomManager.drainPersistence(SHUTDOWN_PERSISTENCE_DRAIN_MS);
    roomManager.destroy();
    activeSocketsByIp.clear();

    await new Promise<void>((resolve) => {
      io.close(() => resolve());
    });

    if (httpServer.listening) {
      await new Promise<void>((resolve) => {
        httpServer.close(() => resolve());
      });
    }
  };

  return {
    app,
    httpServer,
    io,
    roomManager,
    botBrain,
    config,
    cards,
    cardDescriptionsCount,
    start,
    stop,
  };
}
