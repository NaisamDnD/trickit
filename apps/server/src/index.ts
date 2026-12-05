import { createServer } from './app.js';

async function main(): Promise<void> {
  const server = createServer();
  const { port } = await server.start();

  console.log(
    `[lick-it/server] Listening on port ${port} (${server.cards.length} cards loaded, ${server.cardDescriptionsCount} descriptions, botAI=${server.botBrain.isAiEnabled() ? server.botBrain.modelName : 'heuristic'}, env=${server.config.nodeEnv})`,
  );

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) {
      return;
    }
    shuttingDown = true;
    console.log(`[lick-it/server] Received ${signal}, shutting down gracefully...`);
    try {
      await server.stop();
      console.log('[lick-it/server] Shutdown complete.');
      process.exit(0);
    } catch (err) {
      console.error('[lick-it/server] Error during shutdown:', err);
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

void main().catch((err) => {
  console.error('[lick-it/server] Fatal startup error:', err);
  process.exit(1);
});
