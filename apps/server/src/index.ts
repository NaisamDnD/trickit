import {
  captureServerException,
  flushSentry,
  initSentry,
} from './sentry.js';

initSentry();

const HARD_SHUTDOWN_TIMEOUT_MS = 10_000;

async function main(): Promise<void> {
  const { createServer } = await import('./app.js');
  const server = createServer();
  const { port } = await server.start();

  console.log(
    `[trickit/server] Listening on port ${port} (${server.cards.length} cards loaded, ${server.cardDescriptionsCount} descriptions, botAI=${server.botBrain.isAiEnabled() ? server.botBrain.modelName : 'heuristic'}, env=${server.config.nodeEnv})`,
  );

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) {
      return;
    }
    shuttingDown = true;
    console.log(`[trickit/server] Received ${signal}, shutting down gracefully...`);

    const hardExitTimer = setTimeout(() => {
      console.error('[trickit/server] Graceful shutdown timed out after 10s; forcing exit.');
      process.exit(1);
    }, HARD_SHUTDOWN_TIMEOUT_MS);
    hardExitTimer.unref();

    try {
      await server.stop();
      await flushSentry();
      clearTimeout(hardExitTimer);
      console.log('[trickit/server] Shutdown complete.');
      process.exit(0);
    } catch (err) {
      captureServerException(err);
      await flushSentry();
      clearTimeout(hardExitTimer);
      console.error('[trickit/server] Error during shutdown:', err);
      process.exit(1);
    }
  };

  process.on('SIGINT', () => {
    void shutdown('SIGINT');
  });
  process.on('SIGTERM', () => {
    void shutdown('SIGTERM');
  });
}

void main().catch(async (err) => {
  captureServerException(err);
  await flushSentry();
  console.error('[trickit/server] Fatal startup error:', err);
  process.exit(1);
});
