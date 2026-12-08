import { createServer as createHttpServer, type Server as HttpServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import * as Sentry from '@sentry/node';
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
} from '@trickit/shared';
import { BotBrain, type BotAiProvider } from './bot-brain.js';
import {
  loadCardDeck,
  loadCardDescriptions,
  type CardDescriptionsCatalog,
} from './cards.js';
import { systemClock, type ServerClock } from './clock.js';
import {
  isDevUser,
  loadConfig,
  type ServerConfig,
  type ServerConfigOverrides,
} from './config.js';
import {
  createHttpRateLimitMiddleware,
  getClientIpFromHeaders,
  setSocketClientIp,
  timingSafeTokenMatch,
} from './http-security.js';
import { createPremiumService, PremiumError, type PremiumService } from './premium.js';
import { RATE_LIMIT_RULES, SlidingWindowRateLimiter } from './rate-limiter.js';
import { RoomManager, type TypedIO } from './room-manager.js';
import { captureServerException } from './sentry.js';
import {
  createAccessTokenVerifier,
  createGamePersistence,
  createSupabaseServiceClient,
  type AccessTokenVerifier,
  type GamePersistence,
} from './supabase.js';

const MAX_HTTP_BUFFER_SIZE_BYTES = 16 * 1024;
const MAX_ACCESS_TOKEN_LENGTH = 4096;
const JWT_SHAPE_REGEX = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const SHUTDOWN_PERSISTENCE_DRAIN_MS = 5_000;

