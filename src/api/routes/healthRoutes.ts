/**
 * @openapi
 * tags:
 *   - name: Health
 *     description: Service health checks
 */
import { Router, Request, Response } from 'express';
import mongoose from 'mongoose';
import { getDocumentQueue, isUsingFallback } from '../../queues/documentQueue';
import { logger } from '../../services/logger';

const router = Router();

interface HealthStatus {
  status: 'ok' | 'degraded' | 'down';
  timestamp: string;
  uptime: number;
  version: string;
  checks: {
    mongodb:  ComponentHealth;
    redis:    ComponentHealth;
    queue:    ComponentHealth;
  };
}

interface ComponentHealth {
  status: 'ok' | 'degraded' | 'down';
  latencyMs?: number;
  message?: string;
}

/**
 * @openapi
 * /health:
 *   get:
 *     tags: [Health]
 *     summary: Health check for DB, Redis, and queue
 *     responses:
 *       200:
 *         description: All systems operational
 *       503:
 *         description: One or more systems are down
 */
router.get('/', async (_req: Request, res: Response) => {
  const checks: HealthStatus['checks'] = {
    mongodb: await checkMongoDB(),
    redis:   await checkRedis(),
    queue:   checkQueue(),
  };

  const allOk      = Object.values(checks).every((c) => c.status === 'ok');
  const anyDown    = Object.values(checks).some((c) => c.status === 'down');
  const overallStatus: HealthStatus['status'] = allOk ? 'ok' : anyDown ? 'down' : 'degraded';

  const body: HealthStatus = {
    status: overallStatus,
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
    version: process.env.npm_package_version ?? '1.0.0',
    checks,
  };

  const httpStatus = overallStatus === 'down' ? 503 : 200;
  res.status(httpStatus).json(body);
});

// ── Component checks ─────────────────────────────────────────────────────────

async function checkMongoDB(): Promise<ComponentHealth> {
  try {
    const state = mongoose.connection.readyState;
    // 1 = connected
    if (state !== 1) {
      return { status: 'down', message: `Connection state: ${state}` };
    }
    const start = Date.now();
    await mongoose.connection.db.admin().ping();
    return { status: 'ok', latencyMs: Date.now() - start };
  } catch (err) {
    logger.warn({ err }, 'MongoDB health check failed');
    return { status: 'down', message: err instanceof Error ? err.message : 'unknown' };
  }
}

async function checkRedis(): Promise<ComponentHealth> {
  if (isUsingFallback()) {
    return { status: 'degraded', message: 'Using in-memory fallback (Redis unavailable)' };
  }
  try {
    const queue = getDocumentQueue() as import('bull').Queue;
    const client = (queue as unknown as { client: { ping: () => Promise<string> } }).client;
    const start = Date.now();
    await client.ping();
    return { status: 'ok', latencyMs: Date.now() - start };
  } catch (err) {
    return { status: 'down', message: err instanceof Error ? err.message : 'unknown' };
  }
}

function checkQueue(): ComponentHealth {
  if (isUsingFallback()) {
    return { status: 'degraded', message: 'In-memory queue active' };
  }
  return { status: 'ok' };
}

export default router;
