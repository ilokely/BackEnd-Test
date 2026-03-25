import mongoose from 'mongoose';
import { config } from './config';
import { logger } from './services/logger';
import { createApp } from './app';
import { startWorker } from './queues/worker';
import { initWorkerPool } from './services/pdfService';
import http from 'http';

let server: http.Server;

async function bootstrap(): Promise<void> {
  // ── MongoDB ──────────────────────────────────────────────────────────────
  await mongoose.connect(config.mongodb.uri, {
    serverSelectionTimeoutMS: 10_000,
    socketTimeoutMS: 45_000,
  });
  logger.info({ uri: config.mongodb.uri }, 'MongoDB connected');

  // ── PDF worker pool ──────────────────────────────────────────────────────
  initWorkerPool();

  // ── Queue worker (runs in-process in single-process mode) ────────────────
  // In production you would run: node dist/queues/worker.js separately.
  // For simplicity (and docker-compose single-service), we start it here.
  await startWorker();

  // ── HTTP server ──────────────────────────────────────────────────────────
  const app = createApp();
  server = http.createServer(app);

  server.listen(config.port, () => {
    logger.info(
      { port: config.port, env: config.nodeEnv },
      `🚀 DocGen API listening on port ${config.port}`
    );
    logger.info(`📖 Swagger UI: http://localhost:${config.port}/api/docs`);
    logger.info(`💚 Health:     http://localhost:${config.port}/health`);
    logger.info(`📊 Metrics:    http://localhost:${config.port}/metrics`);
  });
}

// ── Graceful shutdown ─────────────────────────────────────────────────────────

async function shutdown(signal: string): Promise<void> {
  logger.info({ signal }, 'Graceful shutdown initiated');

  // Stop accepting new connections
  server?.close(async () => {
    logger.info('HTTP server closed');

    // Drain MongoDB
    await mongoose.disconnect();
    logger.info('MongoDB disconnected');

    process.exit(0);
  });

  // Force exit after 30 s
  setTimeout(() => {
    logger.error('Forced shutdown after timeout');
    process.exit(1);
  }, 30_000);
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT',  () => shutdown('SIGINT'));

process.on('unhandledRejection', (reason) => {
  logger.error({ reason }, 'Unhandled promise rejection');
});

process.on('uncaughtException', (err) => {
  logger.fatal({ err }, 'Uncaught exception – shutting down');
  process.exit(1);
});

bootstrap().catch((err) => {
  logger.fatal({ err }, 'Failed to start application');
  process.exit(1);
});
