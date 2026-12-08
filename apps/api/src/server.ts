import { loadConfig } from './config/env.js';
import { createLogger } from './config/logger.js';
import { connectDatabase, disconnectDatabase } from './config/database.js';
import { createStorageProvider } from './providers/storage.factory.js';
import { LocalQueueProvider, SqsQueueProvider } from './providers/queue.provider.js';
import { MediaWorkerService } from './modules/media/mediaWorker.service.js';
import { createApp } from './app.js';

async function main() {
  const { env, branding } = loadConfig();
  const logger = createLogger(env.NODE_ENV);

  const storage = createStorageProvider(env);
  if (env.STORAGE_PROVIDER === 'local') {
    await storage.ensureBucketReady();
  }
  const queue =
    env.QUEUE_PROVIDER === 'sqs' && env.AWS_SQS_QUEUE_URL
      ? new SqsQueueProvider(env.AWS_REGION, env.AWS_SQS_QUEUE_URL)
      : new LocalQueueProvider();

  await connectDatabase(env.MONGODB_URI, logger);

  const worker = new MediaWorkerService(env, storage, logger);
  worker.start();

  const app = createApp({ env, branding, logger, storage, queue, worker });
  const server = app.listen(env.PORT, () => {
    logger.info(
      { port: env.PORT, env: env.NODE_ENV, platformName: branding.platformName, storage: storage.name },
      'API server listening'
    );
  });

  const shutdown = async (signal: string) => {
    logger.info({ signal }, 'Graceful shutdown initiated');
    await worker.stop();
    server.close(async () => {
      await disconnectDatabase();
      process.exit(0);
    });
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((err) => {
  console.error('Fatal API startup failure:', err);
  process.exit(1);
});
