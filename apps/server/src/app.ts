import { timingSafeEqual } from 'node:crypto';
import { createServer as createHttpServer, type Server as HttpServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import { Server as SocketIOServer } from 'socket.io';
import type {
  CardAsset,
  ClientToServerEvents,
  ServerToClientEvents,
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
} from './rate-limiter.js';
import { RoomManager, type TypedIO } from './room-manager.js';
import {
  createAccessTokenVerifier,
  createGamePersistence,
  type AccessTokenVerifier,
  type GamePersistence,
} from './supabase.js';

export interface CreateServerOptions {
  config?: Partial<ServerConfig>;
  cards?: CardAsset[];
  cardDescriptions?: CardDescriptionsCatalog | null;
  botBrain?: BotBrain;
  anthropicClient?: BotAnthropicClient;
  persistence?: GamePersistence;
  verifyAccessToken?: AccessTokenVerifier;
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

function timingSafeTokenMatch(expected: string, provided: string): boolean {
  const expectedBuf = Buffer.from(expected, 'utf8');
  const providedBuf = Buffer.from(provided, 'utf8');
  if (expectedBuf.length !== providedBuf.length) {
    return false;
  }
  return timingSafeEqual(expectedBuf, providedBuf);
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

  const corsOriginOption =
    config.corsOrigins.includes('*') ? true : config.corsOrigins;

  app.use(
    cors({
      origin: corsOriginOption,
      credentials: true,
    }),
  );
  app.use(express.json({ limit: '64kb' }));

  const httpServer = createHttpServer(app);
  const io: TypedIO = new SocketIOServer<ClientToServerEvents, ServerToClientEvents>(
    httpServer,
    {
      cors: {
        origin: corsOriginOption,
        credentials: true,
      },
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
  // A signed-in player proves who they are with their Supabase access token; a bad token just plays as a guest.
  io.use((socket, next) => {
    const accessToken = (socket.handshake.auth as Record<string, unknown> | undefined)?.accessToken;
    if (typeof accessToken !== 'string' || accessToken.length === 0) {
      next();
      return;
    }
    verifyAccessToken(accessToken).then(
      (userId) => {
        socket.data.userId = userId;
        next();
      },
      () => next(),
    );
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

  app.get('/ops/stats', httpRateLimit, (req, res) => {
    if (config.opsAdminToken) {
      const provided = req.header('x-ops-token') ?? '';
      if (!timingSafeTokenMatch(config.opsAdminToken, provided)) {
        res.status(401).json({
          error: 'Unauthorized: invalid or missing x-ops-token header.',
          code: 'UNAUTHORIZED',
        });
        return;
      }
    }

    res.json({
      ...roomManager.getOpsStats(),
      cardsLoaded: cards.length,
      supabaseEnabled: persistence.isEnabled(),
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
    roomManager.destroy();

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
