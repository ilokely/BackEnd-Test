import express, { Application } from 'express';
import pinoHttp from 'pino-http';
import swaggerUi from 'swagger-ui-express';

import { logger } from './services/logger';
import { apiRateLimiter } from './api/middlewares/rateLimiter';
import { errorHandler, notFoundHandler } from './api/middlewares/errorHandler';
import { swaggerSpec } from './swagger/swaggerConfig';
import { httpRequestDuration } from './metrics/prometheus';

import batchRoutes    from './api/routes/batchRoutes';
import documentRoutes from './api/routes/documentRoutes';
import healthRoutes   from './api/routes/healthRoutes';
import metricsRoutes  from './api/routes/metricsRoutes';

export function createApp(): Application {
  const app = express();

  // ── Core middleware ────────────────────────────────────────────────────────
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: false }));

  // Structured HTTP logs (skip /health and /metrics to avoid noise)
  app.use(
    pinoHttp({
      logger,
      autoLogging: {
        ignore: (req) => ['/health', '/metrics'].includes(req.url ?? ''),
      },
    })
  );

  // HTTP duration metrics
  app.use((req, res, next) => {
    const end = httpRequestDuration.startTimer();
    res.on('finish', () => {
      end({
        method: req.method,
        route: req.route?.path ?? req.path,
        status_code: String(res.statusCode),
      });
    });
    next();
  });

  // Global rate limiter
  app.use('/api', apiRateLimiter);

  // ── Routes ─────────────────────────────────────────────────────────────────
  app.use('/api/documents/batch', batchRoutes);
  app.use('/api/documents',       documentRoutes);
  app.use('/health',              healthRoutes);
  app.use('/metrics',             metricsRoutes);

  // ── Swagger UI ──────────────────────────────────────────────────────────────
  app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(swaggerSpec, {
    customSiteTitle: 'DocGen API Docs',
    swaggerOptions: { persistAuthorization: true },
  }));
  app.get('/api/docs.json', (_req, res) => res.json(swaggerSpec));

  // ── Error handling ─────────────────────────────────────────────────────────
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