export interface CreateServerOptions {
  config?: ServerConfigOverrides;
  cards?: CardAsset[];
  cardDescriptions?: CardDescriptionsCatalog | null;
  botBrain?: BotBrain;
  botProvider?: BotAiProvider;
  persistence?: GamePersistence;
  verifyAccessToken?: AccessTokenVerifier;
  verifyAccessTokenTimeoutMs?: number;
  premium?: PremiumService;
  clock?: ServerClock;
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

function wrapVerifierWithTimeout(
  verify: AccessTokenVerifier,
  timeoutMs: number,
  clock: ServerClock,
): AccessTokenVerifier {
  const safeTimeout = Math.max(1, timeoutMs);
  return async (accessToken) => {
    let timer: ReturnType<ServerClock['setTimeout']> | undefined;
    const timeoutPromise = new Promise<undefined>((resolve) => {
      timer = clock.setTimeout(() => resolve(undefined), safeTimeout);
      timer.unref?.();
    });
    try {
      const verifyPromise = verify(accessToken);
      void verifyPromise.catch(() => undefined);
      return await Promise.race([verifyPromise, timeoutPromise]);
    } catch {
      return undefined;
    } finally {
      if (timer) {
        clock.clearTimeout(timer);
      }
    }
  };
}

export function createServer(options: CreateServerOptions = {}): ServerInstance {
  const clock = options.clock ?? systemClock;
  const config = loadConfig(options.config);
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
      apiKey: config.bots.ai.anthropicApiKey,
      model: config.bots.ai.anthropicModel,
      geminiApiKey: config.bots.ai.geminiApiKey,
      geminiModel: config.bots.ai.geminiModel,
      enabled: config.bots.ai.enabled,
      timeoutMs: config.bots.ai.timeoutMs,
      maxAiCallsPerRoom: config.bots.ai.maxCallsPerRoom,
      maxAiCallsPerHour: config.bots.ai.maxCallsPerHour,
      maxConcurrentAiCalls: config.bots.ai.maxConcurrent,
      provider: options.botProvider,
      clock,
    });

  const needsSupabaseClient =
    !options.persistence || !options.verifyAccessToken || !options.premium;
  const supabaseClient = needsSupabaseClient ? createSupabaseServiceClient(config) : null;

  const persistence =
    options.persistence ??
    createGamePersistence(config, {
      client: supabaseClient,
      clock,
      reportException: captureServerException,
    });

  const verifyAccessToken = options.verifyAccessToken
    ? options.verifyAccessTokenTimeoutMs !== undefined
      ? wrapVerifierWithTimeout(
          options.verifyAccessToken,
          options.verifyAccessTokenTimeoutMs,
          clock,
        )
      : options.verifyAccessToken
    : createAccessTokenVerifier(config, {
        client: supabaseClient,
        timeoutMs: options.verifyAccessTokenTimeoutMs,
        clock,
      });

  const premium =
    options.premium ??
    createPremiumService(config, {
      client: supabaseClient,
      clock,
    });

  const rateLimiter = new SlidingWindowRateLimiter(undefined, clock);

  const app = express();
  app.disable('x-powered-by');
  app.use(helmet());
  app.use(express.json({ limit: '64kb' }));

  // The app uses no cookies; never enable credentials alongside wildcard or reflected origins.
  const corsOriginOption = config.corsOrigins.includes('*') ? '*' : config.corsOrigins;
  const corsMiddleware = cors({
    origin: corsOriginOption,
    credentials: false,
  });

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
    clock,
  });

  const activeSocketsByIp = new Map<string, number>();

  io.use((socket, next) => {
    const ip = getClientIpFromHeaders(
      socket.handshake.headers,
      socket.handshake.address,
      socket.id,
    );
    setSocketClientIp(socket, ip);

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

    verifyAccessToken(accessToken)
      .then(async (userId) => {
        const isPremium = userId ? await premium.isPremium(userId) : false;
        socket.data.userId = userId;
        socket.data.isPremium = isPremium;
        socket.data.isDev = isDevUser(config, userId);
      })
      .catch(() => {
        socket.data.userId = undefined;
        socket.data.isPremium = false;
        socket.data.isDev = false;
      })
      .finally(() => {
        next();
      });
  });

  io.on('connection', (socket) => {
    roomManager.attachSocket(socket);
  });

  const startedAt = clock.now();
  const httpRateLimit = createHttpRateLimitMiddleware(
    rateLimiter,
    RATE_LIMIT_RULES.httpApi,
  );

  const publicRouter = express.Router();
  publicRouter.use(corsMiddleware);

  publicRouter.get('/health', (_req, res) => {
    res.json({
      status: 'ok',
      uptime: Math.floor((clock.now() - startedAt) / 1000),
      rooms: roomManager.getActiveRoomCount(),
      players: roomManager.getConnectedPlayerCount(),
      cardsLoaded: cards.length,
    });
  });

  publicRouter.get('/api/rooms/public', httpRateLimit, (_req, res) => {
    res.json({ rooms: roomManager.getPublicRooms() });
  });

  const verifyBearerUserId = async (req: Request): Promise<string | undefined> => {
    const match = /^Bearer\s+(\S+)$/i.exec(req.header('authorization')?.trim() ?? '');
    const token = match?.[1] ?? '';
    return isJwtShaped(token) ? await verifyAccessToken(token) : undefined;
  };

  const requireUserId = async (req: Request): Promise<string> => {
    const userId = await verifyBearerUserId(req);
    if (!userId) throw new PremiumError(401, 'Sign in to get premium.');
    return userId;
  };

  const requireDev = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = await verifyBearerUserId(req);
      if (!userId) {
        res.status(401).json({ error: 'Unauthorized.', code: 'UNAUTHORIZED' });
        return;
      }
      if (!isDevUser(config, userId)) {
        res.status(403).json({ error: 'Forbidden.', code: 'NOT_DEV' });
        return;
      }
      next();
    } catch (err) {
      next(err);
    }
  };

  const devRouter = express.Router();
  devRouter.use(httpRateLimit, requireDev);

  devRouter.get('/rooms', (_req, res) => {
    res.json(roomManager.getDevRooms());
  });

  devRouter.post('/rooms/:roomId/close', (req, res) => {
    const roomId = typeof req.params.roomId === 'string' ? req.params.roomId : '';
    if (!roomManager.closeRoom(roomId)) {
      res.status(404).json({ error: 'Room not found.', code: 'ROOM_NOT_FOUND' });
      return;
    }
    res.json({ ok: true });
  });

  publicRouter.use('/api/dev', devRouter);

  const sendPremiumError = (res: Response, err: unknown) => {
    const status = err instanceof PremiumError ? err.status : 500;
    res.status(status).json({ error: err instanceof PremiumError ? err.message : 'Payment failed.' });
  };

  publicRouter.post('/api/premium/checkout', httpRateLimit, async (req, res) => {
    try {
      res.json({ url: await premium.startCheckout(await requireUserId(req)) });
    } catch (err) {
      sendPremiumError(res, err);
    }
  });

  publicRouter.post('/api/premium/confirm', httpRateLimit, async (req, res) => {
    try {
      res.json({ premiumUntil: await premium.confirmPending(await requireUserId(req)) });
    } catch (err) {
      sendPremiumError(res, err);
    }
  });

  // The body is only a hint: the transaction is re-read from BML with our API key before anything is granted.
  publicRouter.post('/api/premium/webhook', httpRateLimit, async (req, res) => {
    const body = (req.body ?? {}) as { transactionId?: unknown; id?: unknown };
    const transactionId = body.transactionId ?? body.id;
    if (typeof transactionId === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(transactionId)) {
      await premium.confirmTransaction(transactionId).catch(() => undefined);
    }
    res.json({ ok: true });
  });

  // Internal ops router intentionally omits CORS headers.
  const opsRouter = express.Router();
  opsRouter.get('/stats', httpRateLimit, (req, res) => {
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

  app.use('/ops', opsRouter);
  app.use('/', publicRouter);

  if (Sentry.isInitialized()) {
    Sentry.setupExpressErrorHandler(app);
  }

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
